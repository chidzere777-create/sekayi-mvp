---
name: Workspace package installation
description: Package-tool limitations when adding root-level workspace tooling.
---

The package-install callback accepts package names, not package-manager flags.
Root-level pnpm additions can fail because pnpm requires explicit workspace-root
permission; passing `--workspace-root` as a package is rejected by the callback.

**Why:** Root-level test-tool installation encountered both restrictions; neither
failure meant the packages were unavailable.

**How to apply:** When installing tooling at the workspace root, temporarily enable
pnpm's `ignore-workspace-root-check` setting in `.npmrc` for the callback, then
restore the original setting. Keep test-only tools in devDependencies and keep
the lockfile consistent.
