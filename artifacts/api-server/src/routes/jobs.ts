import { Router, type IRouter } from "express";
import { and, desc, eq, inArray } from "drizzle-orm";
import { getAuth } from "@clerk/express";
import {
  db, jobsApplications, jobsApplicationStatusHistory, jobsAuditEvents,
  jobsCandidateProfiles, jobsEmployerProfiles, jobsNotifications,
  jobsVacancyModerationEvents, jobsVacancies,
} from "@workspace/db";
import { z } from "zod/v4";
import {
  ApplyToJobsVacancyBody,
  ApplyToJobsVacancyParams,
  CreateJobsVacancyBody,
  DecideJobsVacancyBody,
  DecideJobsVacancyParams,
  GetPublicJobsVacancyParams,
  MarkJobsNotificationReadParams,
  RevokeJobsApplicationContactConsentParams,
  SaveMyJobsCandidateBody,
  SaveMyJobsEmployerBody,
  TransitionMyJobsVacancyBody,
  TransitionMyJobsVacancyParams,
  UpdateJobsApplicationStatusBody,
  UpdateJobsApplicationStatusParams,
  UpdateMyJobsVacancyBody,
  UpdateMyJobsVacancyParams,
  WithdrawJobsApplicationParams,
} from "@workspace/api-zod";
import { requireBulkPhotoAdmin } from "../lib/bulkPhotoAdminAuth";
import { requireSameOriginWorkersRequest, requireSekayiAccount } from "../lib/sekayiAccountAuth";
import { canTransitionJobsApplication, formatEmployerApplication, nextJobsVacancyStatus } from "../lib/jobsDomain";
import { requireJobsEnabled } from "../lib/jobsFeatureGate";
import { logger } from "../lib/logger";

const router: IRouter = Router();
const safeErrorTypes = new Set([
  "Error", "TypeError", "RangeError", "SyntaxError", "ReferenceError",
  "DatabaseError", "PostgresError",
]);
const safeRequestId = (value: unknown) => {
  if (typeof value === "number" && Number.isSafeInteger(value) && value >= 0) return value;
  if (
    typeof value === "string" &&
    (/^\d{1,10}$/.test(value) || /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value))
  ) return value;
  return undefined;
};
const safeErrorType = (error: unknown) => {
  if (!(error instanceof Error)) return error === null ? "null" : typeof error;
  const name = error.constructor?.name;
  return name && safeErrorTypes.has(name) ? name : "OtherError";
};
const fail = (res: any, error: unknown) => {
  if (error instanceof z.ZodError || (error as { name?: string } | null)?.name === "ZodError") {
    return res.status(400).json({ error: "Check the submitted fields." });
  }
  const status = Number((error as { status?: number } | null)?.status);
  if (status >= 400 && status < 500) return res.status(status).json({ error: "This Jobs update conflicted with a newer state." });
  const pgError = error as { code?: string; cause?: { code?: string } } | null;
  const code = pgError?.code || pgError?.cause?.code;
  if (code === "23505") return res.status(409).json({ error: "This application or profile already exists." });
  if (code === "23503" || code === "23514") return res.status(400).json({ error: "The submitted reference or value is not allowed." });
  const requestId = safeRequestId(res.req?.id);
  const sqlState = typeof code === "string" && /^[0-9A-Z]{5}$/.test(code) ? code : undefined;
  logger.error({
    ...(requestId === undefined ? {} : { requestId }),
    route: "jobs.fail",
    errorType: safeErrorType(error),
    ...(sqlState ? { sqlState } : {}),
  }, "Jobs handler failed");
  return res.status(503).json({ error: "SekayiJobs is temporarily unavailable." });
};
const owner = (req: any) => req.sekayiAccount?.id as number;
const employerDto = (row: any) => ({
  id: row.publicId, employerType: row.employerType, displayName: row.displayName,
  description: row.description, contactEmail: row.contactEmail, contactPhone: row.contactPhone,
  createdAt: row.createdAt, updatedAt: row.updatedAt,
});
const candidateDto = (row: any) => ({
  id: row.publicId, displayName: row.displayName, summary: row.summary, skills: row.skills,
  experience: row.experience, education: row.education, privateEmail: row.privateEmail,
  privatePhone: row.privatePhone, visibility: "private", createdAt: row.createdAt, updatedAt: row.updatedAt,
});
const vacancyDto = (row: any) => ({
  id: row.publicId, title: row.title, description: row.description, location: row.location,
  employmentType: row.employmentType, workplaceType: row.workplaceType, salaryType: row.salaryType,
  salaryMin: row.salaryMin == null ? null : Number(row.salaryMin),
  salaryMax: row.salaryMax == null ? null : Number(row.salaryMax), currency: row.currency,
  status: row.status, publishedAt: row.publishedAt, submittedAt: row.submittedAt,
  createdAt: row.createdAt, updatedAt: row.updatedAt,
});
async function attachApplicationHistory<T extends { applicationInternalId: number }>(rows: T[]) {
  if (!rows.length) return [];
  const history = await db.select({
    applicationId: jobsApplicationStatusHistory.applicationId,
    fromStatus: jobsApplicationStatusHistory.fromStatus,
    toStatus: jobsApplicationStatusHistory.toStatus,
    note: jobsApplicationStatusHistory.note,
    createdAt: jobsApplicationStatusHistory.createdAt,
  }).from(jobsApplicationStatusHistory)
    .where(inArray(jobsApplicationStatusHistory.applicationId, rows.map((row) => row.applicationInternalId)))
    .orderBy(jobsApplicationStatusHistory.createdAt);
  const byApplication = new Map<number, typeof history>();
  for (const entry of history) byApplication.set(entry.applicationId, [...(byApplication.get(entry.applicationId) || []), entry]);
  return rows.map(({ applicationInternalId, ...row }) => ({
    ...row,
    statusHistory: (byApplication.get(applicationInternalId) || []).map(({ fromStatus, toStatus, note, createdAt }) => ({ fromStatus, toStatus, note, createdAt })),
  }));
}

router.use(requireJobsEnabled);

router.get("/jobs/vacancies", async (_req, res) => {
  try {
    const rows = await db.select({
      id: jobsVacancies.publicId, title: jobsVacancies.title, description: jobsVacancies.description,
      location: jobsVacancies.location, employmentType: jobsVacancies.employmentType,
      workplaceType: jobsVacancies.workplaceType, salaryType: jobsVacancies.salaryType,
      salaryMin: jobsVacancies.salaryMin, salaryMax: jobsVacancies.salaryMax, currency: jobsVacancies.currency,
      publishedAt: jobsVacancies.publishedAt, employer: jobsEmployerProfiles.displayName,
      employerType: jobsEmployerProfiles.employerType,
    }).from(jobsVacancies).innerJoin(jobsEmployerProfiles, eq(jobsVacancies.employerId, jobsEmployerProfiles.id))
      .where(eq(jobsVacancies.status, "published")).orderBy(desc(jobsVacancies.publishedAt)).limit(100);
    res.json(rows.map((row) => ({
      ...row,
      salaryMin: row.salaryMin == null ? null : Number(row.salaryMin),
      salaryMax: row.salaryMax == null ? null : Number(row.salaryMax),
    })));
  } catch (e) { return fail(res, e); }
});
router.get("/jobs/vacancies/:vacancyId", async (req, res) => {
  try {
    const { vacancyId } = GetPublicJobsVacancyParams.parse(req.params);
    const [row] = await db.select({
      id: jobsVacancies.publicId, title: jobsVacancies.title, description: jobsVacancies.description,
      location: jobsVacancies.location, employmentType: jobsVacancies.employmentType,
      workplaceType: jobsVacancies.workplaceType, salaryType: jobsVacancies.salaryType,
      salaryMin: jobsVacancies.salaryMin, salaryMax: jobsVacancies.salaryMax, currency: jobsVacancies.currency,
      publishedAt: jobsVacancies.publishedAt, employer: jobsEmployerProfiles.displayName,
      employerType: jobsEmployerProfiles.employerType,
    }).from(jobsVacancies).innerJoin(jobsEmployerProfiles, eq(jobsVacancies.employerId, jobsEmployerProfiles.id))
      .where(and(eq(jobsVacancies.publicId, vacancyId), eq(jobsVacancies.status, "published"))).limit(1);
    if (!row) return res.status(404).json({ error: "Vacancy not found." });
    res.json({
      ...row,
      salaryMin: row.salaryMin == null ? null : Number(row.salaryMin),
      salaryMax: row.salaryMax == null ? null : Number(row.salaryMax),
    });
  } catch (e) { return fail(res, e); }
});
router.get("/jobs/me/employer", requireSekayiAccount, async (req, res) => {
  try {
    const [row] = await db.select().from(jobsEmployerProfiles).where(eq(jobsEmployerProfiles.accountId, owner(req))).limit(1);
    res.json(row ? employerDto(row) : null);
  } catch (e) { return fail(res, e); }
});
router.get("/jobs/me/vacancies", requireSekayiAccount, async (req, res) => {
  try {
    const [employer] = await db.select({ id: jobsEmployerProfiles.id }).from(jobsEmployerProfiles).where(eq(jobsEmployerProfiles.accountId, owner(req))).limit(1);
    if (!employer) return res.json([]);
    const rows = await db.select().from(jobsVacancies).where(eq(jobsVacancies.employerId, employer.id)).orderBy(desc(jobsVacancies.updatedAt));
    res.json(rows.map(vacancyDto));
  } catch (e) { return fail(res, e); }
});
router.patch("/jobs/me/vacancies/:vacancyId", requireSameOriginWorkersRequest, requireSekayiAccount, async (req, res) => {
  try {
    const { vacancyId } = UpdateMyJobsVacancyParams.parse(req.params);
    const input = UpdateMyJobsVacancyBody.parse(req.body);
    const [employer] = await db.select({ id: jobsEmployerProfiles.id }).from(jobsEmployerProfiles).where(eq(jobsEmployerProfiles.accountId, owner(req))).limit(1);
    const [existing] = employer ? await db.select().from(jobsVacancies).where(and(eq(jobsVacancies.publicId, vacancyId), eq(jobsVacancies.employerId, employer.id))).limit(1) : [];
    if (!existing || !["draft", "rejected"].includes(existing.status)) return res.status(404).json({ error: "Editable vacancy not found." });
    const updated = await db.transaction(async (tx) => {
      const [saved] = await tx.update(jobsVacancies).set({
        title: input.title, description: input.description, location: input.location,
        employmentType: input.employmentType, workplaceType: input.workplaceType,
        salaryType: input.salaryType, salaryMin: input.salaryMin?.toString() ?? null,
        salaryMax: input.salaryMax?.toString() ?? null,
        status: input.submit ? "pending_review" : "draft", submittedAt: input.submit ? new Date() : null, updatedAt: new Date(),
      }).where(eq(jobsVacancies.id, existing.id)).returning();
      await tx.insert(jobsAuditEvents).values({ actorAccountId: owner(req), actorType: "account", action: input.submit ? "vacancy_resubmitted" : "vacancy_updated", subjectType: "vacancy", subjectId: saved.publicId });
      return saved;
    });
    res.json(vacancyDto(updated));
  } catch (e) { return fail(res, e); }
});
router.patch("/jobs/me/vacancies/:vacancyId/lifecycle", requireSameOriginWorkersRequest, requireSekayiAccount, async (req, res) => {
  try {
    const { vacancyId } = TransitionMyJobsVacancyParams.parse(req.params);
    const { action } = TransitionMyJobsVacancyBody.parse(req.body);
    const [employer] = await db.select({ id: jobsEmployerProfiles.id }).from(jobsEmployerProfiles)
      .where(eq(jobsEmployerProfiles.accountId, owner(req))).limit(1);
    const [vacancy] = employer ? await db.select().from(jobsVacancies)
      .where(and(eq(jobsVacancies.publicId, vacancyId), eq(jobsVacancies.employerId, employer.id))).limit(1) : [];
    if (!vacancy) return res.status(404).json({ error: "Vacancy not found." });
    const status = nextJobsVacancyStatus(vacancy.status, action);
    if (!status) return res.status(409).json({ error: "This vacancy transition is not allowed." });
    const saved = await db.transaction(async (tx) => {
      const [updated] = await tx.update(jobsVacancies).set({
        status,
        publishedAt: status === "published" ? new Date() : vacancy.publishedAt,
        updatedAt: new Date(),
      }).where(and(eq(jobsVacancies.id, vacancy.id), eq(jobsVacancies.status, vacancy.status))).returning();
      if (!updated) throw Object.assign(new Error("Concurrent vacancy transition."), { status: 409 });
      await tx.insert(jobsAuditEvents).values({
        actorAccountId: owner(req), actorType: "account", action: `vacancy_${action}`,
        subjectType: "vacancy", subjectId: vacancy.publicId,
      });
      return updated;
    });
    res.json(vacancyDto(saved));
  } catch (e) { return fail(res, e); }
});
router.put("/jobs/me/employer", requireSameOriginWorkersRequest, requireSekayiAccount, async (req, res) => {
  try {
    const input = SaveMyJobsEmployerBody.parse(req.body);
    const row = await db.transaction(async (tx) => {
      const [saved] = await tx.insert(jobsEmployerProfiles).values({ ...input, accountId: owner(req) })
        .onConflictDoUpdate({ target: jobsEmployerProfiles.accountId, set: { ...input, updatedAt: new Date() } }).returning();
      await tx.insert(jobsAuditEvents).values({ actorAccountId: owner(req), actorType: "account", action: "employer_profile_saved", subjectType: "employer", subjectId: saved.publicId });
      return saved;
    });
    res.json(employerDto(row));
  } catch (e) { return fail(res, e); }
});
router.post("/jobs/me/vacancies", requireSameOriginWorkersRequest, requireSekayiAccount, async (req, res) => {
  try {
    const input = CreateJobsVacancyBody.parse(req.body);
    const [employer] = await db.select().from(jobsEmployerProfiles).where(eq(jobsEmployerProfiles.accountId, owner(req))).limit(1);
    if (!employer) return res.status(409).json({ error: "Create an employer profile first." });
    const row = await db.transaction(async (tx) => {
      const [created] = await tx.insert(jobsVacancies).values({
        employerId: employer.id, title: input.title, description: input.description,
        location: input.location, employmentType: input.employmentType, workplaceType: input.workplaceType,
        salaryType: input.salaryType, salaryMin: input.salaryMin?.toString(), salaryMax: input.salaryMax?.toString(),
        status: input.submit ? "pending_review" : "draft", submittedAt: input.submit ? new Date() : null,
      }).returning();
      await tx.insert(jobsAuditEvents).values({ actorAccountId: owner(req), actorType: "account", action: input.submit ? "vacancy_submitted" : "vacancy_created", subjectType: "vacancy", subjectId: created.publicId });
      return created;
    });
    res.status(201).json(vacancyDto(row));
  } catch (e) { return fail(res, e); }
});
router.put("/jobs/me/candidate", requireSameOriginWorkersRequest, requireSekayiAccount, async (req, res) => {
  try {
    const input = SaveMyJobsCandidateBody.parse(req.body);
    const row = await db.transaction(async (tx) => {
      const [saved] = await tx.insert(jobsCandidateProfiles).values({ ...input, accountId: owner(req), visibility: "private" })
        .onConflictDoUpdate({ target: jobsCandidateProfiles.accountId, set: { ...input, visibility: "private", updatedAt: new Date() } }).returning();
      await tx.insert(jobsAuditEvents).values({ actorAccountId: owner(req), actorType: "account", action: "candidate_profile_saved", subjectType: "candidate", subjectId: saved.publicId });
      return saved;
    });
    res.json(candidateDto(row));
  } catch (e) { return fail(res, e); }
});
router.get("/jobs/me/candidate", requireSekayiAccount, async (req, res) => {
  try {
    const [row] = await db.select().from(jobsCandidateProfiles).where(eq(jobsCandidateProfiles.accountId, owner(req))).limit(1);
    res.json(row ? candidateDto(row) : null);
  } catch (e) { return fail(res, e); }
});
router.post("/jobs/vacancies/:vacancyId/applications", requireSameOriginWorkersRequest, requireSekayiAccount, async (req, res) => {
  try {
    const { vacancyId } = ApplyToJobsVacancyParams.parse(req.params);
    const input = ApplyToJobsVacancyBody.parse(req.body);
    const [candidate] = await db.select().from(jobsCandidateProfiles).where(eq(jobsCandidateProfiles.accountId, owner(req))).limit(1);
    if (!candidate) return res.status(409).json({ error: "Create a candidate profile first." });
    const [vacancy] = await db.select().from(jobsVacancies).where(and(eq(jobsVacancies.publicId, vacancyId), eq(jobsVacancies.status, "published"))).limit(1);
    if (!vacancy) return res.status(404).json({ error: "Vacancy not found." });
    const [employer] = await db.select({ accountId: jobsEmployerProfiles.accountId }).from(jobsEmployerProfiles).where(eq(jobsEmployerProfiles.id, vacancy.employerId)).limit(1);
    const row = await db.transaction(async (tx) => {
      const [created] = await tx.insert(jobsApplications).values({
        vacancyId: vacancy.id, candidateId: candidate.id, coverNote: input.coverNote,
        contactShared: input.shareContactDetails, contactSharedAt: input.shareContactDetails ? new Date() : null,
      }).returning({ id: jobsApplications.id, publicId: jobsApplications.publicId, status: jobsApplications.status });
      await tx.insert(jobsApplicationStatusHistory).values({ applicationId: created.id, toStatus: "submitted", actorAccountId: owner(req) });
      await tx.insert(jobsAuditEvents).values({
        actorAccountId: owner(req), actorType: "account", action: "application_submitted",
        subjectType: "application", subjectId: created.publicId,
        metadata: { contactShared: input.shareContactDetails },
      });
      await tx.insert(jobsNotifications).values({ accountId: employer.accountId, kind: "application_received", subjectId: created.publicId, message: "A candidate applied to your vacancy." });
      return created;
    });
    res.status(201).json({ id: row.publicId, status: row.status });
  } catch (e) { return fail(res, e); }
});
router.get("/jobs/me/employer/applications", requireSekayiAccount, async (req, res) => {
  try {
    const [employer] = await db.select().from(jobsEmployerProfiles).where(eq(jobsEmployerProfiles.accountId, owner(req))).limit(1);
    if (!employer) return res.json([]);
    const rows = await db.select({
      applicationInternalId: jobsApplications.id,
      id: jobsApplications.publicId, status: jobsApplications.status, coverNote: jobsApplications.coverNote,
      contactShared: jobsApplications.contactShared, createdAt: jobsApplications.createdAt,
      candidateName: jobsCandidateProfiles.displayName, summary: jobsCandidateProfiles.summary,
      skills: jobsCandidateProfiles.skills, email: jobsCandidateProfiles.privateEmail, phone: jobsCandidateProfiles.privatePhone,
      vacancyId: jobsVacancies.publicId, vacancyTitle: jobsVacancies.title,
    }).from(jobsApplications).innerJoin(jobsVacancies, eq(jobsApplications.vacancyId, jobsVacancies.id))
      .innerJoin(jobsCandidateProfiles, eq(jobsApplications.candidateId, jobsCandidateProfiles.id))
      .where(eq(jobsVacancies.employerId, employer.id)).orderBy(desc(jobsApplications.createdAt));
    res.json((await attachApplicationHistory(rows)).map(formatEmployerApplication));
  } catch (e) { return fail(res, e); }
});
router.get("/jobs/me/applications", requireSekayiAccount, async (req, res) => {
  try {
    const [candidate] = await db.select({ id: jobsCandidateProfiles.id }).from(jobsCandidateProfiles).where(eq(jobsCandidateProfiles.accountId, owner(req))).limit(1);
    if (!candidate) return res.json([]);
    const rows = await db.select({
      applicationInternalId: jobsApplications.id,
      id: jobsApplications.publicId, status: jobsApplications.status, coverNote: jobsApplications.coverNote,
      createdAt: jobsApplications.createdAt, contactShared: jobsApplications.contactShared,
      vacancyId: jobsVacancies.publicId, vacancyTitle: jobsVacancies.title,
    }).from(jobsApplications).innerJoin(jobsVacancies, eq(jobsApplications.vacancyId, jobsVacancies.id))
       .where(eq(jobsApplications.candidateId, candidate.id)).orderBy(desc(jobsApplications.createdAt));
    res.json(await attachApplicationHistory(rows));
  } catch (e) { return fail(res, e); }
});
router.post("/jobs/me/applications/:applicationId/withdraw", requireSameOriginWorkersRequest, requireSekayiAccount, async (req, res) => {
  try {
    const { applicationId } = WithdrawJobsApplicationParams.parse(req.params);
    const [candidate] = await db.select({ id: jobsCandidateProfiles.id }).from(jobsCandidateProfiles).where(eq(jobsCandidateProfiles.accountId, owner(req))).limit(1);
    const [app] = candidate ? await db.select().from(jobsApplications).where(and(eq(jobsApplications.publicId, applicationId), eq(jobsApplications.candidateId, candidate.id))).limit(1) : [];
    if (!app || !["submitted", "under_review"].includes(app.status)) return res.status(404).json({ error: "Withdrawable application not found." });
    await db.transaction(async (tx) => {
      const [updated] = await tx.update(jobsApplications).set({ status: "withdrawn", updatedAt: new Date() })
        .where(and(eq(jobsApplications.id, app.id), eq(jobsApplications.status, app.status))).returning({ id: jobsApplications.id });
      if (!updated) throw Object.assign(new Error("Concurrent application update."), { status: 409 });
      await tx.insert(jobsApplicationStatusHistory).values({ applicationId: app.id, fromStatus: app.status, toStatus: "withdrawn", actorAccountId: owner(req) });
      await tx.insert(jobsAuditEvents).values({ actorAccountId: owner(req), actorType: "account", action: "application_withdrawn", subjectType: "application", subjectId: app.publicId });
      const [employer] = await tx.select({ accountId: jobsEmployerProfiles.accountId }).from(jobsVacancies)
        .innerJoin(jobsEmployerProfiles, eq(jobsVacancies.employerId, jobsEmployerProfiles.id))
        .where(eq(jobsVacancies.id, app.vacancyId)).limit(1);
      await tx.insert(jobsNotifications).values({
        accountId: employer.accountId, kind: "application_withdrawn", subjectId: app.publicId,
        message: "A candidate withdrew their application.",
      });
    });
    res.json({ id: app.publicId, status: "withdrawn" });
  } catch (e) { return fail(res, e); }
});
router.patch("/jobs/me/applications/:applicationId/contact-consent", requireSameOriginWorkersRequest, requireSekayiAccount, async (req, res) => {
  try {
    const { applicationId } = RevokeJobsApplicationContactConsentParams.parse(req.params);
    const [candidate] = await db.select({ id: jobsCandidateProfiles.id }).from(jobsCandidateProfiles)
      .where(eq(jobsCandidateProfiles.accountId, owner(req))).limit(1);
    const [application] = candidate ? await db.select().from(jobsApplications)
      .where(and(eq(jobsApplications.publicId, applicationId), eq(jobsApplications.candidateId, candidate.id))).limit(1) : [];
    if (!application) return res.status(404).json({ error: "Application not found." });
    if (!application.contactShared) return res.json({ id: application.publicId, contactShared: false });
    await db.transaction(async (tx) => {
      const [updated] = await tx.update(jobsApplications).set({
        contactShared: false,
        contactSharedAt: null,
        updatedAt: new Date(),
      }).where(and(eq(jobsApplications.id, application.id), eq(jobsApplications.contactShared, true)))
        .returning({ id: jobsApplications.id });
      if (!updated) throw Object.assign(new Error("Concurrent consent change."), { status: 409 });
      await tx.insert(jobsAuditEvents).values({
        actorAccountId: owner(req), actorType: "account", action: "application_contact_consent_revoked",
        subjectType: "application", subjectId: application.publicId,
      });
    });
    res.json({ id: application.publicId, contactShared: false });
  } catch (e) { return fail(res, e); }
});
router.patch("/jobs/me/employer/applications/:applicationId/status", requireSameOriginWorkersRequest, requireSekayiAccount, async (req, res) => {
  try {
    const { applicationId } = UpdateJobsApplicationStatusParams.parse(req.params);
    const input = UpdateJobsApplicationStatusBody.parse(req.body);
    const [employer] = await db.select().from(jobsEmployerProfiles).where(eq(jobsEmployerProfiles.accountId, owner(req))).limit(1);
    const [app] = employer ? await db.select({ application: jobsApplications, employerAccount: jobsEmployerProfiles.accountId }).from(jobsApplications)
      .innerJoin(jobsVacancies, eq(jobsApplications.vacancyId, jobsVacancies.id)).innerJoin(jobsEmployerProfiles, eq(jobsVacancies.employerId, jobsEmployerProfiles.id))
      .where(and(eq(jobsApplications.publicId, applicationId), eq(jobsEmployerProfiles.id, employer.id))).limit(1) : [];
    if (!app) return res.status(404).json({ error: "Application not found." });
    if (!canTransitionJobsApplication(app.application.status, input.status)) {
      return res.status(409).json({ error: "This application status transition is not allowed." });
    }
    await db.transaction(async (tx) => {
      const [updated] = await tx.update(jobsApplications).set({ status: input.status, updatedAt: new Date() })
        .where(and(eq(jobsApplications.id, app.application.id), eq(jobsApplications.status, app.application.status))).returning({ id: jobsApplications.id });
      if (!updated) throw Object.assign(new Error("Concurrent application update."), { status: 409 });
      await tx.insert(jobsApplicationStatusHistory).values({ applicationId: app.application.id, fromStatus: app.application.status, toStatus: input.status, actorAccountId: owner(req), note: input.note });
      await tx.insert(jobsAuditEvents).values({ actorAccountId: owner(req), actorType: "account", action: "application_status_changed", subjectType: "application", subjectId: app.application.publicId });
      const [candidate] = await tx.select({ accountId: jobsCandidateProfiles.accountId }).from(jobsCandidateProfiles).where(eq(jobsCandidateProfiles.id, app.application.candidateId)).limit(1);
      await tx.insert(jobsNotifications).values({ accountId: candidate.accountId, kind: "application_status", subjectId: app.application.publicId, message: `Application status updated to ${input.status.replaceAll("_", " ")}.` });
    });
    res.json({ id: app.application.publicId, status: input.status });
  } catch (e) { return fail(res, e); }
});
router.get("/jobs/admin/vacancies", requireBulkPhotoAdmin, async (_req, res) => {
  try {
    const rows = await db.select({
      id: jobsVacancies.publicId, title: jobsVacancies.title, description: jobsVacancies.description,
      location: jobsVacancies.location, employmentType: jobsVacancies.employmentType,
      workplaceType: jobsVacancies.workplaceType, salaryType: jobsVacancies.salaryType,
      salaryMin: jobsVacancies.salaryMin, salaryMax: jobsVacancies.salaryMax, currency: jobsVacancies.currency,
      status: jobsVacancies.status, submittedAt: jobsVacancies.submittedAt,
      employer: jobsEmployerProfiles.displayName,
    }).from(jobsVacancies).innerJoin(jobsEmployerProfiles, eq(jobsVacancies.employerId, jobsEmployerProfiles.id))
      .where(eq(jobsVacancies.status, "pending_review")).orderBy(jobsVacancies.submittedAt).limit(100);
    res.json(rows.map((row) => ({
      ...row,
      salaryMin: row.salaryMin == null ? null : Number(row.salaryMin),
      salaryMax: row.salaryMax == null ? null : Number(row.salaryMax),
    })));
  } catch (e) { return fail(res, e); }
});
router.get("/jobs/admin/access", requireBulkPhotoAdmin, (_req, res) => res.json({ authorized: true }));
router.patch("/jobs/admin/vacancies/:vacancyId/decision", requireSameOriginWorkersRequest, requireBulkPhotoAdmin, async (req, res) => {
  try {
    const { vacancyId } = DecideJobsVacancyParams.parse(req.params);
    const input = DecideJobsVacancyBody.parse(req.body);
    const [vacancy] = await db.select().from(jobsVacancies).where(eq(jobsVacancies.publicId, vacancyId)).limit(1);
    if (!vacancy || vacancy.status !== "pending_review") return res.status(404).json({ error: "Pending vacancy not found." });
    const moderatorRef = getAuth(req).userId || "admin";
    await db.transaction(async (tx) => {
      const [updated] = await tx.update(jobsVacancies).set({ status: input.decision, publishedAt: input.decision === "published" ? new Date() : null, updatedAt: new Date() })
        .where(and(eq(jobsVacancies.id, vacancy.id), eq(jobsVacancies.status, "pending_review"))).returning({ id: jobsVacancies.id });
      if (!updated) throw Object.assign(new Error("Concurrent moderation decision."), { status: 409 });
      await tx.insert(jobsVacancyModerationEvents).values({ vacancyId: vacancy.id, decision: input.decision, reason: input.reason, moderatorRef });
      await tx.insert(jobsAuditEvents).values({ actorType: "admin", action: `vacancy_${input.decision}`, subjectType: "vacancy", subjectId: vacancy.publicId });
      const [employer] = await tx.select({ accountId: jobsEmployerProfiles.accountId }).from(jobsEmployerProfiles).where(eq(jobsEmployerProfiles.id, vacancy.employerId)).limit(1);
      await tx.insert(jobsNotifications).values({ accountId: employer.accountId, kind: "vacancy_moderation", subjectId: vacancy.publicId, message: `Your vacancy was ${input.decision}.` });
    });
    res.json({ id: vacancy.publicId, status: input.decision });
  } catch (e) { return fail(res, e); }
});
router.get("/jobs/me/notifications", requireSekayiAccount, async (req, res) => {
  try { res.json(await db.select().from(jobsNotifications).where(eq(jobsNotifications.accountId, owner(req))).orderBy(desc(jobsNotifications.createdAt)).limit(100)); }
  catch (e) { fail(res, e); }
});
router.patch("/jobs/me/notifications/:notificationId/read", requireSameOriginWorkersRequest, requireSekayiAccount, async (req, res) => {
  try {
    const { notificationId } = MarkJobsNotificationReadParams.parse(req.params);
    const [row] = await db.update(jobsNotifications).set({ readAt: new Date() })
      .where(and(eq(jobsNotifications.id, notificationId), eq(jobsNotifications.accountId, owner(req)))).returning({ id: jobsNotifications.id });
    if (!row) return res.status(404).json({ error: "Notification not found." });
    res.status(204).end();
  } catch (e) { return fail(res, e); }
});

export default router;
