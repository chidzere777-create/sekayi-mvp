---
name: Buyer session ID migration
description: Why legacy buyer sessions must be cleared instead of looked up or converted.
---

Buyer session IDs must come from the buyer API and fit PostgreSQL's signed 32-bit integer range. Old browser-generated timestamp IDs are not valid account IDs; do not try to convert them to database IDs.

**Why:** A prior client stored `Date.now()` as the buyer ID, but the database uses integer IDs. Those sessions can reference no database row and can overflow the database column during lookup.

**How to apply:** In buyer registration and restoration, validate IDs before storing or requesting them. Clear invalid legacy sessions so the user can register again, and make buyer GET return not-found for out-of-range IDs.