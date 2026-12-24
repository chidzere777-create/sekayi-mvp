import { randomBytes, randomUUID } from "node:crypto";
import express from "express";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  db,
  jobsApplications,
  jobsApplicationStatusHistory,
  jobsCandidateProfiles,
  jobsEmployerProfiles,
  pool,
  sekayiAccountSessions,
  sekayiAccounts,
} from "@workspace/db";
import { eq } from "drizzle-orm";
import { hashOwnerSecret } from "../src/lib/ownershipAuth";
import { hashSessionToken } from "../src/lib/sekayiAccountAuth";
import { expressRequest } from "./support/express-request";

const clerk = vi.hoisted(() => ({
  userId: null as string | null,
  emails: [] as Array<{
    emailAddress: string;
    verification: { status: string } | null;
  }>,
}));

vi.mock("@clerk/express", () => ({
  getAuth: () => ({ userId: clerk.userId }),
  clerkClient: {
    users: {
      getUser: async () => ({ emailAddresses: clerk.emails }),
    },
  },
}));

import jobsRouter from "../src/routes/jobs";
import marketplaceRouter from "../src/routes/marketplace";

const app = express();
app.use(express.json());
app.use((req: any, _res, next) => {
  req.log = { error: vi.fn() };
  next();
});
app.use(jobsRouter);
app.use(marketplaceRouter);

const tag = `jobs-ci-${randomUUID()}`;
const adminEmail = "jobs-ci-admin@example.invalid";
const employerBody = {
  employerType: "company",
  displayName: `${tag} Employer`,
  description: "Synthetic employer used only by the disposable API test.",
  contactEmail: `${tag}@example.invalid`,
  contactPhone: "+10000000000",
};
const vacancyBody = {
  title: `${tag} vacancy`,
  description: "A synthetic vacancy description for the PostgreSQL API test.",
  location: "Fixture location",
  employmentType: "full_time",
  workplaceType: "onsite",
  submit: true,
};

type TestAccount = { id: number; token: string };
let employer: TestAccount;
let otherEmployer: TestAccount;
let candidate: TestAccount;
let consentCandidate: TestAccount;
let rollbackCandidate: TestAccount;
let vacancyId: string;
let consentCandidateProfileId: number;
let previousAdminEmails: string | undefined;

async function createTestAccount(): Promise<TestAccount> {
  const [account] = await db.insert(sekayiAccounts).values({}).returning({
    id: sekayiAccounts.id,
  });
  const token = randomBytes(32).toString("base64url");
  await db.insert(sekayiAccountSessions).values({
    accountId: account.id,
    tokenHash: hashSessionToken(token),
    expiresAt: new Date(Date.now() + 60 * 60 * 1000),
  });
  return { id: account.id, token };
}

function accountRequest(
  account: TestAccount,
  method: string,
  path: string,
  body?: unknown,
) {
  return expressRequest(app, method, path, body, {
    cookie: `sekayi_account_session=${account.token}`,
    origin: "http://localhost",
    host: "localhost",
  });
}

function marketplaceRequest(method: string, path: string, body?: unknown) {
  return expressRequest(app, method, path, body, {
    origin: "http://localhost",
    host: "localhost",
  });
}

function adminRequest(
  method: string,
  path: string,
  body?: unknown,
) {
  return expressRequest(app, method, path, body, {
    origin: "http://localhost",
    host: "localhost",
  });
}

function setClerkIdentity(
  userId: string,
  emailAddress = adminEmail,
  verificationStatus: string | null = "verified",
) {
  clerk.userId = userId;
  clerk.emails = [{
    emailAddress,
    verification: verificationStatus ? { status: verificationStatus } : null,
  }];
}

async function createCandidateProfile(account: TestAccount, suffix: string) {
  return accountRequest(account, "PUT", "/jobs/me/candidate", {
    displayName: `${tag} Candidate ${suffix}`,
    summary: "Synthetic private candidate profile.",
    skills: ["fixture skill"],
    privateEmail: `${tag}-${suffix}@example.invalid`,
    privatePhone: "+10000000001",
  });
}

async function count(query: string, values: unknown[] = []) {
  const result = await pool.query<{ count: string }>(query, values);
  return Number(result.rows[0]?.count ?? 0);
}

async function createPublishedVacancy(title: string) {
  const created = await accountRequest(employer, "POST", "/jobs/me/vacancies", {
    ...vacancyBody,
    title,
  });
  expect(created.status).toBe(201);
  setClerkIdentity(randomUUID(), adminEmail);
  const approved = await adminRequest(
    "PATCH",
    `/jobs/admin/vacancies/${created.body.id}/decision`,
    { decision: "published", reason: "Synthetic CI approval." },
  );
  expect(approved.status).toBe(200);
  return created.body.id as string;
}

describe("SekayiJobs API against disposable PostgreSQL 16", () => {
  beforeAll(async () => {
    pool.options.connectionTimeoutMillis = 5_000;
    previousAdminEmails = process.env.SEKAYI_ADMIN_EMAILS;
    process.env.SEKAYI_ADMIN_EMAILS = adminEmail;
    [employer, otherEmployer, candidate, consentCandidate, rollbackCandidate] =
      await Promise.all([
        createTestAccount(),
        createTestAccount(),
        createTestAccount(),
        createTestAccount(),
        createTestAccount(),
      ]);
  }, 30_000);

  afterAll(async () => {
    if (previousAdminEmails === undefined) {
      delete process.env.SEKAYI_ADMIN_EMAILS;
    } else {
      process.env.SEKAYI_ADMIN_EMAILS = previousAdminEmails;
    }
    clerk.userId = null;
    clerk.emails = [];
  });

  it("creates employer profiles and a pending vacancy only for their owner", async () => {
    const savedEmployer = await accountRequest(
      employer,
      "PUT",
      "/jobs/me/employer",
      employerBody,
    );
    expect(savedEmployer.status).toBe(200);
    expect(savedEmployer.body.displayName).toBe(employerBody.displayName);

    const savedOtherEmployer = await accountRequest(
      otherEmployer,
      "PUT",
      "/jobs/me/employer",
      { ...employerBody, displayName: `${tag} Other employer` },
    );
    expect(savedOtherEmployer.status).toBe(200);
    const otherProfile = await accountRequest(
      otherEmployer,
      "GET",
      "/jobs/me/employer",
    );
    expect(otherProfile.body.displayName).toBe(`${tag} Other employer`);

    const created = await accountRequest(
      employer,
      "POST",
      "/jobs/me/vacancies",
      vacancyBody,
    );
    expect(created.status).toBe(201);
    expect(created.body.status).toBe("pending_review");
    vacancyId = created.body.id;

    const otherEmployerVacancies = await accountRequest(
      otherEmployer,
      "GET",
      "/jobs/me/vacancies",
    );
    expect(otherEmployerVacancies.body).toEqual([]);
    const crossOwnerEdit = await accountRequest(
      otherEmployer,
      "PATCH",
      `/jobs/me/vacancies/${vacancyId}`,
      { ...vacancyBody, title: `${tag} unauthorized edit` },
    );
    expect(crossOwnerEdit.status).toBe(404);

    const pendingList = await expressRequest(app, "GET", "/jobs/vacancies");
    expect(pendingList.status).toBe(200);
    expect(pendingList.body.some((row: { id: string }) => row.id === vacancyId))
      .toBe(false);
    const pendingDetail = await expressRequest(
      app,
      "GET",
      `/jobs/vacancies/${vacancyId}`,
    );
    expect(pendingDetail.status).toBe(404);
  });

  it("denies unauthorized moderation and publishes only after allowlisted approval", async () => {
    setClerkIdentity("");
    expect((await adminRequest("GET", "/jobs/admin/access")).status).toBe(401);

    setClerkIdentity(randomUUID(), "ordinary-user@example.invalid");
    expect((await adminRequest("GET", "/jobs/admin/access")).status).toBe(403);

    setClerkIdentity(randomUUID(), adminEmail, "unverified");
    expect((await adminRequest("GET", "/jobs/admin/vacancies")).status).toBe(403);

    setClerkIdentity(randomUUID(), adminEmail);
    const access = await adminRequest("GET", "/jobs/admin/access");
    expect(access.status).toBe(200);
    const queue = await adminRequest("GET", "/jobs/admin/vacancies");
    expect(queue.status).toBe(200);
    expect(queue.body.some((row: { id: string }) => row.id === vacancyId))
      .toBe(true);

    const approved = await adminRequest(
      "PATCH",
      `/jobs/admin/vacancies/${vacancyId}/decision`,
      { decision: "published", reason: "Synthetic CI approval." },
    );
    expect(approved.status).toBe(200);
    expect(approved.body.status).toBe("published");

    const publicList = await expressRequest(app, "GET", "/jobs/vacancies");
    expect(publicList.body.some((row: { id: string }) => row.id === vacancyId))
      .toBe(true);
    expect(JSON.stringify(publicList.body)).not.toContain("privateEmail");
    expect(JSON.stringify(publicList.body)).not.toContain("privatePhone");
    expect((await expressRequest(
      app,
      "GET",
      `/jobs/vacancies/${vacancyId}`,
    )).status).toBe(200);
  });

  it("keeps candidate details private and enforces explicit application consent and uniqueness", async () => {
    const candidateSaved = await createCandidateProfile(candidate, "one");
    expect(candidateSaved.status).toBe(200);
    expect(candidateSaved.body.visibility).toBe("private");

    const consentCandidateSaved = await createCandidateProfile(
      consentCandidate,
      "two",
    );
    expect(consentCandidateSaved.status).toBe(200);
    consentCandidateProfileId = Number((await db.select({
      id: jobsCandidateProfiles.id,
    }).from(jobsCandidateProfiles)
      .where(eq(jobsCandidateProfiles.accountId, consentCandidate.id))
      .limit(1))[0]?.id);

    const anotherAccountProfile = await accountRequest(
      otherEmployer,
      "GET",
      "/jobs/me/candidate",
    );
    expect(anotherAccountProfile.body).toBeNull();

    const missingConsent = await accountRequest(
      candidate,
      "POST",
      `/jobs/vacancies/${vacancyId}/applications`,
      { coverNote: "Synthetic application." },
    );
    expect(missingConsent.status).toBe(400);

    const privateApplication = await accountRequest(
      candidate,
      "POST",
      `/jobs/vacancies/${vacancyId}/applications`,
      { coverNote: "Synthetic application.", shareContactDetails: false },
    );
    expect(privateApplication.status).toBe(201);
    const duplicate = await accountRequest(
      candidate,
      "POST",
      `/jobs/vacancies/${vacancyId}/applications`,
      { coverNote: "Duplicate synthetic application.", shareContactDetails: true },
    );
    expect(duplicate.status).toBe(409);

    const sharedApplication = await accountRequest(
      consentCandidate,
      "POST",
      `/jobs/vacancies/${vacancyId}/applications`,
      { coverNote: "Synthetic opted-in application.", shareContactDetails: true },
    );
    expect(sharedApplication.status).toBe(201);

    const employerApplications = await accountRequest(
      employer,
      "GET",
      "/jobs/me/employer/applications",
    );
    const privateEntry = employerApplications.body.find(
      (row: { id: string }) => row.id === privateApplication.body.id,
    );
    const sharedEntry = employerApplications.body.find(
      (row: { id: string }) => row.id === sharedApplication.body.id,
    );
    expect(privateEntry.contact).toBeNull();
    expect(privateEntry).not.toHaveProperty("email");
    expect(privateEntry).not.toHaveProperty("phone");
    expect(sharedEntry.contact).toEqual({
      email: `${tag}-two@example.invalid`,
      phone: "+10000000001",
    });

    const consentRows = await db.select({
      contactShared: jobsApplications.contactShared,
      contactSharedAt: jobsApplications.contactSharedAt,
    }).from(jobsApplications)
      .where(eq(jobsApplications.candidateId, consentCandidateProfileId));
    expect(consentRows).toHaveLength(1);
    expect(consentRows[0].contactShared).toBe(true);
    expect(consentRows[0].contactSharedAt).toBeInstanceOf(Date);

    const wrongOwnerRevoke = await accountRequest(
      candidate,
      "PATCH",
      `/jobs/me/applications/${sharedApplication.body.id}/contact-consent`,
      {},
    );
    expect(wrongOwnerRevoke.status).toBe(404);
    const revoked = await accountRequest(
      consentCandidate,
      "PATCH",
      `/jobs/me/applications/${sharedApplication.body.id}/contact-consent`,
      {},
    );
    expect(revoked.status).toBe(200);
    expect(revoked.body).toEqual({
      id: sharedApplication.body.id,
      contactShared: false,
    });
    const applicationsAfterRevocation = await accountRequest(
      employer,
      "GET",
      "/jobs/me/employer/applications",
    );
    const revokedEntry = applicationsAfterRevocation.body.find(
      (row: { id: string }) => row.id === sharedApplication.body.id,
    );
    expect(revokedEntry.contactShared).toBe(false);
    expect(revokedEntry.contact).toBeNull();
    const revokedConsentRows = await db.select({
      contactShared: jobsApplications.contactShared,
      contactSharedAt: jobsApplications.contactSharedAt,
    }).from(jobsApplications)
      .where(eq(jobsApplications.candidateId, consentCandidateProfileId));
    expect(revokedConsentRows).toEqual([
      { contactShared: false, contactSharedAt: null },
    ]);
    expect(await count(
      `SELECT count(*) FROM jobs_audit_events
       WHERE actor_account_id = $1 AND action = 'application_contact_consent_revoked'`,
      [consentCandidate.id],
    )).toBe(1);
  });

  it("limits employer application management and records allowed status changes", async () => {
    const application = await accountRequest(
      candidate,
      "GET",
      "/jobs/me/applications",
    );
    const applicationId = application.body[0]?.id as string;
    expect(applicationId).toBeTruthy();

    const otherEmployerStatus = await accountRequest(
      otherEmployer,
      "PATCH",
      `/jobs/me/employer/applications/${applicationId}/status`,
      { status: "under_review" },
    );
    expect(otherEmployerStatus.status).toBe(404);

    const underReview = await accountRequest(
      employer,
      "PATCH",
      `/jobs/me/employer/applications/${applicationId}/status`,
      { status: "under_review", note: "Synthetic review." },
    );
    expect(underReview.status).toBe(200);
    const invalidTransition = await accountRequest(
      employer,
      "PATCH",
      `/jobs/me/employer/applications/${applicationId}/status`,
      { status: "hired" },
    );
    expect(invalidTransition.status).toBe(409);

    const applications = await accountRequest(
      employer,
      "GET",
      "/jobs/me/employer/applications",
    );
    const managed = applications.body.find(
      (row: { id: string }) => row.id === applicationId,
    );
    expect(managed.status).toBe("under_review");
    expect(managed.statusHistory.map(
      (entry: { toStatus: string }) => entry.toStatus,
    )).toEqual(["submitted", "under_review"]);

    const history = await db.select().from(jobsApplicationStatusHistory)
      .where(eq(jobsApplicationStatusHistory.applicationId,
        Number((await db.select({ id: jobsApplications.id })
          .from(jobsApplications)
          .where(eq(jobsApplications.publicId, applicationId))
          .limit(1))[0]?.id)));
    expect(history).toHaveLength(2);

    const appAuditCount = await count(
      `SELECT count(*) FROM jobs_audit_events
       WHERE actor_account_id = $1 AND action = 'application_submitted'`,
      [candidate.id],
    );
    const employerNotificationCount = await count(
      `SELECT count(*) FROM jobs_notifications
       WHERE account_id = $1 AND kind = 'application_received'`,
      [employer.id],
    );
    expect(appAuditCount).toBe(1);
    expect(employerNotificationCount).toBe(2);
    expect(await count(
      `SELECT count(*) FROM jobs_audit_events
       WHERE actor_account_id = $1 AND action = 'application_status_changed'`,
      [employer.id],
    )).toBe(1);
    expect(await count(
      `SELECT count(*) FROM jobs_notifications
       WHERE account_id = $1 AND kind = 'application_status'`,
      [candidate.id],
    )).toBe(1);
  });

  it("rolls back application history and audit when its notification write fails", async () => {
    const rollbackProfile = await createCandidateProfile(
      rollbackCandidate,
      "rollback",
    );
    expect(rollbackProfile.status).toBe(200);
    const beforeApplications = await count(
      `SELECT count(*) FROM jobs_applications
       WHERE candidate_id = (
         SELECT id FROM jobs_candidate_profiles WHERE account_id = $1
       ) AND vacancy_id = (
         SELECT id FROM jobs_vacancies WHERE public_id = $2
       )`,
      [rollbackCandidate.id, vacancyId],
    );
    const beforeAudits = await count(
      `SELECT count(*) FROM jobs_audit_events
       WHERE actor_account_id = $1 AND action = 'application_submitted'`,
      [rollbackCandidate.id],
    );
    const beforeNotifications = await count(
      `SELECT count(*) FROM jobs_notifications
       WHERE account_id = $1 AND kind = 'application_received'`,
      [employer.id],
    );

    await pool.query(`
      CREATE FUNCTION jobs_ci_fail_notification() RETURNS trigger
      LANGUAGE plpgsql AS $$
      BEGIN
        RAISE EXCEPTION 'synthetic notification failure'
          USING ERRCODE = 'P0001';
      END;
      $$
    `);
    await pool.query(`
      CREATE TRIGGER jobs_ci_fail_notification
      BEFORE INSERT ON jobs_notifications
      FOR EACH ROW EXECUTE FUNCTION jobs_ci_fail_notification()
    `);

    try {
      const failed = await accountRequest(
        rollbackCandidate,
        "POST",
        `/jobs/vacancies/${vacancyId}/applications`,
        { coverNote: "Synthetic rollback case.", shareContactDetails: false },
      );
      expect(failed.status).toBe(503);
    } finally {
      await pool.query(
        "DROP TRIGGER IF EXISTS jobs_ci_fail_notification ON jobs_notifications",
      );
      await pool.query("DROP FUNCTION IF EXISTS jobs_ci_fail_notification()");
    }

    expect(await count(
      `SELECT count(*) FROM jobs_applications
       WHERE candidate_id = (
         SELECT id FROM jobs_candidate_profiles WHERE account_id = $1
       ) AND vacancy_id = (
         SELECT id FROM jobs_vacancies WHERE public_id = $2
       )`,
      [rollbackCandidate.id, vacancyId],
    )).toBe(beforeApplications);
    expect(await count(
      `SELECT count(*) FROM jobs_application_status_history h
       JOIN jobs_applications a ON a.id = h.application_id
       JOIN jobs_candidate_profiles c ON c.id = a.candidate_id
       WHERE c.account_id = $1 AND a.vacancy_id = (
         SELECT id FROM jobs_vacancies WHERE public_id = $2
       )`,
      [rollbackCandidate.id, vacancyId],
    )).toBe(0);
    expect(await count(
      `SELECT count(*) FROM jobs_audit_events
       WHERE actor_account_id = $1 AND action = 'application_submitted'`,
      [rollbackCandidate.id],
    )).toBe(beforeAudits);
    expect(await count(
      `SELECT count(*) FROM jobs_notifications
       WHERE account_id = $1 AND kind = 'application_received'`,
      [employer.id],
    )).toBe(beforeNotifications);
  });

  it("withdraws an owned application and isolates notifications by account", async () => {
    const withdrawingCandidate = await createTestAccount();
    expect((await createCandidateProfile(withdrawingCandidate, "withdraw")).status)
      .toBe(200);
    const submitted = await accountRequest(
      withdrawingCandidate,
      "POST",
      `/jobs/vacancies/${vacancyId}/applications`,
      { coverNote: "Synthetic withdrawal case.", shareContactDetails: false },
    );
    expect(submitted.status).toBe(201);

    const otherCandidateWithdraw = await accountRequest(
      candidate,
      "POST",
      `/jobs/me/applications/${submitted.body.id}/withdraw`,
    );
    expect(otherCandidateWithdraw.status).toBe(404);
    const withdrawn = await accountRequest(
      withdrawingCandidate,
      "POST",
      `/jobs/me/applications/${submitted.body.id}/withdraw`,
    );
    expect(withdrawn.status).toBe(200);
    expect(withdrawn.body).toEqual({
      id: submitted.body.id,
      status: "withdrawn",
    });

    const candidateApplications = await accountRequest(
      withdrawingCandidate,
      "GET",
      "/jobs/me/applications",
    );
    expect(candidateApplications.body[0].status).toBe("withdrawn");
    expect(candidateApplications.body[0].statusHistory.map(
      (entry: { toStatus: string }) => entry.toStatus,
    )).toEqual(["submitted", "withdrawn"]);
    expect(await count(
      `SELECT count(*) FROM jobs_audit_events
       WHERE actor_account_id = $1 AND action = 'application_withdrawn'`,
      [withdrawingCandidate.id],
    )).toBe(1);
    const employerApplications = await accountRequest(
      employer,
      "GET",
      "/jobs/me/employer/applications",
    );
    expect(employerApplications.body.find(
      (row: { id: string }) => row.id === submitted.body.id,
    )?.status).toBe("withdrawn");

    const employerNotifications = await accountRequest(
      employer,
      "GET",
      "/jobs/me/notifications",
    );
    const withdrawalNotification = employerNotifications.body.find(
      (row: { kind: string; subjectId: string }) =>
        row.kind === "application_withdrawn" &&
        row.subjectId === submitted.body.id,
    );
    expect(withdrawalNotification).toBeTruthy();
    expect(employerNotifications.body.every(
      (row: { accountId: number }) => row.accountId === employer.id,
    )).toBe(true);

    const otherNotifications = await accountRequest(
      otherEmployer,
      "GET",
      "/jobs/me/notifications",
    );
    expect(otherNotifications.body.some(
      (row: { id: number }) => row.id === withdrawalNotification.id,
    )).toBe(false);
    const crossAccountRead = await accountRequest(
      otherEmployer,
      "PATCH",
      `/jobs/me/notifications/${withdrawalNotification.id}/read`,
      {},
    );
    expect(crossAccountRead.status).toBe(404);
    const ownerRead = await accountRequest(
      employer,
      "PATCH",
      `/jobs/me/notifications/${withdrawalNotification.id}/read`,
      {},
    );
    expect(ownerRead.status).toBe(204);
  });

  it("enforces published vacancy lifecycle visibility and concurrent state changes", async () => {
    const lifecycleVacancyId = await createPublishedVacancy(
      `${tag} lifecycle vacancy`,
    );
    const otherOwnerTransition = await accountRequest(
      otherEmployer,
      "PATCH",
      `/jobs/me/vacancies/${lifecycleVacancyId}/lifecycle`,
      { action: "close" },
    );
    expect(otherOwnerTransition.status).toBe(404);

    const paused = await accountRequest(
      employer,
      "PATCH",
      `/jobs/me/vacancies/${lifecycleVacancyId}/lifecycle`,
      { action: "pause" },
    );
    expect(paused.status).toBe(200);
    expect(paused.body.status).toBe("paused");
    expect((await expressRequest(
      app,
      "GET",
      `/jobs/vacancies/${lifecycleVacancyId}`,
    )).status).toBe(404);

    const resumed = await accountRequest(
      employer,
      "PATCH",
      `/jobs/me/vacancies/${lifecycleVacancyId}/lifecycle`,
      { action: "resume" },
    );
    expect(resumed.status).toBe(200);
    expect(resumed.body.status).toBe("published");
    expect((await expressRequest(
      app,
      "GET",
      `/jobs/vacancies/${lifecycleVacancyId}`,
    )).status).toBe(200);

    const closed = await accountRequest(
      employer,
      "PATCH",
      `/jobs/me/vacancies/${lifecycleVacancyId}/lifecycle`,
      { action: "close" },
    );
    expect(closed.status).toBe(200);
    expect(closed.body.status).toBe("closed");
    expect((await expressRequest(
      app,
      "GET",
      `/jobs/vacancies/${lifecycleVacancyId}`,
    )).status).toBe(404);
    expect(await count(
      `SELECT count(*) FROM jobs_audit_events
       WHERE actor_account_id = $1 AND subject_id = $2
         AND action IN ('vacancy_pause', 'vacancy_resume', 'vacancy_close')`,
      [employer.id, lifecycleVacancyId],
    )).toBe(3);

    const racingVacancyId = await createPublishedVacancy(
      `${tag} race vacancy`,
    );
    await pool.query(`
      CREATE FUNCTION jobs_ci_delay_vacancy_transition() RETURNS trigger
      LANGUAGE plpgsql AS $$
      BEGIN
        PERFORM pg_sleep(0.2);
        RETURN NEW;
      END;
      $$
    `);
    await pool.query(`
      CREATE TRIGGER jobs_ci_delay_vacancy_transition
      BEFORE UPDATE ON jobs_vacancies
      FOR EACH ROW EXECUTE FUNCTION jobs_ci_delay_vacancy_transition()
    `);
    const raceResults = await (async () => {
      try {
        return await Promise.all([
          accountRequest(
            employer,
            "PATCH",
            `/jobs/me/vacancies/${racingVacancyId}/lifecycle`,
            { action: "pause" },
          ),
          accountRequest(
            employer,
            "PATCH",
            `/jobs/me/vacancies/${racingVacancyId}/lifecycle`,
            { action: "close" },
          ),
        ]);
      } finally {
        await pool.query(
          "DROP TRIGGER IF EXISTS jobs_ci_delay_vacancy_transition ON jobs_vacancies",
        );
        await pool.query("DROP FUNCTION IF EXISTS jobs_ci_delay_vacancy_transition()");
      }
    })();
    const [racePause, raceClose] = raceResults;
    expect([racePause.status, raceClose.status].sort()).toEqual([200, 409]);
    const racePublicDetail = await expressRequest(
      app,
      "GET",
      `/jobs/vacancies/${racingVacancyId}`,
    );
    expect(racePublicDetail.status).toBe(404);
  });

  it("allows only one concurrent Marketplace recovery with the same code", async () => {
    let sellerId: number | undefined;
    try {
      const created = await marketplaceRequest("POST", "/sellers", {
        name: `${tag} Recovery Seller`,
        whatsapp: "0770000000",
        location: "Fixture location",
        product: "Synthetic recovery fixture",
      });
      expect(created.status).toBe(201);
      sellerId = created.body.seller.id;
      const recoveryCode = created.body.recoveryCode as string;
      expect(recoveryCode).toMatch(/^[A-Za-z0-9_-]{32}$/);
      expect(created.headers["cache-control"]).toBe("no-store");

      const before = await pool.query<{
        owner_credential_hash: string;
        recovery_code_hash: string;
      }>(
        "SELECT owner_credential_hash, recovery_code_hash FROM sellers WHERE id = $1",
        [sellerId],
      );
      expect(before.rows).toHaveLength(1);

      const responses = await Promise.all([
        marketplaceRequest("POST", "/sellers/recover", { recoveryCode }),
        marketplaceRequest("POST", "/sellers/recover", { recoveryCode }),
      ]);
      const successes = responses.filter((response) => response.status === 200);
      const failures = responses.filter((response) => response.status === 401);
      expect(successes).toHaveLength(1);
      expect(failures).toHaveLength(1);
      expect(successes[0].body.seller.id).toBe(sellerId);
      expect(successes[0].body.recoveryCode).not.toBe(recoveryCode);
      expect(successes[0].headers["cache-control"]).toBe("no-store");

      const after = await pool.query<{
        owner_credential_hash: string;
        recovery_code_hash: string;
      }>(
        "SELECT owner_credential_hash, recovery_code_hash FROM sellers WHERE id = $1",
        [sellerId],
      );
      expect(after.rows).toHaveLength(1);
      expect(after.rows[0].owner_credential_hash).not.toBe(
        before.rows[0].owner_credential_hash,
      );
      expect(after.rows[0].recovery_code_hash).toBe(
        hashOwnerSecret(successes[0].body.recoveryCode),
      );
      expect(after.rows[0].recovery_code_hash).not.toBe(
        hashOwnerSecret(recoveryCode),
      );

      const replay = await marketplaceRequest("POST", "/sellers/recover", {
        recoveryCode,
      });
      expect(replay.status).toBe(401);
      const afterReplay = await pool.query<{
        owner_credential_hash: string;
        recovery_code_hash: string;
      }>(
        "SELECT owner_credential_hash, recovery_code_hash FROM sellers WHERE id = $1",
        [sellerId],
      );
      expect(afterReplay.rows).toEqual(after.rows);
    } finally {
      if (sellerId !== undefined) {
        await pool.query("DELETE FROM sellers WHERE id = $1", [sellerId]);
      }
    }
  });

  it("commits only one of two concurrent employer application status changes", async () => {
    const racingCandidate = await createTestAccount();
    expect((await createCandidateProfile(racingCandidate, "status-race")).status)
      .toBe(200);
    const racingVacancyId = await createPublishedVacancy(
      `${tag} application status race`,
    );
    const submitted = await accountRequest(
      racingCandidate,
      "POST",
      `/jobs/vacancies/${racingVacancyId}/applications`,
      { coverNote: "Synthetic concurrent status case.", shareContactDetails: false },
    );
    expect(submitted.status).toBe(201);

    await pool.query(`
      CREATE FUNCTION jobs_ci_delay_application_status_update() RETURNS trigger
      LANGUAGE plpgsql AS $$
      BEGIN
        PERFORM pg_sleep(0.2);
        RETURN NEW;
      END;
      $$
    `);
    await pool.query(`
      CREATE TRIGGER jobs_ci_delay_application_status_update
      BEFORE UPDATE ON jobs_applications
      FOR EACH ROW EXECUTE FUNCTION jobs_ci_delay_application_status_update()
    `);
    let responses: Awaited<ReturnType<typeof accountRequest>>[];
    try {
      responses = await Promise.all([
        accountRequest(
          employer,
          "PATCH",
          `/jobs/me/employer/applications/${submitted.body.id}/status`,
          { status: "under_review" },
        ),
        accountRequest(
          employer,
          "PATCH",
          `/jobs/me/employer/applications/${submitted.body.id}/status`,
          { status: "rejected" },
        ),
      ]);
    } finally {
      await pool.query(
        "DROP TRIGGER IF EXISTS jobs_ci_delay_application_status_update ON jobs_applications",
      );
      await pool.query(
        "DROP FUNCTION IF EXISTS jobs_ci_delay_application_status_update()",
      );
    }

    expect(responses.map((response) => response.status).sort((a, b) => a - b))
      .toEqual([200, 409]);
    const storedApplication = await pool.query<{ id: number; status: string }>(
      "SELECT id, status FROM jobs_applications WHERE public_id = $1",
      [submitted.body.id],
    );
    expect(storedApplication.rows).toHaveLength(1);
    expect(["under_review", "rejected"]).toContain(
      storedApplication.rows[0].status,
    );

    const history = await pool.query<{ count: number }>(
      "SELECT count(*)::int AS count FROM jobs_application_status_history WHERE application_id = $1",
      [storedApplication.rows[0].id],
    );
    const audit = await pool.query<{ count: number }>(
      `SELECT count(*)::int AS count FROM jobs_audit_events
       WHERE subject_type = 'application' AND subject_id = $1
         AND action = 'application_status_changed'`,
      [submitted.body.id],
    );
    const notifications = await pool.query<{ count: number }>(
      `SELECT count(*)::int AS count FROM jobs_notifications
       WHERE account_id = $1 AND kind = 'application_status' AND subject_id = $2`,
      [racingCandidate.id, submitted.body.id],
    );
    expect(history.rows[0].count).toBe(2);
    expect(audit.rows[0].count).toBe(1);
    expect(notifications.rows[0].count).toBe(1);
  });

  it("persists only one of two competing moderator decisions", async () => {
    const pending = await accountRequest(
      employer,
      "POST",
      "/jobs/me/vacancies",
      {
        ...vacancyBody,
        title: `${tag} moderation race`,
        submit: true,
      },
    );
    expect(pending.status).toBe(201);
    setClerkIdentity(randomUUID(), adminEmail);

    await pool.query(`
      CREATE FUNCTION jobs_ci_delay_moderation_decision() RETURNS trigger
      LANGUAGE plpgsql AS $$
      BEGIN
        PERFORM pg_sleep(0.2);
        RETURN NEW;
      END;
      $$
    `);
    await pool.query(`
      CREATE TRIGGER jobs_ci_delay_moderation_decision
      BEFORE UPDATE ON jobs_vacancies
      FOR EACH ROW EXECUTE FUNCTION jobs_ci_delay_moderation_decision()
    `);
    let responses: Awaited<ReturnType<typeof adminRequest>>[];
    try {
      responses = await Promise.all([
        adminRequest(
          "PATCH",
          `/jobs/admin/vacancies/${pending.body.id}/decision`,
          { decision: "published", reason: "Concurrent synthetic approval." },
        ),
        adminRequest(
          "PATCH",
          `/jobs/admin/vacancies/${pending.body.id}/decision`,
          { decision: "rejected", reason: "Concurrent synthetic rejection." },
        ),
      ]);
    } finally {
      await pool.query(
        "DROP TRIGGER IF EXISTS jobs_ci_delay_moderation_decision ON jobs_vacancies",
      );
      await pool.query(
        "DROP FUNCTION IF EXISTS jobs_ci_delay_moderation_decision()",
      );
    }

    expect(responses.map((response) => response.status).sort((a, b) => a - b))
      .toEqual([200, 409]);
    const storedVacancy = await pool.query<{ id: number; status: string }>(
      "SELECT id, status FROM jobs_vacancies WHERE public_id = $1",
      [pending.body.id],
    );
    expect(storedVacancy.rows).toHaveLength(1);
    expect(["published", "rejected"]).toContain(storedVacancy.rows[0].status);

    const decisions = await pool.query<{ count: number; decision: string }>(
      `SELECT count(*)::int AS count, min(decision) AS decision
       FROM jobs_vacancy_moderation_events WHERE vacancy_id = $1`,
      [storedVacancy.rows[0].id],
    );
    const audit = await pool.query<{ count: number }>(
      `SELECT count(*)::int AS count FROM jobs_audit_events
       WHERE subject_type = 'vacancy' AND subject_id = $1
         AND action IN ('vacancy_published', 'vacancy_rejected')`,
      [pending.body.id],
    );
    const notifications = await pool.query<{ count: number }>(
      `SELECT count(*)::int AS count FROM jobs_notifications
       WHERE account_id = $1 AND kind = 'vacancy_moderation' AND subject_id = $2`,
      [employer.id, pending.body.id],
    );
    expect(decisions.rows[0].count).toBe(1);
    expect(decisions.rows[0].decision).toBe(storedVacancy.rows[0].status);
    expect(audit.rows[0].count).toBe(1);
    expect(notifications.rows[0].count).toBe(1);
  });
});
