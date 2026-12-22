BEGIN;

ALTER TABLE buyers
  ADD COLUMN IF NOT EXISTS owner_credential_hash text,
  ADD COLUMN IF NOT EXISTS recovery_code_hash text;

ALTER TABLE sellers
  ADD COLUMN IF NOT EXISTS owner_credential_hash text,
  ADD COLUMN IF NOT EXISTS recovery_code_hash text;

CREATE UNIQUE INDEX IF NOT EXISTS buyers_owner_credential_hash_unique
  ON buyers (owner_credential_hash)
  WHERE owner_credential_hash IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS buyers_recovery_code_hash_unique
  ON buyers (recovery_code_hash)
  WHERE recovery_code_hash IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS sellers_owner_credential_hash_unique
  ON sellers (owner_credential_hash)
  WHERE owner_credential_hash IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS sellers_recovery_code_hash_unique
  ON sellers (recovery_code_hash)
  WHERE recovery_code_hash IS NOT NULL;

COMMIT;
