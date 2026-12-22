---
name: OpenAPI codegen dependency mismatch
description: Workspace pnpm override required for api-spec Orval/execa code generation.
---

Keep the `execa>cross-spawn: 7.1.1` override in `pnpm-workspace.yaml` so Orval codegen succeeds.

**Why:** `execa@9.6.1` imports a default export from `cross-spawn`, which `cross-spawn@8.0.0` removed.

**How to apply:** Preserve the `execa>cross-spawn` override when updating dependencies, and avoid inline `requestBody` schemas in `openapi.yaml` whose auto-generated type name collides with Orval's Zod body schema name in `lib/api-zod/src/index.ts`.
