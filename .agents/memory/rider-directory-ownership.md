---
name: Rider directory ownership
description: Security and legacy-data decisions for moving Sekayi riders from device-local storage to a shared directory.
---

Treat directory visibility and registration ownership separately. A buyer knowing a rider's public contact number is not proof they may edit or remove that rider.

**Why:** The original device-local directory had no rider accounts. Sharing that directory without restricting management would let other buyers overwrite or remove genuine registrations. Device-held management credentials provide a narrow compatible transition, not cross-device rider authentication.

**How to apply:** Preserve registration-device management rights; a future recovery or cross-device editing feature must verify ownership rather than use a public phone lookup.

Keep old browser-only registrations until explicitly published or otherwise deliberately resolved.

**Why:** Silent import could republish abandoned contacts or overwrite someone else's existing registration. Server code cannot retrieve old browser-only records from another device.

**How to apply:** Let the original device publish saved records, remove only successfully published local entries, and retain failed/unpublished entries for retry. Do not describe old registrations as automatically recovered on the server.
