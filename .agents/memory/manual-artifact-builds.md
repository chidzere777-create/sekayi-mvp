---
name: Manual artifact builds
description: Difference between managed production builds and shell-based recursive workspace builds.
---

Shell commands do not automatically inherit the build settings configured for individual artifact services.

**Why:** A root recursive build also includes the design sandbox; it can fail for missing public build settings even when application typechecks pass and managed service builds have those settings.

**How to apply:** Inspect each participating artifact's configured production build settings before running a manual recursive build. Supply required public settings for that command only; do not change service configuration or secret values to make a verification command work.
