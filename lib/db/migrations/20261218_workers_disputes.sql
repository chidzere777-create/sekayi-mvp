CREATE TABLE "workers_disputes" (
  "id" serial PRIMARY KEY NOT NULL,
  "public_id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "booking_id" integer NOT NULL,
  "opened_by_account_id" integer NOT NULL,
  "idempotency_key" uuid,
  "reason_code" text NOT NULL,
  "description" text NOT NULL,
  "requested_outcome" text,
  "previous_booking_status" text NOT NULL,
  "status" text DEFAULT 'awaiting_provider' NOT NULL,
  "provider_response_due_at" timestamp with time zone NOT NULL,
  "assigned_admin_subject" text,
  "resolution_code" text,
  "resolution_summary" text,
  "version" integer DEFAULT 1 NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  "resolved_at" timestamp with time zone,
  CONSTRAINT "workers_disputes_public_id_unique" UNIQUE("public_id"),
  CONSTRAINT "workers_disputes_booking_unique" UNIQUE("booking_id"),
  CONSTRAINT "workers_disputes_booking_id_fkey"
    FOREIGN KEY ("booking_id") REFERENCES "workers_bookings"("id") ON DELETE RESTRICT,
  CONSTRAINT "workers_disputes_opened_by_account_id_fkey"
    FOREIGN KEY ("opened_by_account_id") REFERENCES "sekayi_accounts"("id") ON DELETE RESTRICT,
  CONSTRAINT "workers_disputes_reason_check"
    CHECK ("reason_code" IN ('incomplete_work', 'poor_workmanship', 'property_damage', 'missed_appointment', 'price_scope_dispute', 'communication_issue', 'other')),
  CONSTRAINT "workers_disputes_previous_booking_status_check"
    CHECK ("previous_booking_status" IN ('confirmed', 'in_progress', 'completed')),
  CONSTRAINT "workers_disputes_status_check"
    CHECK ("status" IN ('awaiting_provider', 'awaiting_customer', 'under_review', 'resolved', 'dismissed')),
  CONSTRAINT "workers_disputes_resolution_check"
    CHECK ("resolution_code" IS NULL OR "resolution_code" IN ('customer_supported', 'provider_supported', 'mutual_agreement', 'inconclusive', 'out_of_scope')),
  CONSTRAINT "workers_disputes_version_check" CHECK ("version" > 0)
);

CREATE INDEX "workers_disputes_status_updated_idx"
  ON "workers_disputes" ("status", "updated_at", "id");
CREATE INDEX "workers_disputes_admin_assignee_idx"
  ON "workers_disputes" ("assigned_admin_subject", "status");
CREATE UNIQUE INDEX "workers_disputes_opener_idempotency_unique"
  ON "workers_disputes" ("opened_by_account_id", "idempotency_key")
  WHERE "idempotency_key" IS NOT NULL;

CREATE TABLE "workers_dispute_entries" (
  "id" serial PRIMARY KEY NOT NULL,
  "public_id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "dispute_id" integer NOT NULL,
  "actor_account_id" integer,
  "admin_subject" text,
  "actor_role" text NOT NULL,
  "visibility" text DEFAULT 'participants' NOT NULL,
  "entry_type" text NOT NULL,
  "body" text,
  "metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "workers_dispute_entries_public_id_unique" UNIQUE("public_id"),
  CONSTRAINT "workers_dispute_entries_dispute_id_fkey"
    FOREIGN KEY ("dispute_id") REFERENCES "workers_disputes"("id") ON DELETE RESTRICT,
  CONSTRAINT "workers_dispute_entries_actor_account_id_fkey"
    FOREIGN KEY ("actor_account_id") REFERENCES "sekayi_accounts"("id") ON DELETE SET NULL,
  CONSTRAINT "workers_dispute_entries_actor_role_check"
    CHECK ("actor_role" IN ('customer', 'provider', 'admin', 'system')),
  CONSTRAINT "workers_dispute_entries_visibility_check"
    CHECK ("visibility" IN ('participants', 'admin_only')),
  CONSTRAINT "workers_dispute_entries_type_check"
    CHECK ("entry_type" IN ('opened', 'message', 'provider_response', 'information_requested', 'assigned', 'decision', 'reopened')),
  CONSTRAINT "workers_dispute_entries_body_length_check"
    CHECK ("body" IS NULL OR length("body") <= 5000)
);

CREATE INDEX "workers_dispute_entries_dispute_created_idx"
  ON "workers_dispute_entries" ("dispute_id", "created_at", "id");

CREATE TABLE "workers_dispute_evidence" (
  "id" serial PRIMARY KEY NOT NULL,
  "public_id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "dispute_id" integer NOT NULL,
  "uploader_account_id" integer NOT NULL,
  "object_key" text NOT NULL,
  "content_type" text NOT NULL,
  "size_bytes" integer NOT NULL,
  "sha256" text,
  "scan_status" text DEFAULT 'quarantined' NOT NULL,
  "uploaded_at" timestamp with time zone DEFAULT now() NOT NULL,
  "expires_at" timestamp with time zone,
  "deleted_at" timestamp with time zone,
  CONSTRAINT "workers_dispute_evidence_public_id_unique" UNIQUE("public_id"),
  CONSTRAINT "workers_dispute_evidence_object_key_unique" UNIQUE("object_key"),
  CONSTRAINT "workers_dispute_evidence_dispute_id_fkey"
    FOREIGN KEY ("dispute_id") REFERENCES "workers_disputes"("id") ON DELETE RESTRICT,
  CONSTRAINT "workers_dispute_evidence_uploader_account_id_fkey"
    FOREIGN KEY ("uploader_account_id") REFERENCES "sekayi_accounts"("id") ON DELETE RESTRICT,
  CONSTRAINT "workers_dispute_evidence_size_check" CHECK ("size_bytes" > 0),
  CONSTRAINT "workers_dispute_evidence_scan_status_check"
    CHECK ("scan_status" IN ('quarantined', 'clean', 'rejected', 'deleted')),
  CONSTRAINT "workers_dispute_evidence_content_type_check"
    CHECK ("content_type" IN ('image/jpeg', 'image/png', 'application/pdf'))
);

CREATE INDEX "workers_dispute_evidence_dispute_idx"
  ON "workers_dispute_evidence" ("dispute_id", "uploaded_at");
