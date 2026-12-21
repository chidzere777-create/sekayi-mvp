---
name: OpenAPI codegen dependency mismatch
description: Current workspace dependency interop issue blocking api-spec code generation.
---

OpenAPI code generation currently stops before generation because `execa@9.6.1` imports a default export from installed `cross-spawn@8.0.0`, which does not expose a default export.

**Why:** This is an installed dependency-resolution mismatch, not an OpenAPI contract error.

**How to apply:** When codegen fails with this import error, inspect and resolve the workspace dependency installation before changing API code or manually editing generated files.
