CREATE TABLE "buyers" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"whatsapp" text NOT NULL,
	"location" text NOT NULL,
	"owner_credential_hash" text,
	"recovery_code_hash" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE "cart_items" (
	"id" serial PRIMARY KEY NOT NULL,
	"cart_id" integer NOT NULL,
	"product_id" integer NOT NULL,
	"quantity" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cart_items_cart_product_unique" UNIQUE("cart_id","product_id")
);

CREATE TABLE "carts" (
	"id" serial PRIMARY KEY NOT NULL,
	"buyer_id" integer NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE "order_items" (
	"id" serial PRIMARY KEY NOT NULL,
	"order_id" integer NOT NULL,
	"product_id" integer NOT NULL,
	"seller_id" integer NOT NULL,
	"quantity" integer NOT NULL,
	"unit_price" numeric(10, 2) NOT NULL
);

CREATE TABLE "orders" (
	"id" serial PRIMARY KEY NOT NULL,
	"buyer_id" integer NOT NULL,
	"checkout_attempt_id" text,
	"status" text DEFAULT 'pending' NOT NULL,
	"total" numeric(10, 2) NOT NULL,
	"delivery_location" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE "products" (
	"id" serial PRIMARY KEY NOT NULL,
	"seller_id" integer NOT NULL,
	"name" text NOT NULL,
	"details" text NOT NULL,
	"price" numeric(10, 2) NOT NULL,
	"category" text NOT NULL,
	"description" text NOT NULL,
	"location" text NOT NULL,
	"image" text NOT NULL,
	"images" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"bulk_import_key" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE "sellers" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"whatsapp" text NOT NULL,
	"location" text NOT NULL,
	"product" text NOT NULL,
	"owner_credential_hash" text,
	"recovery_code_hash" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE "riders" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"whatsapp" text NOT NULL,
	"location" text NOT NULL,
	"vehicle" text NOT NULL,
	"management_token_hash" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "riders_whatsapp_unique" UNIQUE("whatsapp")
);

CREATE TABLE "sekayi_account_recovery_codes" (
	"id" serial PRIMARY KEY NOT NULL,
	"account_id" integer NOT NULL,
	"code_hash" text NOT NULL,
	"consumed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sekayi_account_recovery_codes_code_hash_unique" UNIQUE("code_hash")
);

CREATE TABLE "sekayi_account_roles" (
	"id" serial PRIMARY KEY NOT NULL,
	"account_id" integer NOT NULL,
	"role" text NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sekayi_account_roles_account_role_unique" UNIQUE("account_id","role"),
	CONSTRAINT "sekayi_account_roles_role_check" CHECK ("sekayi_account_roles"."role" IN ('customer', 'provider')),
	CONSTRAINT "sekayi_account_roles_status_check" CHECK ("sekayi_account_roles"."status" IN ('active', 'revoked'))
);

CREATE TABLE "sekayi_account_sessions" (
	"id" serial PRIMARY KEY NOT NULL,
	"account_id" integer NOT NULL,
	"token_hash" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"revoked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_used_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sekayi_account_sessions_token_hash_unique" UNIQUE("token_hash")
);

CREATE TABLE "sekayi_accounts" (
	"id" serial PRIMARY KEY NOT NULL,
	"public_id" uuid DEFAULT gen_random_uuid() NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sekayi_accounts_public_id_unique" UNIQUE("public_id"),
	CONSTRAINT "sekayi_accounts_status_check" CHECK ("sekayi_accounts"."status" IN ('active', 'suspended', 'closed'))
);

CREATE TABLE "sekayi_identity_links" (
	"id" serial PRIMARY KEY NOT NULL,
	"account_id" integer NOT NULL,
	"source_system" text NOT NULL,
	"source_record_id" text NOT NULL,
	"claim_status" text DEFAULT 'pending' NOT NULL,
	"proof_method" text,
	"verified_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sekayi_identity_links_source_record_unique" UNIQUE("source_system","source_record_id"),
	CONSTRAINT "sekayi_identity_links_status_check" CHECK ("sekayi_identity_links"."claim_status" IN ('pending', 'verified', 'rejected', 'revoked'))
);

CREATE TABLE "workers_audit_events" (
	"id" serial PRIMARY KEY NOT NULL,
	"account_actor_id" integer,
	"admin_subject" text,
	"action" text NOT NULL,
	"subject_type" text NOT NULL,
	"subject_id" text NOT NULL,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE "workers_bookings" (
	"id" serial PRIMARY KEY NOT NULL,
	"public_id" uuid DEFAULT gen_random_uuid() NOT NULL,
	"request_id" integer NOT NULL,
	"quote_id" integer NOT NULL,
	"provider_id" integer NOT NULL,
	"customer_account_id" integer NOT NULL,
	"status" text DEFAULT 'confirmed' NOT NULL,
	"scheduled_start_at" timestamp with time zone,
	"service_timezone" text DEFAULT 'Africa/Harare' NOT NULL,
	"completed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workers_bookings_public_id_unique" UNIQUE("public_id"),
	CONSTRAINT "workers_bookings_request_unique" UNIQUE("request_id"),
	CONSTRAINT "workers_bookings_quote_unique" UNIQUE("quote_id"),
	CONSTRAINT "workers_bookings_status_check" CHECK ("workers_bookings"."status" IN ('confirmed', 'in_progress', 'completed', 'cancelled', 'disputed'))
);

CREATE TABLE "workers_categories" (
	"id" serial PRIMARY KEY NOT NULL,
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"display_order" smallint NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workers_categories_slug_unique" UNIQUE("slug"),
	CONSTRAINT "workers_categories_order_unique" UNIQUE("display_order")
);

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
	CONSTRAINT "workers_dispute_entries_actor_role_check" CHECK ("workers_dispute_entries"."actor_role" IN ('customer', 'provider', 'admin', 'system')),
	CONSTRAINT "workers_dispute_entries_visibility_check" CHECK ("workers_dispute_entries"."visibility" IN ('participants', 'admin_only')),
	CONSTRAINT "workers_dispute_entries_type_check" CHECK ("workers_dispute_entries"."entry_type" IN ('opened', 'message', 'provider_response', 'information_requested', 'assigned', 'decision', 'reopened')),
	CONSTRAINT "workers_dispute_entries_body_length_check" CHECK ("workers_dispute_entries"."body" IS NULL OR length("workers_dispute_entries"."body") <= 5000)
);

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
	CONSTRAINT "workers_dispute_evidence_size_check" CHECK ("workers_dispute_evidence"."size_bytes" > 0),
	CONSTRAINT "workers_dispute_evidence_scan_status_check" CHECK ("workers_dispute_evidence"."scan_status" IN ('quarantined', 'clean', 'rejected', 'deleted')),
	CONSTRAINT "workers_dispute_evidence_content_type_check" CHECK ("workers_dispute_evidence"."content_type" IN ('image/jpeg', 'image/png', 'application/pdf'))
);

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
	CONSTRAINT "workers_disputes_reason_check" CHECK ("workers_disputes"."reason_code" IN ('incomplete_work', 'poor_workmanship', 'property_damage', 'missed_appointment', 'price_scope_dispute', 'communication_issue', 'other')),
	CONSTRAINT "workers_disputes_previous_booking_status_check" CHECK ("workers_disputes"."previous_booking_status" IN ('confirmed', 'in_progress', 'completed')),
	CONSTRAINT "workers_disputes_status_check" CHECK ("workers_disputes"."status" IN ('awaiting_provider', 'awaiting_customer', 'under_review', 'resolved', 'dismissed')),
	CONSTRAINT "workers_disputes_resolution_check" CHECK ("workers_disputes"."resolution_code" IS NULL OR "workers_disputes"."resolution_code" IN ('customer_supported', 'provider_supported', 'mutual_agreement', 'inconclusive', 'out_of_scope')),
	CONSTRAINT "workers_disputes_version_check" CHECK ("workers_disputes"."version" > 0)
);

CREATE TABLE "workers_locations" (
	"id" serial PRIMARY KEY NOT NULL,
	"parent_id" integer,
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"location_type" text NOT NULL,
	"country_code" text DEFAULT 'ZW' NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workers_locations_slug_unique" UNIQUE("slug"),
	CONSTRAINT "workers_locations_type_check" CHECK ("workers_locations"."location_type" IN ('country', 'province', 'district', 'city', 'suburb')),
	CONSTRAINT "workers_locations_country_code_check" CHECK (length("workers_locations"."country_code") = 2)
);

CREATE TABLE "workers_notifications" (
	"id" serial PRIMARY KEY NOT NULL,
	"account_id" integer NOT NULL,
	"event_type" text NOT NULL,
	"title" text NOT NULL,
	"message" text NOT NULL,
	"read_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE "workers_provider_service_areas" (
	"id" serial PRIMARY KEY NOT NULL,
	"provider_id" integer NOT NULL,
	"location_id" integer NOT NULL,
	"coverage_type" text DEFAULT 'serves' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workers_provider_service_areas_unique" UNIQUE("provider_id","location_id"),
	CONSTRAINT "workers_provider_service_areas_type_check" CHECK ("workers_provider_service_areas"."coverage_type" IN ('primary', 'serves'))
);

CREATE TABLE "workers_provider_skills" (
	"id" serial PRIMARY KEY NOT NULL,
	"provider_id" integer NOT NULL,
	"category_id" integer NOT NULL,
	"subcategory_id" integer,
	"skill_name" text NOT NULL,
	"experience_years" smallint,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workers_provider_skills_unique" UNIQUE("provider_id","category_id","skill_name"),
	CONSTRAINT "workers_provider_skills_experience_check" CHECK ("workers_provider_skills"."experience_years" IS NULL OR "workers_provider_skills"."experience_years" BETWEEN 0 AND 80)
);

CREATE TABLE "workers_providers" (
	"id" serial PRIMARY KEY NOT NULL,
	"public_id" uuid DEFAULT gen_random_uuid() NOT NULL,
	"owner_account_id" integer NOT NULL,
	"provider_type" text DEFAULT 'individual' NOT NULL,
	"public_name" text NOT NULL,
	"business_name" text,
	"introduction" text DEFAULT '' NOT NULL,
	"business_information" text DEFAULT '' NOT NULL,
	"availability" text DEFAULT '' NOT NULL,
	"delivery_modes" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"qualifications" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"general_location_id" integer,
	"private_phone" text,
	"private_email" text,
	"public_phone" text,
	"public_whatsapp" text,
	"public_contact_opt_in" boolean DEFAULT false NOT NULL,
	"public_contact_consented_at" timestamp with time zone,
	"public_contact_pending_review" boolean DEFAULT false NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"submitted_at" timestamp with time zone,
	"reviewed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workers_providers_public_id_unique" UNIQUE("public_id"),
	CONSTRAINT "workers_providers_owner_unique" UNIQUE("owner_account_id"),
	CONSTRAINT "workers_providers_type_check" CHECK ("workers_providers"."provider_type" IN ('individual', 'business')),
	CONSTRAINT "workers_providers_status_check" CHECK ("workers_providers"."status" IN ('draft', 'pending_review', 'published', 'changes_requested', 'rejected', 'paused', 'suspended'))
);

CREATE TABLE "workers_quote_items" (
	"id" serial PRIMARY KEY NOT NULL,
	"quote_id" integer NOT NULL,
	"description" text NOT NULL,
	"quantity" numeric(10, 2) DEFAULT '1' NOT NULL,
	"unit_amount" numeric(12, 2) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workers_quote_items_quantity_check" CHECK ("workers_quote_items"."quantity" > 0),
	CONSTRAINT "workers_quote_items_amount_check" CHECK ("workers_quote_items"."unit_amount" >= 0)
);

CREATE TABLE "workers_quotes" (
	"id" serial PRIMARY KEY NOT NULL,
	"public_id" uuid DEFAULT gen_random_uuid() NOT NULL,
	"recipient_id" integer NOT NULL,
	"version" smallint DEFAULT 1 NOT NULL,
	"summary" text NOT NULL,
	"amount" numeric(12, 2) NOT NULL,
	"currency_code" text NOT NULL,
	"valid_until" timestamp with time zone,
	"status" text DEFAULT 'sent' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workers_quotes_public_id_unique" UNIQUE("public_id"),
	CONSTRAINT "workers_quotes_recipient_version_unique" UNIQUE("recipient_id","version"),
	CONSTRAINT "workers_quotes_amount_check" CHECK ("workers_quotes"."amount" >= 0),
	CONSTRAINT "workers_quotes_currency_check" CHECK ("workers_quotes"."currency_code" ~ '^[A-Z]{3}$'),
	CONSTRAINT "workers_quotes_status_check" CHECK ("workers_quotes"."status" IN ('sent', 'accepted', 'declined', 'expired', 'superseded', 'withdrawn'))
);

CREATE TABLE "workers_rate_limit_buckets" (
	"id" serial PRIMARY KEY NOT NULL,
	"scope" text NOT NULL,
	"key_hash" text NOT NULL,
	"request_timestamps" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workers_rate_limit_buckets_scope_hash_unique" UNIQUE("scope","key_hash")
);

CREATE TABLE "workers_request_recipients" (
	"id" serial PRIMARY KEY NOT NULL,
	"request_id" integer NOT NULL,
	"provider_id" integer NOT NULL,
	"recipient_slot" smallint NOT NULL,
	"status" text DEFAULT 'invited' NOT NULL,
	"responded_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workers_request_recipients_slot_unique" UNIQUE("request_id","recipient_slot"),
	CONSTRAINT "workers_request_recipients_provider_unique" UNIQUE("request_id","provider_id"),
	CONSTRAINT "workers_request_recipients_slot_check" CHECK ("workers_request_recipients"."recipient_slot" BETWEEN 1 AND 5),
	CONSTRAINT "workers_request_recipients_status_check" CHECK ("workers_request_recipients"."status" IN ('invited', 'viewed', 'declined', 'quoted', 'withdrawn'))
);

CREATE TABLE "workers_reviews" (
	"id" serial PRIMARY KEY NOT NULL,
	"booking_id" integer NOT NULL,
	"customer_account_id" integer NOT NULL,
	"provider_id" integer NOT NULL,
	"rating" smallint NOT NULL,
	"comment" text,
	"status" text DEFAULT 'pending_moderation' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workers_reviews_booking_unique" UNIQUE("booking_id"),
	CONSTRAINT "workers_reviews_rating_check" CHECK ("workers_reviews"."rating" BETWEEN 1 AND 5),
	CONSTRAINT "workers_reviews_status_check" CHECK ("workers_reviews"."status" IN ('pending_moderation', 'published', 'rejected', 'removed'))
);

CREATE TABLE "workers_service_requests" (
	"id" serial PRIMARY KEY NOT NULL,
	"public_id" uuid DEFAULT gen_random_uuid() NOT NULL,
	"customer_account_id" integer NOT NULL,
	"category_id" integer NOT NULL,
	"location_id" integer NOT NULL,
	"title" text NOT NULL,
	"description" text NOT NULL,
	"exact_address" text,
	"idempotency_key" uuid,
	"preferred_start_at" timestamp with time zone,
	"status" text DEFAULT 'open' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workers_service_requests_public_id_unique" UNIQUE("public_id"),
	CONSTRAINT "workers_service_requests_status_check" CHECK ("workers_service_requests"."status" IN ('open', 'quoted', 'booked', 'cancelled', 'closed'))
);

CREATE TABLE "workers_subcategories" (
	"id" serial PRIMARY KEY NOT NULL,
	"category_id" integer NOT NULL,
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"display_order" smallint DEFAULT 1 NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workers_subcategories_category_slug_unique" UNIQUE("category_id","slug")
);

CREATE TABLE "workers_verification_cases" (
	"id" serial PRIMARY KEY NOT NULL,
	"provider_id" integer NOT NULL,
	"check_type" text NOT NULL,
	"status" text DEFAULT 'submitted' NOT NULL,
	"submitted_at" timestamp with time zone DEFAULT now() NOT NULL,
	"reviewed_at" timestamp with time zone,
	"reviewer_subject" text,
	"decision_note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workers_verification_cases_type_check" CHECK ("workers_verification_cases"."check_type" IN ('identity', 'professional', 'business')),
	CONSTRAINT "workers_verification_cases_status_check" CHECK ("workers_verification_cases"."status" IN ('submitted', 'in_review', 'needs_evidence', 'verified', 'rejected', 'expired'))
);

CREATE TABLE "workers_verification_evidence" (
	"id" serial PRIMARY KEY NOT NULL,
	"case_id" integer NOT NULL,
	"storage_reference" text NOT NULL,
	"evidence_type" text NOT NULL,
	"uploaded_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone
);

ALTER TABLE "cart_items" ADD CONSTRAINT "cart_items_cart_id_carts_id_fk" FOREIGN KEY ("cart_id") REFERENCES "public"."carts"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "cart_items" ADD CONSTRAINT "cart_items_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "carts" ADD CONSTRAINT "carts_buyer_id_buyers_id_fk" FOREIGN KEY ("buyer_id") REFERENCES "public"."buyers"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_seller_id_sellers_id_fk" FOREIGN KEY ("seller_id") REFERENCES "public"."sellers"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "orders" ADD CONSTRAINT "orders_buyer_id_buyers_id_fk" FOREIGN KEY ("buyer_id") REFERENCES "public"."buyers"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "products" ADD CONSTRAINT "products_seller_id_sellers_id_fk" FOREIGN KEY ("seller_id") REFERENCES "public"."sellers"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "sekayi_account_recovery_codes" ADD CONSTRAINT "sekayi_account_recovery_codes_account_id_sekayi_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."sekayi_accounts"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "sekayi_account_roles" ADD CONSTRAINT "sekayi_account_roles_account_id_sekayi_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."sekayi_accounts"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "sekayi_account_sessions" ADD CONSTRAINT "sekayi_account_sessions_account_id_sekayi_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."sekayi_accounts"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "sekayi_identity_links" ADD CONSTRAINT "sekayi_identity_links_account_id_sekayi_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."sekayi_accounts"("id") ON DELETE restrict ON UPDATE no action;
ALTER TABLE "workers_audit_events" ADD CONSTRAINT "workers_audit_events_account_actor_id_sekayi_accounts_id_fk" FOREIGN KEY ("account_actor_id") REFERENCES "public"."sekayi_accounts"("id") ON DELETE set null ON UPDATE no action;
ALTER TABLE "workers_bookings" ADD CONSTRAINT "workers_bookings_request_id_workers_service_requests_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."workers_service_requests"("id") ON DELETE restrict ON UPDATE no action;
ALTER TABLE "workers_bookings" ADD CONSTRAINT "workers_bookings_quote_id_workers_quotes_id_fk" FOREIGN KEY ("quote_id") REFERENCES "public"."workers_quotes"("id") ON DELETE restrict ON UPDATE no action;
ALTER TABLE "workers_bookings" ADD CONSTRAINT "workers_bookings_provider_id_workers_providers_id_fk" FOREIGN KEY ("provider_id") REFERENCES "public"."workers_providers"("id") ON DELETE restrict ON UPDATE no action;
ALTER TABLE "workers_bookings" ADD CONSTRAINT "workers_bookings_customer_account_id_sekayi_accounts_id_fk" FOREIGN KEY ("customer_account_id") REFERENCES "public"."sekayi_accounts"("id") ON DELETE restrict ON UPDATE no action;
ALTER TABLE "workers_dispute_entries" ADD CONSTRAINT "workers_dispute_entries_dispute_id_workers_disputes_id_fk" FOREIGN KEY ("dispute_id") REFERENCES "public"."workers_disputes"("id") ON DELETE restrict ON UPDATE no action;
ALTER TABLE "workers_dispute_entries" ADD CONSTRAINT "workers_dispute_entries_actor_account_id_sekayi_accounts_id_fk" FOREIGN KEY ("actor_account_id") REFERENCES "public"."sekayi_accounts"("id") ON DELETE set null ON UPDATE no action;
ALTER TABLE "workers_dispute_evidence" ADD CONSTRAINT "workers_dispute_evidence_dispute_id_workers_disputes_id_fk" FOREIGN KEY ("dispute_id") REFERENCES "public"."workers_disputes"("id") ON DELETE restrict ON UPDATE no action;
ALTER TABLE "workers_dispute_evidence" ADD CONSTRAINT "workers_dispute_evidence_uploader_account_id_sekayi_accounts_id_fk" FOREIGN KEY ("uploader_account_id") REFERENCES "public"."sekayi_accounts"("id") ON DELETE restrict ON UPDATE no action;
ALTER TABLE "workers_disputes" ADD CONSTRAINT "workers_disputes_booking_id_workers_bookings_id_fk" FOREIGN KEY ("booking_id") REFERENCES "public"."workers_bookings"("id") ON DELETE restrict ON UPDATE no action;
ALTER TABLE "workers_disputes" ADD CONSTRAINT "workers_disputes_opened_by_account_id_sekayi_accounts_id_fk" FOREIGN KEY ("opened_by_account_id") REFERENCES "public"."sekayi_accounts"("id") ON DELETE restrict ON UPDATE no action;
ALTER TABLE "workers_locations" ADD CONSTRAINT "workers_locations_parent_id_workers_locations_id_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."workers_locations"("id") ON DELETE restrict ON UPDATE no action;
ALTER TABLE "workers_notifications" ADD CONSTRAINT "workers_notifications_account_id_sekayi_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."sekayi_accounts"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "workers_provider_service_areas" ADD CONSTRAINT "workers_provider_service_areas_provider_id_workers_providers_id_fk" FOREIGN KEY ("provider_id") REFERENCES "public"."workers_providers"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "workers_provider_service_areas" ADD CONSTRAINT "workers_provider_service_areas_location_id_workers_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."workers_locations"("id") ON DELETE restrict ON UPDATE no action;
ALTER TABLE "workers_provider_skills" ADD CONSTRAINT "workers_provider_skills_provider_id_workers_providers_id_fk" FOREIGN KEY ("provider_id") REFERENCES "public"."workers_providers"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "workers_provider_skills" ADD CONSTRAINT "workers_provider_skills_category_id_workers_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."workers_categories"("id") ON DELETE restrict ON UPDATE no action;
ALTER TABLE "workers_provider_skills" ADD CONSTRAINT "workers_provider_skills_subcategory_id_workers_subcategories_id_fk" FOREIGN KEY ("subcategory_id") REFERENCES "public"."workers_subcategories"("id") ON DELETE restrict ON UPDATE no action;
ALTER TABLE "workers_providers" ADD CONSTRAINT "workers_providers_owner_account_id_sekayi_accounts_id_fk" FOREIGN KEY ("owner_account_id") REFERENCES "public"."sekayi_accounts"("id") ON DELETE restrict ON UPDATE no action;
ALTER TABLE "workers_providers" ADD CONSTRAINT "workers_providers_general_location_id_workers_locations_id_fk" FOREIGN KEY ("general_location_id") REFERENCES "public"."workers_locations"("id") ON DELETE restrict ON UPDATE no action;
ALTER TABLE "workers_quote_items" ADD CONSTRAINT "workers_quote_items_quote_id_workers_quotes_id_fk" FOREIGN KEY ("quote_id") REFERENCES "public"."workers_quotes"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "workers_quotes" ADD CONSTRAINT "workers_quotes_recipient_id_workers_request_recipients_id_fk" FOREIGN KEY ("recipient_id") REFERENCES "public"."workers_request_recipients"("id") ON DELETE restrict ON UPDATE no action;
ALTER TABLE "workers_request_recipients" ADD CONSTRAINT "workers_request_recipients_request_id_workers_service_requests_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."workers_service_requests"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "workers_request_recipients" ADD CONSTRAINT "workers_request_recipients_provider_id_workers_providers_id_fk" FOREIGN KEY ("provider_id") REFERENCES "public"."workers_providers"("id") ON DELETE restrict ON UPDATE no action;
ALTER TABLE "workers_reviews" ADD CONSTRAINT "workers_reviews_booking_id_workers_bookings_id_fk" FOREIGN KEY ("booking_id") REFERENCES "public"."workers_bookings"("id") ON DELETE restrict ON UPDATE no action;
ALTER TABLE "workers_reviews" ADD CONSTRAINT "workers_reviews_customer_account_id_sekayi_accounts_id_fk" FOREIGN KEY ("customer_account_id") REFERENCES "public"."sekayi_accounts"("id") ON DELETE restrict ON UPDATE no action;
ALTER TABLE "workers_reviews" ADD CONSTRAINT "workers_reviews_provider_id_workers_providers_id_fk" FOREIGN KEY ("provider_id") REFERENCES "public"."workers_providers"("id") ON DELETE restrict ON UPDATE no action;
ALTER TABLE "workers_service_requests" ADD CONSTRAINT "workers_service_requests_customer_account_id_sekayi_accounts_id_fk" FOREIGN KEY ("customer_account_id") REFERENCES "public"."sekayi_accounts"("id") ON DELETE restrict ON UPDATE no action;
ALTER TABLE "workers_service_requests" ADD CONSTRAINT "workers_service_requests_category_id_workers_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."workers_categories"("id") ON DELETE restrict ON UPDATE no action;
ALTER TABLE "workers_service_requests" ADD CONSTRAINT "workers_service_requests_location_id_workers_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."workers_locations"("id") ON DELETE restrict ON UPDATE no action;
ALTER TABLE "workers_subcategories" ADD CONSTRAINT "workers_subcategories_category_id_workers_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."workers_categories"("id") ON DELETE restrict ON UPDATE no action;
ALTER TABLE "workers_verification_cases" ADD CONSTRAINT "workers_verification_cases_provider_id_workers_providers_id_fk" FOREIGN KEY ("provider_id") REFERENCES "public"."workers_providers"("id") ON DELETE restrict ON UPDATE no action;
ALTER TABLE "workers_verification_evidence" ADD CONSTRAINT "workers_verification_evidence_case_id_workers_verification_cases_id_fk" FOREIGN KEY ("case_id") REFERENCES "public"."workers_verification_cases"("id") ON DELETE cascade ON UPDATE no action;
CREATE UNIQUE INDEX "buyers_owner_credential_hash_unique" ON "buyers" USING btree ("owner_credential_hash") WHERE "buyers"."owner_credential_hash" IS NOT NULL;
CREATE UNIQUE INDEX "buyers_recovery_code_hash_unique" ON "buyers" USING btree ("recovery_code_hash") WHERE "buyers"."recovery_code_hash" IS NOT NULL;
CREATE UNIQUE INDEX "orders_buyer_checkout_attempt_unique" ON "orders" USING btree ("buyer_id","checkout_attempt_id") WHERE "orders"."checkout_attempt_id" IS NOT NULL;
CREATE UNIQUE INDEX "products_bulk_import_key_unique" ON "products" USING btree ("bulk_import_key") WHERE "products"."bulk_import_key" IS NOT NULL;
CREATE UNIQUE INDEX "sellers_owner_credential_hash_unique" ON "sellers" USING btree ("owner_credential_hash") WHERE "sellers"."owner_credential_hash" IS NOT NULL;
CREATE UNIQUE INDEX "sellers_recovery_code_hash_unique" ON "sellers" USING btree ("recovery_code_hash") WHERE "sellers"."recovery_code_hash" IS NOT NULL;
CREATE UNIQUE INDEX "sekayi_account_recovery_active_unique" ON "sekayi_account_recovery_codes" USING btree ("account_id") WHERE "sekayi_account_recovery_codes"."consumed_at" IS NULL;
CREATE INDEX "sekayi_account_sessions_account_idx" ON "sekayi_account_sessions" USING btree ("account_id");
CREATE INDEX "sekayi_identity_links_account_idx" ON "sekayi_identity_links" USING btree ("account_id");
CREATE INDEX "workers_audit_subject_idx" ON "workers_audit_events" USING btree ("subject_type","subject_id","created_at");
CREATE INDEX "workers_audit_actor_idx" ON "workers_audit_events" USING btree ("account_actor_id","created_at");
CREATE INDEX "workers_bookings_customer_status_idx" ON "workers_bookings" USING btree ("customer_account_id","status","scheduled_start_at");
CREATE INDEX "workers_bookings_provider_status_idx" ON "workers_bookings" USING btree ("provider_id","status","scheduled_start_at");
CREATE INDEX "workers_dispute_entries_dispute_created_idx" ON "workers_dispute_entries" USING btree ("dispute_id","created_at","id");
CREATE INDEX "workers_dispute_evidence_dispute_idx" ON "workers_dispute_evidence" USING btree ("dispute_id","uploaded_at");
CREATE UNIQUE INDEX "workers_disputes_opener_idempotency_unique" ON "workers_disputes" USING btree ("opened_by_account_id","idempotency_key") WHERE "workers_disputes"."idempotency_key" IS NOT NULL;
CREATE INDEX "workers_disputes_status_updated_idx" ON "workers_disputes" USING btree ("status","updated_at","id");
CREATE INDEX "workers_disputes_admin_assignee_idx" ON "workers_disputes" USING btree ("assigned_admin_subject","status");
CREATE INDEX "workers_locations_parent_type_idx" ON "workers_locations" USING btree ("parent_id","location_type");
CREATE INDEX "workers_notifications_account_created_idx" ON "workers_notifications" USING btree ("account_id","created_at");
CREATE INDEX "workers_provider_service_areas_location_provider_idx" ON "workers_provider_service_areas" USING btree ("location_id","provider_id");
CREATE INDEX "workers_provider_skills_category_provider_idx" ON "workers_provider_skills" USING btree ("category_id","provider_id");
CREATE INDEX "workers_providers_status_name_idx" ON "workers_providers" USING btree ("status","public_name");
CREATE INDEX "workers_providers_location_status_idx" ON "workers_providers" USING btree ("general_location_id","status");
CREATE INDEX "workers_quote_items_quote_idx" ON "workers_quote_items" USING btree ("quote_id");
CREATE INDEX "workers_quotes_recipient_status_idx" ON "workers_quotes" USING btree ("recipient_id","status");
CREATE INDEX "workers_rate_limit_buckets_expiry_idx" ON "workers_rate_limit_buckets" USING btree ("expires_at");
CREATE INDEX "workers_request_recipients_provider_status_idx" ON "workers_request_recipients" USING btree ("provider_id","status");
CREATE INDEX "workers_reviews_provider_status_idx" ON "workers_reviews" USING btree ("provider_id","status","created_at");
CREATE UNIQUE INDEX "workers_service_requests_customer_idempotency_unique" ON "workers_service_requests" USING btree ("customer_account_id","idempotency_key") WHERE "workers_service_requests"."idempotency_key" IS NOT NULL;
CREATE INDEX "workers_service_requests_customer_status_idx" ON "workers_service_requests" USING btree ("customer_account_id","status","created_at");
CREATE INDEX "workers_service_requests_category_location_idx" ON "workers_service_requests" USING btree ("category_id","location_id","status");
CREATE INDEX "workers_subcategories_category_order_idx" ON "workers_subcategories" USING btree ("category_id","display_order");
CREATE INDEX "workers_verification_cases_provider_status_idx" ON "workers_verification_cases" USING btree ("provider_id","status");
CREATE INDEX "workers_verification_cases_review_queue_idx" ON "workers_verification_cases" USING btree ("status","submitted_at");
CREATE INDEX "workers_verification_evidence_case_idx" ON "workers_verification_evidence" USING btree ("case_id");
