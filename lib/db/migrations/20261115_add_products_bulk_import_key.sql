BEGIN;

ALTER TABLE products
  ADD COLUMN IF NOT EXISTS bulk_import_key uuid;

CREATE UNIQUE INDEX IF NOT EXISTS products_bulk_import_key_unique
  ON products (bulk_import_key)
  WHERE bulk_import_key IS NOT NULL;

COMMIT;
