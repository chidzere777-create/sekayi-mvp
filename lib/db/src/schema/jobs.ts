import { sql } from "drizzle-orm";
import {
  boolean, check, index, integer, jsonb, numeric, pgTable, serial,
  text, timestamp, unique, uuid,
} from "drizzle-orm/pg-core";
import { sekayiAccounts } from "./workers";

export const jobsEmployerProfiles = pgTable("jobs_employer_profiles", {
  id: serial("id").primaryKey(),
  publicId: uuid("public_id").defaultRandom().notNull().unique(),
  accountId: integer("account_id").notNull().references(() => sekayiAccounts.id, { onDelete: "cascade" }).unique(),
  employerType: text("employer_type").notNull(),
  displayName: text("display_name").notNull(),
  description: text("description"),
  contactEmail: text("contact_email"),
  contactPhone: text("contact_phone"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [check("jobs_employer_profiles_employer_type_check", sql`${t.employerType} IN ('company','individual')`)]);

export const jobsCandidateProfiles = pgTable("jobs_candidate_profiles", {
  id: serial("id").primaryKey(),
  publicId: uuid("public_id").defaultRandom().notNull().unique(),
  accountId: integer("account_id").notNull().references(() => sekayiAccounts.id, { onDelete: "cascade" }).unique(),
  displayName: text("display_name").notNull(),
  summary: text("summary"),
  skills: jsonb("skills").$type<string[]>().notNull().default([]),
  experience: text("experience"),
  education: text("education"),
  privateEmail: text("private_email"),
  privatePhone: text("private_phone"),
  visibility: text("visibility").notNull().default("private"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [check("jobs_candidate_profiles_visibility_check", sql`${t.visibility} = 'private'`)]);

export const jobsCategories = pgTable("jobs_categories", {
  id: serial("id").primaryKey(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  active: boolean("active").notNull().default(true),
});

export const jobsVacancies = pgTable("jobs_vacancies", {
  id: serial("id").primaryKey(),
  publicId: uuid("public_id").defaultRandom().notNull().unique(),
  employerId: integer("employer_id").notNull().references(() => jobsEmployerProfiles.id, { onDelete: "restrict" }),
  categoryId: integer("category_id").references(() => jobsCategories.id, { onDelete: "set null" }),
  title: text("title").notNull(),
  description: text("description").notNull(),
  location: text("location"),
  employmentType: text("employment_type").notNull(),
  workplaceType: text("workplace_type").notNull(),
  salaryType: text("salary_type").notNull().default("not_disclosed"),
  salaryMin: numeric("salary_min", { precision: 12, scale: 2 }),
  salaryMax: numeric("salary_max", { precision: 12, scale: 2 }),
  currency: text("currency").notNull().default("USD"),
  status: text("status").notNull().default("draft"),
  submittedAt: timestamp("submitted_at", { withTimezone: true }),
  publishedAt: timestamp("published_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  index("jobs_vacancies_public_idx").on(t.status, t.publishedAt),
  index("jobs_vacancies_employer_idx").on(t.employerId, t.updatedAt),
  check("jobs_vacancies_status_check", sql`${t.status} IN ('draft','pending_review','published','rejected','paused','closed')`),
  check("jobs_vacancies_employment_type_check", sql`${t.employmentType} IN ('full_time','part_time','contract','temporary','internship')`),
  check("jobs_vacancies_workplace_type_check", sql`${t.workplaceType} IN ('onsite','hybrid','remote')`),
  check("jobs_vacancies_check", sql`${t.salaryMin} IS NULL OR ${t.salaryMax} IS NULL OR ${t.salaryMin} <= ${t.salaryMax}`),
]);

export const jobsApplications = pgTable("jobs_applications", {
  id: serial("id").primaryKey(),
  publicId: uuid("public_id").defaultRandom().notNull().unique(),
  vacancyId: integer("vacancy_id").notNull().references(() => jobsVacancies.id, { onDelete: "restrict" }),
  candidateId: integer("candidate_id").notNull().references(() => jobsCandidateProfiles.id, { onDelete: "restrict" }),
  coverNote: text("cover_note"),
  status: text("status").notNull().default("submitted"),
  contactShared: boolean("contact_shared").notNull().default(false),
  contactSharedAt: timestamp("contact_shared_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  unique("jobs_applications_vacancy_id_candidate_id_key").on(t.vacancyId, t.candidateId),
  index("jobs_applications_vacancy_idx").on(t.vacancyId, t.createdAt),
  check("jobs_applications_status_check", sql`${t.status} IN ('submitted','under_review','shortlisted','interview','offered','hired','rejected','withdrawn')`),
  check("jobs_applications_check", sql`(${t.contactShared} = false AND ${t.contactSharedAt} IS NULL) OR (${t.contactShared} = true AND ${t.contactSharedAt} IS NOT NULL)`),
]);

export const jobsApplicationStatusHistory = pgTable("jobs_application_status_history", {
  id: serial("id").primaryKey(),
  applicationId: integer("application_id").notNull().references(() => jobsApplications.id, { onDelete: "cascade" }),
  fromStatus: text("from_status"),
  toStatus: text("to_status").notNull(),
  actorAccountId: integer("actor_account_id").references(() => sekayiAccounts.id, { onDelete: "set null" }),
  note: text("note"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [index("jobs_application_history_idx").on(t.applicationId, t.createdAt)]);

export const jobsVacancyModerationEvents = pgTable("jobs_vacancy_moderation_events", {
  id: serial("id").primaryKey(),
  vacancyId: integer("vacancy_id").notNull().references(() => jobsVacancies.id, { onDelete: "cascade" }),
  decision: text("decision").notNull(),
  reason: text("reason"),
  moderatorRef: text("moderator_ref").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [index("jobs_moderation_vacancy_idx").on(t.vacancyId, t.createdAt)]);

export const jobsNotifications = pgTable("jobs_notifications", {
  id: serial("id").primaryKey(),
  accountId: integer("account_id").notNull().references(() => sekayiAccounts.id, { onDelete: "cascade" }),
  kind: text("kind").notNull(),
  subjectId: uuid("subject_id"),
  message: text("message").notNull(),
  readAt: timestamp("read_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [index("jobs_notifications_account_idx").on(t.accountId, t.createdAt)]);

export const jobsAuditEvents = pgTable("jobs_audit_events", {
  id: serial("id").primaryKey(),
  actorAccountId: integer("actor_account_id").references(() => sekayiAccounts.id, { onDelete: "set null" }),
  actorType: text("actor_type").notNull(),
  action: text("action").notNull(),
  subjectType: text("subject_type").notNull(),
  subjectId: uuid("subject_id"),
  metadata: jsonb("metadata").$type<Record<string, unknown>>().notNull().default({}),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [index("jobs_audit_subject_idx").on(t.subjectType, t.subjectId, t.createdAt)]);
