# Supabase — self-hosted (Türkiye)

This directory holds KlinikApp's data layer: schema, RLS policies, edge
functions, tests and operational scripts.

> **Hard constraint:** all patient data is stored in Türkiye. Neither Supabase
> Cloud nor a VPS located abroad is used. The Docker stack runs on a server in
> Türkiye, and backups stay in Türkiye too.

## Directories

| Directory                             | Contents                                                                                         |
| ------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `docker/`                             | Self-hosted Supabase stack (a copy of upstream `supabase/supabase/docker`)                       |
| `docker/docker-compose.klinikapp.yml` | **Our** security layer — session limits, password policy, sign-up disabled                       |
| `migrations/`                         | Ordered SQL migration files (schema, RLS, triggers)                                              |
| `seed/`                               | Development seed data (1 clinic, 6 users, 20 patients, 20 appointments)                          |
| `functions/`                          | Edge functions: `invite-employee`, `send-notifications`, `send-reminders`, `set-employee-status` |
| `tests/`                              | pgTAP tests: RLS and business rules                                                              |
| `cron/`                               | Scheduled jobs: nightly SMS reminders                                                            |
| `backup/`                             | `pg_dump`-based daily backup script                                                              |

## Development environment

There are two options; both apply the same migrations.

### A) Supabase CLI (the quick path)

```bash
brew install supabase/tap/supabase   # or: npx supabase
npm run db:start                     # brings up the local stack from config.toml
npm run db:reset                     # reapplies migrations + seed from scratch
npm run db:test                      # RLS and business-rule tests (pgTAP)
```

Development accounts and their password are listed in `seed/README.md`.

Copy the `API URL` and `anon key` from the `supabase start` output into
`apps/mobile/.env` (start from `apps/mobile/.env.example`).

### B) Docker Compose (identical to the production stack)

```bash
cd supabase/docker
cp .env.example .env
sh utils/generate-keys.sh        # POSTGRES_PASSWORD, JWT_SECRET, API keys
sh utils/add-new-auth-keys.sh    # asymmetric (ES256) key pair
docker compose -f docker-compose.yml -f docker-compose.klinikapp.yml up -d
```

**Always include the `docker-compose.klinikapp.yml` layer.** The upstream
`.env.example` ships with open sign-up (`DISABLE_SIGNUP=false`) and no session
lifetime limit. This layer closes sign-up, imposes a 12-hour absolute and
2-hour inactivity session limit, and enforces the strong password policy
(KVKK technical measures). The local CLI stack reads the same policies from
`config.toml` — when you change one, update the other.

`.env` is **never committed**. The default secrets in `.env.example` are demo
values and must all be replaced before the first start.

Default addresses: API `http://localhost:8000`, Studio `http://localhost:8000`
(Studio authenticates with `DASHBOARD_USERNAME` / `DASHBOARD_PASSWORD` from
`.env`).

## Production setup (VPS located in Türkiye)

1. A VPS in Türkiye with Docker Engine.
2. Copy this directory to the server and generate `.env` **on the server**; the
   local `.env` is not copied over.
3. **Always** start the stack with the security layer:
   `docker compose -f docker-compose.yml -f docker-compose.klinikapp.yml up -d`.
4. Point `SUPABASE_PUBLIC_URL` and `API_EXTERNAL_URL` at the clinic's domain and
   put a TLS-terminating reverse proxy in front of it (the
   `docker-compose.caddy.yml` or `docker-compose.nginx.yml` layer).
   **All traffic flows over TLS.**
5. Do not expose the database port (5432); only 443.
6. Wire `backup/backup.sh` into a daily cron job.

## Mobile types

After a schema change, regenerate the TypeScript types:

```bash
npm run db:types   # → apps/mobile/src/lib/database.types.ts
```

That file is never edited by hand; CI fails if it drifts from the schema.

## Migration workflow

- Every change is a new file; existing migrations are never edited.
- File name: `<UTCtimestamp>_<short_description>.sql`, e.g.
  `20260921120000_create_clinics.sql`.
- **Every RLS policy is preceded by a comment explaining its rationale.**

## Upgrading

The contents of `docker/` are copied from upstream. When upgrading, consult
`docker/update.sh` and `docker/CHANGELOG.md`. Our own files (`migrations/`,
`seed/`, `functions/`, `tests/`, `backup/`) live outside that directory, so an
upstream update does not touch them. The one exception is
`docker/docker-compose.klinikapp.yml`: it has no upstream counterpart so an
upgrade will not overwrite it, but do verify afterwards that the GoTrue
variables it sets are still recognised.
