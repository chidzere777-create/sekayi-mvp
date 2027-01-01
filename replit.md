# [Project name]

_Replace the heading above with the project's name, and this line with one sentence describing what this app does for users._

## Run & Operate

- `pnpm --filter @workspace/api-server run dev` — run the API server (port 8080)
- `pnpm run typecheck` — full typecheck across all packages
- `pnpm run test:marketplace` — isolated catalogue/pagination/photo regression checks; see `tests/README.md` (no database or running server needed)
- `pnpm run build` — typecheck + build all packages
- `pnpm --filter @workspace/api-spec run codegen` — regenerate API hooks and Zod schemas from the OpenAPI spec
- Database schema changes use the guarded migration workflow documented in `lib/db/src/migrations/README.md`. Do not use Drizzle push or push-force to bypass migration safeguards.
- Required env: `DATABASE_URL` — Postgres connection string
- SekayiJobs API routes are disabled unless `SEKAYI_JOBS_API_ENABLED=true` is explicitly set for a separately approved release. The public Jobs UI remains Coming Soon.

## Stack

- pnpm workspaces, Node.js 24, TypeScript 5.9
- API: Express 5
- DB: PostgreSQL + Drizzle ORM
- Validation: Zod (`zod/v4`), `drizzle-zod`
- API codegen: Orval (from OpenAPI spec)
- Build: esbuild (CJS bundle)

Workers frontend calls use the handwritten `workersApi` in `artifacts/sekayi-mvp/src/modules/workers/workersApi.js`. Keep its request paths and response handling aligned with `lib/api-spec/openapi.yaml`; the Orval-generated clients are not the Workers UI client.

## Where things live

_Populate as you build — short repo map plus pointers to the source-of-truth file for DB schema, API contracts, theme files, etc._

## Architecture decisions

_Populate as you build — non-obvious choices a reader couldn't infer from the code (3-5 bullets)._

## Product

_Describe the high-level user-facing capabilities of this app once they exist._

## User preferences

_Populate as you build — explicit user instructions worth remembering across sessions._

## Gotchas

_Populate as you build — sharp edges, "always run X before Y" rules._

## Pointers

- See the `pnpm-workspace` skill for workspace structure, TypeScript setup, and package details
