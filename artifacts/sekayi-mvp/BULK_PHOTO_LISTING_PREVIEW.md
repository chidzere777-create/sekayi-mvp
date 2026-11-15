# Bulk Photo Listing — Preview only

Bulk Photo Listing is a management workflow available only in the Sekayi development/Preview build. The production frontend does not show its entry point, and the API mounts its publish route only when `NODE_ENV=development`.

## Important access limitation

Sekayi currently uses seller IDs without server-side seller authentication. This workflow lets its operator choose an existing seller, but the API cannot prove that the operator owns or is authorized to manage that seller. Keep this feature restricted to trusted Preview/development access. Do not expose it to public production users or treat it as a seller-authenticated workflow.

## Draft storage

Unpublished cards and their photos are saved in IndexedDB in the current browser on the current device. They do not automatically transfer to another browser or device. Clearing browser site data may remove them. Photos are loaded into memory only for the visible page and for the individual product being published, so a large queue does not load every full-size photo into application memory.

Each accepted image begins a separate draft. Batches are committed to IndexedDB in groups of at most 50. A later storage failure does not remove previously committed groups. A draft is marked **Ready to Publish** only after its required product information is complete. Publishing is one product at a time; failures remain retryable and reuse the original UUID key.

## Database migration gate

Publishing requires a nullable unique key on `products`. The source migration is:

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

The migration file is a proposal only. It must not be applied until the operator verifies that the target is the isolated development database and approves that exact target. Never run it against production.
