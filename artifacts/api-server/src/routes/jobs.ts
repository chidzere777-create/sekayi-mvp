import { Router, type IRouter } from "express";
import { and, desc, eq } from "drizzle-orm";
import { getAuth } from "@clerk/express";
import {
  db, jobsApplications, jobsApplicationStatusHistory, jobsAuditEvents,
  jobsCandidateProfiles, jobsEmployerProfiles, jobsNotifications,
  jobsVacancyModerationEvents, jobsVacancies,
} from "@workspace/db";
import { z } from "zod/v4";
import { requireBulkPhotoAdmin } from "../lib/bulkPhotoAdminAuth";
import { requireSameOriginWorkersRequest, requireSekayiAccount } from "../lib/sekayiAccountAuth";

const router: IRouter = Router();
const employerInput = z.object({
  employerType: z.enum(["company", "individual"]),
  displayName: z.string().trim().min(1).max(160),
  description: z.string().trim().max(4000).nullable().optional(),
  contactEmail: z.email().max(254).nullable().optional(),
  contactPhone: z.string().trim().max(40).nullable().optional(),
});
const vacancyInput = z.object({
  title: z.string().trim().min(3).max(160),
  description: z.string().trim().min(20).max(12000),
  location: z.string().trim().max(160).nullable().optional(),
  employmentType: z.enum(["full_time", "part_time", "contract", "temporary", "internship"]),
  workplaceType: z.enum(["onsite", "hybrid", "remote"]),
  salaryType: z.enum(["fixed", "range", "negotiable", "not_disclosed"]).default("not_disclosed"),
  salaryMin: z.number().nonnegative().nullable().optional(),
  salaryMax: z.number().nonnegative().nullable().optional(),
  submit: z.boolean().default(false),
});
const candidateInput = z.object({
  displayName: z.string().trim().min(1).max(160),
  summary: z.string().trim().max(4000).nullable().optional(),
  skills: z.array(z.string().trim().min(1).max(80)).max(30).default([]),
  experience: z.string().trim().max(4000).nullable().optional(),
  education: z.string().trim().max(4000).nullable().optional(),
  privateEmail: z.email().max(254).nullable().optional(),
  privatePhone: z.string().trim().max(40).nullable().optional(),
});
const applicationInput = z.object({
  coverNote: z.string().trim().max(4000).nullable().optional(),
  shareContactDetails: z.boolean(),
});
const statusInput = z.object({
  status: z.enum(["under_review", "shortlisted", "interview", "offered", "hired", "rejected"]),
  note: z.string().trim().max(1000).nullable().optional(),
});
const moderationInput = z.object({
  decision: z.enum(["published", "rejected"]),
  reason: z.string().trim().min(1).max(1000),
});
const fail = (res: any, error: unknown) => {
  if (error instanceof z.ZodError) return res.status(400).json({ error: "Check the submitted fields." });
  return res.status(503).json({ error: "SekayiJobs is temporarily unavailable." });
};
const owner = (req: any) => req.sekayiAccount?.id as number;

router.use((_req, res, next) => { res.set("Cache-Control", "no-store"); next(); });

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
    res.json(rows);
  } catch (e) { return fail(res, e); }
});
router.get("/jobs/me/employer", requireSekayiAccount, async (req, res) => {
  try {
    const [row] = await db.select().from(jobsEmployerProfiles).where(eq(jobsEmployerProfiles.accountId, owner(req))).limit(1);
    res.json(row ?? null);
  } catch (e) { return fail(res, e); }
});
router.put("/jobs/me/employer", requireSekayiAccount, requireSameOriginWorkersRequest, async (req, res) => {
  try {
    const input = employerInput.parse(req.body);
    const [row] = await db.insert(jobsEmployerProfiles).values({ ...input, accountId: owner(req) })
      .onConflictDoUpdate({ target: jobsEmployerProfiles.accountId, set: { ...input, updatedAt: new Date() } }).returning();
    await db.insert(jobsAuditEvents).values({ actorAccountId: owner(req), actorType: "account", action: "employer_profile_saved", subjectType: "employer", subjectId: row.publicId });
    res.json(row);
  } catch (e) { return fail(res, e); }
});
router.post("/jobs/me/vacancies", requireSekayiAccount, requireSameOriginWorkersRequest, async (req, res) => {
  try {
    const input = vacancyInput.parse(req.body);
    const [employer] = await db.select().from(jobsEmployerProfiles).where(eq(jobsEmployerProfiles.accountId, owner(req))).limit(1);
    if (!employer) return res.status(409).json({ error: "Create an employer profile first." });
    const [row] = await db.insert(jobsVacancies).values({
      employerId: employer.id, title: input.title, description: input.description,
      location: input.location, employmentType: input.employmentType, workplaceType: input.workplaceType,
      salaryType: input.salaryType, salaryMin: input.salaryMin?.toString(), salaryMax: input.salaryMax?.toString(),
      status: input.submit ? "pending_review" : "draft", submittedAt: input.submit ? new Date() : null,
    }).returning();
    await db.insert(jobsAuditEvents).values({ actorAccountId: owner(req), actorType: "account", action: input.submit ? "vacancy_submitted" : "vacancy_created", subjectType: "vacancy", subjectId: row.publicId });
    res.status(201).json(row);
  } catch (e) { return fail(res, e); }
});
router.put("/jobs/me/candidate", requireSekayiAccount, requireSameOriginWorkersRequest, async (req, res) => {
  try {
    const input = candidateInput.parse(req.body);
    const [row] = await db.insert(jobsCandidateProfiles).values({ ...input, accountId: owner(req), visibility: "private" })
      .onConflictDoUpdate({ target: jobsCandidateProfiles.accountId, set: { ...input, visibility: "private", updatedAt: new Date() } }).returning();
    res.json(row);
  } catch (e) { return fail(res, e); }
});
router.post("/jobs/vacancies/:vacancyId/applications", requireSekayiAccount, requireSameOriginWorkersRequest, async (req, res) => {
  try {
    const input = applicationInput.parse(req.body);
    const [candidate] = await db.select().from(jobsCandidateProfiles).where(eq(jobsCandidateProfiles.accountId, owner(req))).limit(1);
    if (!candidate) return res.status(409).json({ error: "Create a candidate profile first." });
    const [vacancy] = await db.select().from(jobsVacancies).where(and(eq(jobsVacancies.publicId, req.params.vacancyId as string), eq(jobsVacancies.status, "published"))).limit(1);
    if (!vacancy) return res.status(404).json({ error: "Vacancy not found." });
    const [row] = await db.insert(jobsApplications).values({
      vacancyId: vacancy.id, candidateId: candidate.id, coverNote: input.coverNote,
      contactShared: input.shareContactDetails, contactSharedAt: input.shareContactDetails ? new Date() : null,
    }).returning({ id: jobsApplications.id, publicId: jobsApplications.publicId, status: jobsApplications.status });
    await db.insert(jobsApplicationStatusHistory).values({ applicationId: row.id, toStatus: "submitted", actorAccountId: owner(req) });
    await db.insert(jobsNotifications).values({ accountId: (await db.select({ accountId: jobsEmployerProfiles.accountId }).from(jobsEmployerProfiles).where(eq(jobsEmployerProfiles.id, vacancy.employerId)).limit(1))[0].accountId, kind: "application_received", subjectId: row.publicId, message: "A candidate applied to your vacancy." });
    res.status(201).json(row);
  } catch (e) { return fail(res, e); }
});
router.get("/jobs/me/applications", requireSekayiAccount, async (req, res) => {
  try {
    const [employer] = await db.select().from(jobsEmployerProfiles).where(eq(jobsEmployerProfiles.accountId, owner(req))).limit(1);
    if (!employer) return res.json([]);
    const rows = await db.select({
      id: jobsApplications.publicId, status: jobsApplications.status, coverNote: jobsApplications.coverNote,
      contactShared: jobsApplications.contactShared, createdAt: jobsApplications.createdAt,
      candidateName: jobsCandidateProfiles.displayName, summary: jobsCandidateProfiles.summary,
      skills: jobsCandidateProfiles.skills, email: jobsCandidateProfiles.privateEmail, phone: jobsCandidateProfiles.privatePhone,
      vacancyId: jobsVacancies.publicId, vacancyTitle: jobsVacancies.title,
    }).from(jobsApplications).innerJoin(jobsVacancies, eq(jobsApplications.vacancyId, jobsVacancies.id))
      .innerJoin(jobsCandidateProfiles, eq(jobsApplications.candidateId, jobsCandidateProfiles.id))
      .where(eq(jobsVacancies.employerId, employer.id)).orderBy(desc(jobsApplications.createdAt));
    res.json(rows.map(({ email, phone, contactShared, ...row }) => ({ ...row, contact: contactShared ? { email, phone } : null })));
  } catch (e) { return fail(res, e); }
});
router.patch("/jobs/me/applications/:id/status", requireSekayiAccount, requireSameOriginWorkersRequest, async (req, res) => {
  try {
    const input = statusInput.parse(req.body);
    const [employer] = await db.select().from(jobsEmployerProfiles).where(eq(jobsEmployerProfiles.accountId, owner(req))).limit(1);
    const [app] = employer ? await db.select({ application: jobsApplications, employerAccount: jobsEmployerProfiles.accountId }).from(jobsApplications)
      .innerJoin(jobsVacancies, eq(jobsApplications.vacancyId, jobsVacancies.id)).innerJoin(jobsEmployerProfiles, eq(jobsVacancies.employerId, jobsEmployerProfiles.id))
      .where(and(eq(jobsApplications.publicId, req.params.id as string), eq(jobsEmployerProfiles.id, employer.id))).limit(1) : [];
    if (!app) return res.status(404).json({ error: "Application not found." });
    await db.transaction(async (tx) => {
      await tx.update(jobsApplications).set({ status: input.status, updatedAt: new Date() }).where(eq(jobsApplications.id, app.application.id));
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
    res.json(await db.select().from(jobsVacancies).where(eq(jobsVacancies.status, "pending_review")).orderBy(jobsVacancies.submittedAt).limit(100));
  } catch (e) { return fail(res, e); }
});
router.patch("/jobs/admin/vacancies/:id", requireBulkPhotoAdmin, requireSameOriginWorkersRequest, async (req, res) => {
  try {
    const input = moderationInput.parse(req.body);
    const [vacancy] = await db.select().from(jobsVacancies).where(eq(jobsVacancies.publicId, req.params.id as string)).limit(1);
    if (!vacancy || vacancy.status !== "pending_review") return res.status(404).json({ error: "Pending vacancy not found." });
    const moderatorRef = getAuth(req).userId || "admin";
    await db.transaction(async (tx) => {
      await tx.update(jobsVacancies).set({ status: input.decision, publishedAt: input.decision === "published" ? new Date() : null, updatedAt: new Date() }).where(eq(jobsVacancies.id, vacancy.id));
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

export default router;
