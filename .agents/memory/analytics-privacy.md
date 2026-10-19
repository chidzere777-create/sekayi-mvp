---
name: Analytics privacy and counting
description: Privacy and outcome-counting decisions for Sekayi custom analytics.
---

Custom analytics should describe marketplace actions, not identify the people performing them. Use only approved category/source labels and aggregate numeric dimensions; do not add person/contact identifiers, free-form search or listing text, locations, or rider-management credentials.

**Why:** Sekayi handles buyer, seller and rider contact information. Copying that data into analytics is unnecessary to answer conversion and activity questions and would create a separate personal-data trail.

**How to apply:** Extend the explicit event/dimension allowlist rather than spreading form objects or API responses into event properties. Keep analytics optional so tracking failures cannot affect marketplace operations.

Count successful outcomes, not API attempts. Do not treat an idempotent rider-registration retry or an edit as a new registration.

**Why:** Rider creation deliberately accepts safe retries; counting every successful HTTP response would inflate registrations without adding another rider.

**How to apply:** Keep failure/retry coverage when changing instrumentation, and distinguish order placement from payment completion because Version 1 has no payment processing.
