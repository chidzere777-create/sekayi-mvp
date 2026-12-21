---
name: SekayiWorkers release gates
description: Product-owner scope and safety decisions for Workers features beyond provider discovery and identity foundations.
---

Keep Stage 3D customer requests, provider invitations, quotations, bookings, and reviews disabled unless `SEKAYI_WORKERS_TRANSACTIONS_ENABLED=true`.

Do not implement Workers Admin Review UI or App Storage uploads, and do not collect identity or professional verification evidence until separately approved. Keep `sekayi_identity_links` inactive; never automatically connect Market buyer or seller accounts. Do not publish or deploy without explicit approval.

Defer provider profile photos and showcase videos because Replit App Storage shares data between this app's development and production environments and does not document Preview-only storage isolation. Do not provision App Storage or implement provider media until an isolated Preview storage option is explicitly approved.

**Why:** The project owner approved provider data and identity foundations first, deferred transaction workflows and Market account claims, and later deferred provider media because Preview-only storage isolation could not be guaranteed.

**How to apply:** Check these constraints before extending SekayiWorkers APIs or UI; retain existing Stage 3D code behind its off-by-default gate.

For upcoming SekayiWorkers and partner-readiness work, conserve Replit credits and avoid unnecessary development stages.

**Why:** The project owner explicitly requested credit-conscious, minimal-stage continuation after Stage D1D.

**How to apply:** Choose the smallest useful next step and avoid broad audits or optional stages unless they are needed to answer the current request.
