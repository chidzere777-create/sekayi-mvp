---
name: Safe unique indexes for checkout retries
description: Avoid destructive Drizzle suggestions when adding idempotency to existing order records.
---

For a new nullable checkout-attempt key on existing orders, use a partial unique index scoped to the buyer and filtered with `checkout_attempt_id IS NOT NULL`. Preview Drizzle's generated SQL before applying schema changes. Do not accept any truncate, reset, or force option.

**Why:** Drizzle's full-table unique-constraint preview suggested truncating existing orders even though the new key would be nullable. The partial index preview produced only an additive column and index.

**How to apply:** Use this pattern when adding nullable idempotency keys to populated tables; leave all legacy rows null and validate that schema previews contain no destructive statements.
