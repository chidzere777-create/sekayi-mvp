---
name: Sekayi source lineage
description: Owner decision on which Sekayi history preserves the full product implementation.
---

Use the full Sekayi application release lineage as the canonical product source. The owner approved reconciling Marketplace credential changes onto this line before migration integration or Jobs database work.

**Why:** The owner selected the full-app release line because it contains the integrated Market, Workers, and Jobs implementation; the alternate backend line has Marketplace-specific changes but omits Workers and Jobs.

**How to apply:** Preserve the full application's ancestry, Workers/Jobs modules, and D1E migration infrastructure. Do not merge the alternate backend branch wholesale: it also removes those modules and migration files. Selectively reconcile only the approved Marketplace credential scope.
