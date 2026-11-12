---
name: Sekayi order enquiry semantics
description: Keep order persistence, WhatsApp messaging, seller acceptance and fulfillment distinct.
---

Treat a saved `pending` order as a customer enquiry, not an accepted or completed sale. Opening WhatsApp is not proof that a message was sent. The buyer must review and send the prefilled message, and seller confirmation and fulfillment happen separately. Prefer the existing `orders` and `order_items` records for this flow unless the user authorizes a separate enquiry structure.

**Why:** The user explicitly distinguished enquiry persistence, WhatsApp handoff, manual message sending, seller confirmation and completed fulfillment.

**How to apply:** Preserve the pending status until a real seller/customer state transition occurs. Do not report WhatsApp opened as sent, or pending orders as completed sales.
