# Supabase — self-hosted (Türkiye)

This directory holds KlinikApp's data layer: schema, RLS policies, edge
functions, tests and operational scripts.

> **Hard constraint:** all patient data is stored in Türkiye. Neither Supabase
> Cloud nor a VPS located abroad is used. The Docker stack runs on a server in
> Türkiye, and backups stay in Türkiye too.

## Directories

| Directory                      | Contents                                                                                                                 |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------ |
| `docker/`                      | Self-hosted Supabase stack, fetched from upstream `supabase/supabase/docker` by `scripts/fetch-docker.sh`; not committed |
| `docker.version`               | The upstream ref `docker/` is pinned to                                                                                  |
| `docker-compose.klinikapp.yml` | **Our** security layer — session limits, password policy, sign-up disabled                                               |
| `scripts/`                     | `fetch-docker.sh` installs `docker/` at the pinned ref; `apply-migrations.sh` applies `migrations/` to the Compose stack |
| `migrations/`                  | Ordered SQL migration files (schema, RLS, triggers)                                                                      |
| `seed/`                        | Development seed data (1 clinic, 6 users, 20 patients, 20 appointments)                                                  |
| `functions/`                   | Edge functions: `invite-employee`, `send-notifications`, `send-reminders`, `set-employee-status`                         |
| `tests/`                       | pgTAP tests: RLS and business rules                                                                                      |
| `cron/`                        | Scheduled jobs: nightly SMS reminders                                                                                    |
| `backup/`                      | `pg_dump`-based daily backup script                                                                                      |

## Development environment

There are two options. Both build the schema from `migrations/`, but in
different ways: the CLI applies the migrations and the seed on `db:reset`; the
Compose stack applies nothing by itself, and its database gets the migrations
from `scripts/apply-migrations.sh`. The seed is development data and only the
CLI loads it.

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
sh supabase/scripts/fetch-docker.sh   # upstream stack at the ref in docker.version
cd supabase/docker
cp .env.example .env
sh utils/generate-keys.sh        # POSTGRES_PASSWORD, JWT_SECRET, API keys
sh utils/add-new-auth-keys.sh    # asymmetric (ES256) key pair
docker compose -f docker-compose.yml -f ../docker-compose.klinikapp.yml up -d
cd ../.. && sh supabase/scripts/apply-migrations.sh   # once the stack is healthy
```

**Always include the `../docker-compose.klinikapp.yml` layer.** The upstream
`.env.example` ships with open sign-up (`DISABLE_SIGNUP=false`) and no session
lifetime limit. This layer closes sign-up, imposes a 12-hour absolute and
2-hour inactivity session limit, and enforces the strong password policy
(KVKK technical measures). The local CLI stack reads the same policies from
`config.toml` — when you change one, update the other. The layer also mounts
our edge functions into the `functions` service; see `functions/README.md`.

The database's init scripts run only when its data directory is first created,
so they cannot carry our migrations. `apply-migrations.sh` applies the files in
`migrations/` in name order, each in its own transaction, and records them in
`supabase_migrations.schema_migrations` — the CLI's table, so
`supabase migration list` agrees. Files already recorded are skipped, so it is
safe to run after every update; `--dry-run` lists what is pending.

`.env` is **never committed**. The default secrets in `.env.example` are demo
values and must all be replaced before the first start.

Default addresses: API `http://localhost:8000`, Studio `http://localhost:8000`
(Studio authenticates with `DASHBOARD_USERNAME` / `DASHBOARD_PASSWORD` from
`.env`).

## Production setup (VPS located in Türkiye)

1. A VPS in Türkiye with Docker Engine.
2. Clone the repository on the server and run `sh supabase/scripts/fetch-docker.sh`.
   Generate `supabase/docker/.env` **on the server**; the local `.env` is not
   copied over.
3. **Always** start the stack, from `supabase/docker`, with the security layer:
   `docker compose -f docker-compose.yml -f ../docker-compose.klinikapp.yml up -d`.
4. Apply the migrations: `sh supabase/scripts/apply-migrations.sh --dry-run`,
   then without `--dry-run`. Take a backup first on a database that holds data.
5. Point `SUPABASE_PUBLIC_URL` and `API_EXTERNAL_URL` at the clinic's domain and
   put a TLS-terminating reverse proxy in front of it (the
   `docker-compose.caddy.yml` or `docker-compose.nginx.yml` layer).
   **All traffic flows over TLS.**
6. Do not expose the database port (5432); only 443.
7. Wire `backup/backup.sh` into a daily cron job.

To deploy a new version: `git pull`, run `backup/backup.sh`, run
`scripts/apply-migrations.sh`, then restart the functions container
(`docker compose … restart functions`, with the same `-f` files) so it loads the
new function code.

### Checking an existing server

Until the ops scripts stopped sourcing `.env`, a `.env` made from upstream's
template stopped `backup.sh`, `send-reminders.sh` and `send-notifications.sh`
on their first line, so a server set up before then may have no backups. The
paths below follow the crontab examples in `cron/README.md`.

```bash
sudo crontab -l | grep klinikapp                      # the jobs are installed

# Newest backups, here and on the mirror: one per night, from 03:15 today
ls -lt /opt/klinikapp/supabase/backup/dumps | head -n 4
ls -lt "$MIRROR" | head -n 4   # MIRROR=BACKUP_MIRROR_DIR from the crontab line
gzip -t "$(ls -t /opt/klinikapp/supabase/backup/dumps/*.sql.gz | head -n 1)" && echo intact

# Each night's run ends with "removed backups older than …"
tail -n 5 /var/log/klinikapp-backup.log

# Any hit means a script stopped while reading .env
grep -c 'command not found' /var/log/klinikapp-*.log

tail -n 5 /var/log/klinikapp-reminders.log            # a JSON summary per run
grep -E 'daily_agenda|daily_summary' /var/log/klinikapp-notifications.log | tail -n 4
```

Empty per-minute queue drains are not logged, so a quiet notifications log is
normal; the 07:30 and 20:00 generator runs always leave a line. A missing log
file means the job has never run.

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

`docker/` is upstream's, installed at the ref in `docker.version`; everything
of ours, the overlay included, lives outside it. To upgrade:

1. Set `docker.version` to the new upstream tag or commit SHA.
2. Run `sh supabase/scripts/fetch-docker.sh` again. It never touches `.env`,
   `volumes/db/data`, `volumes/storage` or `volumes/snippets`, and it does not
   delete files that upstream has dropped.
3. Read upstream's `docker/CHANGELOG.md` for the versions in between, and carry
   any new `.env.example` variables over to `.env`.
4. Check that the GoTrue variables `docker-compose.klinikapp.yml` sets are still
   recognised, then restart the stack with both files.
