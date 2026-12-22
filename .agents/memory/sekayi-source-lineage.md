---
name: Sekayi source lineage
description: Owner decision on which Sekayi history preserves the full product implementation.
---

Use the full Sekayi application release lineage as the canonical product source. Reconcile Marketplace-specific backend work on the separate backend lineage before integrating the migration foundation or continuing Jobs database work.

**Why:** The owner selected the full-app release line because it contains the integrated Market, Workers, and Jobs implementation; the alternate backend line has Marketplace-specific changes but omits Workers and Jobs.

**How to apply:** Preserve the full application's ancestry and product modules. Do not merge unrelated repository histories or assume a branch named `main` is authoritative; first reconcile the alternate Marketplace changes and confirm the target repository.
