---
name: Nested keyboard events
description: Why nested overlays must consume Escape before lower dialogs handle it.
---

When a nested overlay handles Escape, consume that keyboard event before closing the overlay. Do not rely only on a later dialog listener checking whether the overlay still exists.

**Why:** React can remove the overlay synchronously during the same keyboard event. A later window listener then sees no overlay and closes the underlying dialog too.

**How to apply:** The first handler that owns the active overlay should prevent propagation to other global Escape handlers. Verify that closing an image viewer retains the underlying product details and that a subsequent Escape closes those details normally.
