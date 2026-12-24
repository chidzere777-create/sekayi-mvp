# Bulk Photo Listing — Administrator workflow

Bulk Photo Listing is available from the dedicated administrator page. Its seller-list and publish API routes require a valid Clerk session and a verified email included in the server-side `SEKAYI_ADMIN_EMAILS` allowlist. The API denies access when the allowlist is empty or verification fails. Frontend visibility is only a convenience; server authorization is enforced for every bulk route.

## Administrator setup

The administrator account signs in through Clerk. Development and production use separate Clerk identity environments, so the authorized email must be verified in each environment where the feature will be used. Set the comma-separated administrator allowlist only in server-side configuration; never put it in frontend code. Seller assignment is administrator-managed and does not establish seller authentication or change the existing seller dashboard's ownership model.

The production API continues to use the existing shared `@workspace/db` client and its `DATABASE_URL`; there is no separate bulk-listing database connection. A publish request inserts into the existing products table under the selected seller. This code change does not run a migration or write production data.

## Draft storage

Unpublished cards and their photos are saved in IndexedDB in the current browser on the current device. They do not automatically transfer to another browser or device. Clearing browser site data may remove them. Photos are loaded into memory only for the visible page and for the individual product being published, so a large queue does not load every full-size photo into application memory.

Each accepted image begins a separate draft. Batches are committed to IndexedDB in groups of at most 50. A later storage failure does not remove previously committed groups. A draft is marked **Ready to Publish** only after its required product information is complete. Publishing is one product at a time; failures remain retryable and reuse the original UUID key.

## Existing database key

Idempotent publishing uses the nullable unique key on `products`. The additive migration source is:

```sql
BEGIN;

ALTER TABLE products
  ADD COLUMN IF NOT EXISTS bulk_import_key uuid;

CREATE UNIQUE INDEX IF NOT EXISTS products_bulk_import_key_unique
  ON products (bulk_import_key)
  WHERE bulk_import_key IS NOT NULL;

COMMIT;
```

This is additive: existing products receive `NULL` in the new column, and the partial unique index applies only to non-null keys. It does not update or delete product rows, and it does not touch sellers, buyers, riders, orders, carts, or other tables.

This change does not apply or rerun that migration. Existing records are not updated or deleted by the authentication implementation.

## Legacy Marketplace ownership claims

Legacy ownership claims are an administrator operation, not a customer-facing feature. The existing `POST /api/bulk-listings/ownership-claims` endpoint is protected by the same Clerk middleware used for administrator routes: the signed-in account must have a verified email on the server-side `SEKAYI_ADMIN_EMAILS` allowlist. The endpoint also requires a same-origin request. Do not expose it through a public page or give ordinary users a way to call it.

Before submitting a claim, the administrator must independently verify the person's identity using the established support process. The request's `identityVerified` value is an administrator attestation, not proof by itself; never set it to `true` until those checks are complete. Submit only the record type and record ID needed for the claim. The endpoint only issues a recovery code when the legacy record has no owner credential; a conflict means stop and investigate rather than overwrite ownership.

Use the authorized, signed-in Sekayi origin for the request. The recovery code is returned once with `Cache-Control: no-store`; do not copy it into logs, screenshots, email drafts, or case notes. Deliver it only to the identity-verified person through a separately verified channel and ask them to redeem it through the existing recovery flow. If the production schema has not been separately verified and approved for the ownership fields, do not run the claim operation.

## Image storage note

The existing publisher stores image data URLs in the product image fields in PostgreSQL rather than a separate object-storage service. The existing limit remains three images of at most 2 MB each. Large imports can therefore consume substantial database storage; moving images to object storage would be a separate change.
