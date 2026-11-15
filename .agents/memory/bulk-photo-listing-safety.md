---
name: Bulk Photo Listing safety
description: Access and persistence limits for Sekayi's image-based bulk listing workflow.
---

Keep Bulk Photo Listing restricted to Preview/development until server-side seller authentication proves who may publish for each seller. Drafts live in the current browser's IndexedDB and do not automatically transfer to another device; retries must reuse each draft's original UUID key.

**Why:** The user approved a Preview-stage management tool while explicitly noting that the existing seller-ID workflow is not authenticated.

**How to apply:** Do not expose or describe bulk listing as public seller functionality until authorization is enforced on the server. Explain device-local draft persistence and preserve the same idempotency key after request failures.
