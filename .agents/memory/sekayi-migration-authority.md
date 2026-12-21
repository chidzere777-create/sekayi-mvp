---
name: Sekayi migration authority
description: Approved database migration architecture and its approval boundaries.
---

Use ordered SQL migrations and a migration ledger as the authoritative schema-change mechanism. Keep Drizzle as the typed schema and reference-data model. Inspect and reconcile existing databases against a baseline before adoption; never blindly replay the existing Workers dispute migration. Provision fresh databases from a complete baseline. Do not mix schema push, force push, raw SQL, and the migration runner.

**Why:** The project owner resolved this architecture decision while keeping implementation and baseline adoption unapproved. Production schema verification remains blocked until explicit authorization.

**How to apply:** Follow the migration ledger and approved adoption process for future database work. Do not connect to production, run migrations, or push a schema without separate approval.
