# KlinikApp

In-clinic patient management app for a physiotherapy and reformer pilates
clinic. Its users are the clinic owner/admin, physiotherapists and the
receptionist — there is no patient-facing side.

> **All patient data is stored in Türkiye.** No data is sent to any service
> hosted abroad (Firebase, Supabase Cloud, foreign SMS providers).

The detailed specification lives in `docs/` and is intentionally **not part of
this repository** — it is kept locally and in Turkish. Source comments refer to
it by section, e.g. `docs/00-PROJE-GENEL.md § 7.4`.

## Layout

```
apps/mobile/     React Native + Expo (TypeScript, expo-router)
supabase/        Self-hosted Supabase: docker, migrations, seed, tests, functions, backup
```

This is an npm workspaces monorepo; dependencies are installed from the root.

## Getting started

```bash
npm install

# Data layer — see supabase/README.md for details
cd supabase/docker && cp .env.example .env && sh utils/generate-keys.sh
docker compose -f docker-compose.yml -f docker-compose.klinikapp.yml up -d

# Mobile
cp apps/mobile/.env.example apps/mobile/.env   # Supabase URL + anon key
npm run mobile                                 # expo start
```

The design tokens and core components can be viewed together on the
`/dev/design-system` route.

## Language convention

Code, comments, commit messages and these README files are written in English.
The user interface stays in Turkish, because the clinic staff using the app are
Turkish speakers — so screen titles, labels, badges and user-facing error
messages are deliberately left untranslated. Seed data (patient names,
diagnoses) is fictional Turkish content for the same reason.

## Commands

| Command             | What it does                                        |
| ------------------- | --------------------------------------------------- |
| `npm run mobile`    | Starts the Expo development server                  |
| `npm run lint`      | ESLint                                              |
| `npm run typecheck` | TypeScript type checking                            |
| `npm run format`    | Prettier check (`format:write` rewrites files)      |
| `npm run db:start`  | Brings up the local Supabase stack                  |
| `npm run db:reset`  | Reapplies migrations + seed from scratch            |
| `npm run db:test`   | Runs the pgTAP RLS and business-rule tests          |
| `npm run db:types`  | Regenerates `apps/mobile/src/lib/database.types.ts` |

CI (GitHub Actions) runs the format check, lint, typecheck, `shellcheck` and
the database tests on every push and pull request.

## Local sign-in

The seeded development accounts all use the password `Klinik2026!` — see
`supabase/seed/README.md` for the full list. Copy the API URL and anon key
printed by `npm run db:start` into `apps/mobile/.env`.

## Builds and distribution

```bash
npm install -g eas-cli && eas login

eas build --profile preview    --platform all   # internal testers
eas build --profile production --platform all   # store builds
eas submit --profile production --platform ios     # TestFlight
eas submit --profile production --platform android # Play internal testing
```

`apps/mobile/eas.json` holds the profiles. The Supabase URL and anon key are
build-time values per profile; fill them in, or move them to EAS Secrets if you
would rather they were not in the repo. `appVersionSource: remote` means EAS
owns the build numbers, so `autoIncrement` on the production profile is enough
— no version bumps by hand.

## Status

| Phase   | Scope                                                                              | Status |
| ------- | ---------------------------------------------------------------------------------- | ------ |
| Phase 0 | Monorepo, Supabase docker setup, Expo skeleton, design tokens, core components, CI | ✅     |
| Phase 1 | Schema, migrations, RLS, seed data, audit log, pgTAP tests                         | ✅     |
| Phase 2 | Mobile core — auth, dashboard, calendar, patients, session notes                   | ✅     |
| Phase 3 | Team & overtime, work schedules, settings                                          | ✅     |
| Phase 4 | SMS reminders, realtime, empty/error states, EAS distribution                      | ✅     |
