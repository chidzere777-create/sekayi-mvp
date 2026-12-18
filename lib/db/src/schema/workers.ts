import { sql } from "drizzle-orm";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import {
  AnyPgColumn,
  boolean,
  check,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  serial,
  smallint,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

export const sekayiAccounts = pgTable(
  "sekayi_accounts",
  {
    id: serial("id").primaryKey(),
    publicId: uuid("public_id").defaultRandom().notNull().unique(),
    status: text("status").notNull().default("active"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [check("sekayi_accounts_status_check", sql`${table.status} IN ('active', 'suspended', 'closed')`)],
);

export const sekayiAccountRoles = pgTable(
  "sekayi_account_roles",
  {
    id: serial("id").primaryKey(),
    accountId: integer("account_id")
      .notNull()
      .references(() => sekayiAccounts.id, { onDelete: "cascade" }),
    role: text("role").notNull(),
    status: text("status").notNull().default("active"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique("sekayi_account_roles_account_role_unique").on(table.accountId, table.role),
    check("sekayi_account_roles_role_check", sql`${table.role} IN ('customer', 'provider')`),
    check("sekayi_account_roles_status_check", sql`${table.status} IN ('active', 'revoked')`),
  ],
);

export const sekayiAccountSessions = pgTable(
  "sekayi_account_sessions",
  {
    id: serial("id").primaryKey(),
    accountId: integer("account_id")
      .notNull()
      .references(() => sekayiAccounts.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull().unique(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("sekayi_account_sessions_account_idx").on(table.accountId)],
);

export const sekayiAccountRecoveryCodes = pgTable(
  "sekayi_account_recovery_codes",
  {
    id: serial("id").primaryKey(),
    accountId: integer("account_id")
      .notNull()
      .references(() => sekayiAccounts.id, { onDelete: "cascade" }),
    codeHash: text("code_hash").notNull().unique(),
    consumedAt: timestamp("consumed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("sekayi_account_recovery_active_unique")
      .on(table.accountId)
      .where(sql`${table.consumedAt} IS NULL`),
  ],
);

export const sekayiIdentityLinks = pgTable(
  "sekayi_identity_links",
  {
    id: serial("id").primaryKey(),
    accountId: integer("account_id")
      .notNull()
      .references(() => sekayiAccounts.id, { onDelete: "restrict" }),
    sourceSystem: text("source_system").notNull(),
    sourceRecordId: text("source_record_id").notNull(),
    claimStatus: text("claim_status").notNull().default("pending"),
    proofMethod: text("proof_method"),
    verifiedAt: timestamp("verified_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique("sekayi_identity_links_source_record_unique").on(
      table.sourceSystem,
      table.sourceRecordId,
    ),
    index("sekayi_identity_links_account_idx").on(table.accountId),
    check("sekayi_identity_links_status_check", sql`${table.claimStatus} IN ('pending', 'verified', 'rejected', 'revoked')`),
  ],
);

export const workersCategories = pgTable(
  "workers_categories",
  {
    id: serial("id").primaryKey(),
    slug: text("slug").notNull().unique(),
    name: text("name").notNull(),
    displayOrder: smallint("display_order").notNull(),
    active: boolean("active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique("workers_categories_order_unique").on(table.displayOrder),
  ],
);

export const workersSubcategories = pgTable(
  "workers_subcategories",
  {
    id: serial("id").primaryKey(),
    categoryId: integer("category_id")
      .notNull()
      .references(() => workersCategories.id, { onDelete: "restrict" }),
    slug: text("slug").notNull(),
    name: text("name").notNull(),
    displayOrder: smallint("display_order").notNull().default(1),
    active: boolean("active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique("workers_subcategories_category_slug_unique").on(table.categoryId, table.slug),
    index("workers_subcategories_category_order_idx").on(table.categoryId, table.displayOrder),
  ],
);

export const workersLocations = pgTable(
  "workers_locations",
  {
    id: serial("id").primaryKey(),
    parentId: integer("parent_id").references((): AnyPgColumn => workersLocations.id, {
      onDelete: "restrict",
    }),
    slug: text("slug").notNull().unique(),
    name: text("name").notNull(),
    locationType: text("location_type").notNull(),
    countryCode: text("country_code").notNull().default("ZW"),
    active: boolean("active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("workers_locations_parent_type_idx").on(table.parentId, table.locationType),
    check("workers_locations_type_check", sql`${table.locationType} IN ('country', 'province', 'district', 'city', 'suburb')`),
    check("workers_locations_country_code_check", sql`length(${table.countryCode}) = 2`),
  ],
);

export const workersProviders = pgTable(
  "workers_providers",
  {
    id: serial("id").primaryKey(),
    publicId: uuid("public_id").defaultRandom().notNull().unique(),
    ownerAccountId: integer("owner_account_id")
      .notNull()
      .references(() => sekayiAccounts.id, { onDelete: "restrict" }),
    providerType: text("provider_type").notNull().default("individual"),
    publicName: text("public_name").notNull(),
    businessName: text("business_name"),
    introduction: text("introduction").notNull().default(""),
    businessInformation: text("business_information").notNull().default(""),
    availability: text("availability").notNull().default(""),
    deliveryModes: jsonb("delivery_modes").$type<string[]>().notNull().default([]),
    qualifications: jsonb("qualifications").$type<string[]>().notNull().default([]),
    generalLocationId: integer("general_location_id").references(
      () => workersLocations.id,
      { onDelete: "restrict" },
    ),
    privatePhone: text("private_phone"),
    privateEmail: text("private_email"),
    publicPhone: text("public_phone"),
    publicWhatsApp: text("public_whatsapp"),
    publicContactOptIn: boolean("public_contact_opt_in").notNull().default(false),
    publicContactConsentedAt: timestamp("public_contact_consented_at", {
      withTimezone: true,
    }),
    publicContactPendingReview: boolean("public_contact_pending_review")
      .notNull()
      .default(false),
    status: text("status").notNull().default("draft"),
    submittedAt: timestamp("submitted_at", { withTimezone: true }),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique("workers_providers_owner_unique").on(table.ownerAccountId),
    index("workers_providers_status_name_idx").on(table.status, table.publicName),
    index("workers_providers_location_status_idx").on(table.generalLocationId, table.status),
    check("workers_providers_type_check", sql`${table.providerType} IN ('individual', 'business')`),
    check("workers_providers_status_check", sql`${table.status} IN ('draft', 'pending_review', 'published', 'changes_requested', 'rejected', 'paused', 'suspended')`),
  ],
);

export const workersProviderSkills = pgTable(
  "workers_provider_skills",
  {
    id: serial("id").primaryKey(),
    providerId: integer("provider_id")
      .notNull()
      .references(() => workersProviders.id, { onDelete: "cascade" }),
    categoryId: integer("category_id")
      .notNull()
      .references(() => workersCategories.id, { onDelete: "restrict" }),
    subcategoryId: integer("subcategory_id").references(
      () => workersSubcategories.id,
      { onDelete: "restrict" },
    ),
    skillName: text("skill_name").notNull(),
    experienceYears: smallint("experience_years"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique("workers_provider_skills_unique").on(
      table.providerId,
      table.categoryId,
      table.skillName,
    ),
    index("workers_provider_skills_category_provider_idx").on(
      table.categoryId,
      table.providerId,
    ),
    check("workers_provider_skills_experience_check", sql`${table.experienceYears} IS NULL OR ${table.experienceYears} BETWEEN 0 AND 80`),
  ],
);

export const workersProviderServiceAreas = pgTable(
  "workers_provider_service_areas",
  {
    id: serial("id").primaryKey(),
    providerId: integer("provider_id")
      .notNull()
      .references(() => workersProviders.id, { onDelete: "cascade" }),
    locationId: integer("location_id")
      .notNull()
      .references(() => workersLocations.id, { onDelete: "restrict" }),
    coverageType: text("coverage_type").notNull().default("serves"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique("workers_provider_service_areas_unique").on(table.providerId, table.locationId),
    index("workers_provider_service_areas_location_provider_idx").on(
      table.locationId,
      table.providerId,
    ),
    check("workers_provider_service_areas_type_check", sql`${table.coverageType} IN ('primary', 'serves')`),
  ],
);

export const workersVerificationCases = pgTable(
  "workers_verification_cases",
  {
    id: serial("id").primaryKey(),
    providerId: integer("provider_id")
      .notNull()
      .references(() => workersProviders.id, { onDelete: "restrict" }),
    checkType: text("check_type").notNull(),
    status: text("status").notNull().default("submitted"),
    submittedAt: timestamp("submitted_at", { withTimezone: true }).defaultNow().notNull(),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    reviewerSubject: text("reviewer_subject"),
    decisionNote: text("decision_note"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("workers_verification_cases_provider_status_idx").on(table.providerId, table.status),
    index("workers_verification_cases_review_queue_idx").on(table.status, table.submittedAt),
    check("workers_verification_cases_type_check", sql`${table.checkType} IN ('identity', 'professional', 'business')`),
    check("workers_verification_cases_status_check", sql`${table.status} IN ('submitted', 'in_review', 'needs_evidence', 'verified', 'rejected', 'expired')`),
  ],
);

export const workersVerificationEvidence = pgTable(
  "workers_verification_evidence",
  {
    id: serial("id").primaryKey(),
    caseId: integer("case_id")
      .notNull()
      .references(() => workersVerificationCases.id, { onDelete: "cascade" }),
    storageReference: text("storage_reference").notNull(),
    evidenceType: text("evidence_type").notNull(),
    uploadedAt: timestamp("uploaded_at", { withTimezone: true }).defaultNow().notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
  },
  (table) => [index("workers_verification_evidence_case_idx").on(table.caseId)],
);

export const workersAuditEvents = pgTable(
  "workers_audit_events",
  {
    id: serial("id").primaryKey(),
    accountActorId: integer("account_actor_id").references(() => sekayiAccounts.id, {
      onDelete: "set null",
    }),
    adminSubject: text("admin_subject"),
    action: text("action").notNull(),
    subjectType: text("subject_type").notNull(),
    subjectId: text("subject_id").notNull(),
    metadata: jsonb("metadata").$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("workers_audit_subject_idx").on(table.subjectType, table.subjectId, table.createdAt),
    index("workers_audit_actor_idx").on(table.accountActorId, table.createdAt),
  ],
);

export const workersServiceRequests = pgTable(
  "workers_service_requests",
  {
    id: serial("id").primaryKey(),
    publicId: uuid("public_id").defaultRandom().notNull().unique(),
    customerAccountId: integer("customer_account_id")
      .notNull()
      .references(() => sekayiAccounts.id, { onDelete: "restrict" }),
    categoryId: integer("category_id")
      .notNull()
      .references(() => workersCategories.id, { onDelete: "restrict" }),
    locationId: integer("location_id")
      .notNull()
      .references(() => workersLocations.id, { onDelete: "restrict" }),
    title: text("title").notNull(),
    description: text("description").notNull(),
    exactAddress: text("exact_address"),
    idempotencyKey: uuid("idempotency_key"),
    preferredStartAt: timestamp("preferred_start_at", { withTimezone: true }),
    status: text("status").notNull().default("open"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("workers_service_requests_customer_idempotency_unique")
      .on(table.customerAccountId, table.idempotencyKey)
      .where(sql`${table.idempotencyKey} IS NOT NULL`),
    index("workers_service_requests_customer_status_idx").on(
      table.customerAccountId,
      table.status,
      table.createdAt,
    ),
    index("workers_service_requests_category_location_idx").on(
      table.categoryId,
      table.locationId,
      table.status,
    ),
    check("workers_service_requests_status_check", sql`${table.status} IN ('open', 'quoted', 'booked', 'cancelled', 'closed')`),
  ],
);

export const workersRequestRecipients = pgTable(
  "workers_request_recipients",
  {
    id: serial("id").primaryKey(),
    requestId: integer("request_id")
      .notNull()
      .references(() => workersServiceRequests.id, { onDelete: "cascade" }),
    providerId: integer("provider_id")
      .notNull()
      .references(() => workersProviders.id, { onDelete: "restrict" }),
    recipientSlot: smallint("recipient_slot").notNull(),
    status: text("status").notNull().default("invited"),
    respondedAt: timestamp("responded_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique("workers_request_recipients_slot_unique").on(table.requestId, table.recipientSlot),
    unique("workers_request_recipients_provider_unique").on(table.requestId, table.providerId),
    index("workers_request_recipients_provider_status_idx").on(table.providerId, table.status),
    check("workers_request_recipients_slot_check", sql`${table.recipientSlot} BETWEEN 1 AND 5`),
    check("workers_request_recipients_status_check", sql`${table.status} IN ('invited', 'viewed', 'declined', 'quoted', 'withdrawn')`),
  ],
);

export const workersQuotes = pgTable(
  "workers_quotes",
  {
    id: serial("id").primaryKey(),
    publicId: uuid("public_id").defaultRandom().notNull().unique(),
    recipientId: integer("recipient_id")
      .notNull()
      .references(() => workersRequestRecipients.id, { onDelete: "restrict" }),
    version: smallint("version").notNull().default(1),
    summary: text("summary").notNull(),
    amount: numeric("amount", { precision: 12, scale: 2 }).notNull(),
    currencyCode: text("currency_code").notNull(),
    validUntil: timestamp("valid_until", { withTimezone: true }),
    status: text("status").notNull().default("sent"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique("workers_quotes_recipient_version_unique").on(table.recipientId, table.version),
    index("workers_quotes_recipient_status_idx").on(table.recipientId, table.status),
    check("workers_quotes_amount_check", sql`${table.amount} >= 0`),
    check("workers_quotes_currency_check", sql`${table.currencyCode} ~ '^[A-Z]{3}$'`),
    check("workers_quotes_status_check", sql`${table.status} IN ('sent', 'accepted', 'declined', 'expired', 'superseded', 'withdrawn')`),
  ],
);

export const workersQuoteItems = pgTable(
  "workers_quote_items",
  {
    id: serial("id").primaryKey(),
    quoteId: integer("quote_id")
      .notNull()
      .references(() => workersQuotes.id, { onDelete: "cascade" }),
    description: text("description").notNull(),
    quantity: numeric("quantity", { precision: 10, scale: 2 }).notNull().default("1"),
    unitAmount: numeric("unit_amount", { precision: 12, scale: 2 }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("workers_quote_items_quote_idx").on(table.quoteId),
    check("workers_quote_items_quantity_check", sql`${table.quantity} > 0`),
    check("workers_quote_items_amount_check", sql`${table.unitAmount} >= 0`),
  ],
);

export const workersBookings = pgTable(
  "workers_bookings",
  {
    id: serial("id").primaryKey(),
    publicId: uuid("public_id").defaultRandom().notNull().unique(),
    requestId: integer("request_id")
      .notNull()
      .references(() => workersServiceRequests.id, { onDelete: "restrict" }),
    quoteId: integer("quote_id")
      .notNull()
      .references(() => workersQuotes.id, { onDelete: "restrict" }),
    providerId: integer("provider_id")
      .notNull()
      .references(() => workersProviders.id, { onDelete: "restrict" }),
    customerAccountId: integer("customer_account_id")
      .notNull()
      .references(() => sekayiAccounts.id, { onDelete: "restrict" }),
    status: text("status").notNull().default("confirmed"),
    scheduledStartAt: timestamp("scheduled_start_at", { withTimezone: true }),
    serviceTimezone: text("service_timezone").notNull().default("Africa/Harare"),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique("workers_bookings_request_unique").on(table.requestId),
    unique("workers_bookings_quote_unique").on(table.quoteId),
    index("workers_bookings_customer_status_idx").on(
      table.customerAccountId,
      table.status,
      table.scheduledStartAt,
    ),
    index("workers_bookings_provider_status_idx").on(
      table.providerId,
      table.status,
      table.scheduledStartAt,
    ),
    check("workers_bookings_status_check", sql`${table.status} IN ('confirmed', 'in_progress', 'completed', 'cancelled', 'disputed')`),
  ],
);

export const workersDisputes = pgTable(
  "workers_disputes",
  {
    id: serial("id").primaryKey(),
    publicId: uuid("public_id").defaultRandom().notNull().unique(),
    bookingId: integer("booking_id")
      .notNull()
      .references(() => workersBookings.id, { onDelete: "restrict" }),
    openedByAccountId: integer("opened_by_account_id")
      .notNull()
      .references(() => sekayiAccounts.id, { onDelete: "restrict" }),
    idempotencyKey: uuid("idempotency_key"),
    reasonCode: text("reason_code").notNull(),
    description: text("description").notNull(),
    requestedOutcome: text("requested_outcome"),
    previousBookingStatus: text("previous_booking_status").notNull(),
    status: text("status").notNull().default("awaiting_provider"),
    providerResponseDueAt: timestamp("provider_response_due_at", { withTimezone: true }).notNull(),
    assignedAdminSubject: text("assigned_admin_subject"),
    resolutionCode: text("resolution_code"),
    resolutionSummary: text("resolution_summary"),
    version: integer("version").notNull().default(1),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
  },
  (table) => [
    unique("workers_disputes_booking_unique").on(table.bookingId),
    uniqueIndex("workers_disputes_opener_idempotency_unique")
      .on(table.openedByAccountId, table.idempotencyKey)
      .where(sql`${table.idempotencyKey} IS NOT NULL`),
    index("workers_disputes_status_updated_idx").on(table.status, table.updatedAt, table.id),
    index("workers_disputes_admin_assignee_idx").on(table.assignedAdminSubject, table.status),
    check(
      "workers_disputes_reason_check",
      sql`${table.reasonCode} IN ('incomplete_work', 'poor_workmanship', 'property_damage', 'missed_appointment', 'price_scope_dispute', 'communication_issue', 'other')`,
    ),
    check(
      "workers_disputes_previous_booking_status_check",
      sql`${table.previousBookingStatus} IN ('confirmed', 'in_progress', 'completed')`,
    ),
    check(
      "workers_disputes_status_check",
      sql`${table.status} IN ('awaiting_provider', 'awaiting_customer', 'under_review', 'resolved', 'dismissed')`,
    ),
    check(
      "workers_disputes_resolution_check",
      sql`${table.resolutionCode} IS NULL OR ${table.resolutionCode} IN ('customer_supported', 'provider_supported', 'mutual_agreement', 'inconclusive', 'out_of_scope')`,
    ),
    check("workers_disputes_version_check", sql`${table.version} > 0`),
  ],
);

export const workersDisputeEntries = pgTable(
  "workers_dispute_entries",
  {
    id: serial("id").primaryKey(),
    publicId: uuid("public_id").defaultRandom().notNull().unique(),
    disputeId: integer("dispute_id")
      .notNull()
      .references(() => workersDisputes.id, { onDelete: "restrict" }),
    actorAccountId: integer("actor_account_id").references(() => sekayiAccounts.id, {
      onDelete: "set null",
    }),
    adminSubject: text("admin_subject"),
    actorRole: text("actor_role").notNull(),
    visibility: text("visibility").notNull().default("participants"),
    entryType: text("entry_type").notNull(),
    body: text("body"),
    metadata: jsonb("metadata").$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("workers_dispute_entries_dispute_created_idx").on(
      table.disputeId,
      table.createdAt,
      table.id,
    ),
    check(
      "workers_dispute_entries_actor_role_check",
      sql`${table.actorRole} IN ('customer', 'provider', 'admin', 'system')`,
    ),
    check(
      "workers_dispute_entries_visibility_check",
      sql`${table.visibility} IN ('participants', 'admin_only')`,
    ),
    check(
      "workers_dispute_entries_type_check",
      sql`${table.entryType} IN ('opened', 'message', 'provider_response', 'information_requested', 'assigned', 'decision', 'reopened')`,
    ),
    check(
      "workers_dispute_entries_body_length_check",
      sql`${table.body} IS NULL OR length(${table.body}) <= 5000`,
    ),
  ],
);

export const workersDisputeEvidence = pgTable(
  "workers_dispute_evidence",
  {
    id: serial("id").primaryKey(),
    publicId: uuid("public_id").defaultRandom().notNull().unique(),
    disputeId: integer("dispute_id")
      .notNull()
      .references(() => workersDisputes.id, { onDelete: "restrict" }),
    uploaderAccountId: integer("uploader_account_id")
      .notNull()
      .references(() => sekayiAccounts.id, { onDelete: "restrict" }),
    objectKey: text("object_key").notNull().unique(),
    contentType: text("content_type").notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    sha256: text("sha256"),
    scanStatus: text("scan_status").notNull().default("quarantined"),
    uploadedAt: timestamp("uploaded_at", { withTimezone: true }).defaultNow().notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (table) => [
    index("workers_dispute_evidence_dispute_idx").on(table.disputeId, table.uploadedAt),
    check("workers_dispute_evidence_size_check", sql`${table.sizeBytes} > 0`),
    check(
      "workers_dispute_evidence_scan_status_check",
      sql`${table.scanStatus} IN ('quarantined', 'clean', 'rejected', 'deleted')`,
    ),
    check(
      "workers_dispute_evidence_content_type_check",
      sql`${table.contentType} IN ('image/jpeg', 'image/png', 'application/pdf')`,
    ),
  ],
);

export const workersReviews = pgTable(
  "workers_reviews",
  {
    id: serial("id").primaryKey(),
    bookingId: integer("booking_id")
      .notNull()
      .references(() => workersBookings.id, { onDelete: "restrict" }),
    customerAccountId: integer("customer_account_id")
      .notNull()
      .references(() => sekayiAccounts.id, { onDelete: "restrict" }),
    providerId: integer("provider_id")
      .notNull()
      .references(() => workersProviders.id, { onDelete: "restrict" }),
    rating: smallint("rating").notNull(),
    comment: text("comment"),
    status: text("status").notNull().default("pending_moderation"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique("workers_reviews_booking_unique").on(table.bookingId),
    index("workers_reviews_provider_status_idx").on(
      table.providerId,
      table.status,
      table.createdAt,
    ),
    check("workers_reviews_rating_check", sql`${table.rating} BETWEEN 1 AND 5`),
    check("workers_reviews_status_check", sql`${table.status} IN ('pending_moderation', 'published', 'rejected', 'removed')`),
  ],
);

export const workersNotifications = pgTable(
  "workers_notifications",
  {
    id: serial("id").primaryKey(),
    accountId: integer("account_id")
      .notNull()
      .references(() => sekayiAccounts.id, { onDelete: "cascade" }),
    eventType: text("event_type").notNull(),
    title: text("title").notNull(),
    message: text("message").notNull(),
    readAt: timestamp("read_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("workers_notifications_account_created_idx").on(table.accountId, table.createdAt)],
);

export const workersRateLimitBuckets = pgTable(
  "workers_rate_limit_buckets",
  {
    id: serial("id").primaryKey(),
    scope: text("scope").notNull(),
    keyHash: text("key_hash").notNull(),
    requestTimestamps: jsonb("request_timestamps").$type<number[]>().notNull().default([]),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique("workers_rate_limit_buckets_scope_hash_unique").on(table.scope, table.keyHash),
    index("workers_rate_limit_buckets_expiry_idx").on(table.expiresAt),
  ],
);

export const insertWorkersProviderSchema = createInsertSchema(workersProviders).omit({
  id: true,
  publicId: true,
  status: true,
  submittedAt: true,
  reviewedAt: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertWorkersProvider = z.infer<typeof insertWorkersProviderSchema>;
export type WorkersProvider = typeof workersProviders.$inferSelect;
export type WorkersCategory = typeof workersCategories.$inferSelect;
export type WorkersLocation = typeof workersLocations.$inferSelect;
export type WorkersServiceRequest = typeof workersServiceRequests.$inferSelect;
export type WorkersQuote = typeof workersQuotes.$inferSelect;
export type WorkersBooking = typeof workersBookings.$inferSelect;
