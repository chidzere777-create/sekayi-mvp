#!/bin/bash
set -e

# Install workspace dependencies only.
# Database schema changes must use the reviewed migration workflow;
# never run Drizzle push from this post-merge hook.
pnpm install --frozen-lockfile
