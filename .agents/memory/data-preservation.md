---
name: Marketplace data preservation
description: Scope and environment constraints for Sekayi upgrades.
---

Preserve existing sellers, buyers, riders, products, carts, orders and photos during performance or presentation upgrades. Removing a registration question is not permission to discard its historical seller data.

**Why:** The user explicitly required a controlled upgrade without resets, reseeding, a replacement database or loss of existing records.

**How to apply:** Inspect before editing; prefer compatible API/UI changes. Development and production have different inventories, so do not infer production inventory from Preview or copy/reseed data to make them match. Use read-only production checks when needed.
