---
name: Patch scope
description: A reliable pattern for incremental edits when patch anchors are uncertain.
---

When changing distant snippets in one file, keep each edit in its own focused patch call unless the patch format has explicit, verified context for every hunk.

**Why:** A multi-location JSX patch failed even though each replacement matched on its own; focused single-location patches applied cleanly.

**How to apply:** If a patch fails, inspect the exact current lines and indentation, then reduce it to one contiguous change rather than retrying the same broad patch.