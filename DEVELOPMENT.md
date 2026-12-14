# KlinikApp — Development guide

In-clinic patient management app for a physiotherapy and reformer pilates
clinic. Its users are the clinic owner/admin, physiotherapists and the
receptionist — there is no patient-facing side.

> **All patient data is stored in Türkiye.** No data is sent to any service
> hosted abroad (Firebase, Supabase Cloud, foreign SMS providers).

## Layout

```
apps/mobile/     React Native + Expo (TypeScript, expo-router)
supabase/        Self-hosted Supabase: docker, migrations, seed, tests, functions, backup
```

This is an npm workspaces monorepo; dependencies are installed from the root.

## Getting started

```bash
npm install

# Data layer — the quick path is `npm run db:start`; this is the production-like
# Compose stack. See supabase/README.md for details.
sh supabase/scripts/fetch-docker.sh   # upstream stack at the ref in docker.version
(cd supabase/docker && cp .env.example .env && sh utils/generate-keys.sh \
  && docker compose -f docker-compose.yml -f ../docker-compose.klinikapp.yml up -d)
sh supabase/scripts/apply-migrations.sh   # once the stack is healthy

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
| `npm test`          | Jest unit tests for the mobile app                  |
| `npm run format`    | Prettier check (`format:write` rewrites files)      |
| `npm run db:start`  | Brings up the local Supabase stack                  |
| `npm run db:reset`  | Reapplies migrations + seed from scratch            |
| `npm run db:test`   | Runs the pgTAP RLS and business-rule tests          |
| `npm run db:types`  | Regenerates `apps/mobile/src/lib/database.types.ts` |

CI (GitHub Actions) runs the format check, lint, typecheck, the mobile unit
tests, `shellcheck` and the database tests on every push and pull request.

## Local sign-in

The seeded development accounts all use the password `Klinik2026!` — see
`supabase/seed/README.md` for the full list. Copy the API URL and anon key
printed by `npm run db:start` into `apps/mobile/.env`.

## Builds and distribution

```bash
npm install -g eas-cli && eas login

eas build --profile pilot      --platform all   # clinic pilot, APK + ad-hoc iOS
eas build --profile production --platform all   # store builds
eas submit --profile production --platform ios     # TestFlight
eas submit --profile production --platform android # Play internal testing
```

`apps/mobile/eas.json` holds the profiles. `appVersionSource: remote` means EAS
owns the build numbers, so `autoIncrement` on the production profile is enough
— no version bumps by hand.

### Where the anon key lives

Not in `eas.json`. That file is committed, and a key written into it is a key
in the repository — true even though the anon key is published in the bundle
anyway and is powerless without RLS behind it. Only the Supabase URL is kept
there, because knowing which backend a build points at is worth seeing in a
review.

The key comes from EAS instead, once per profile:

```bash
eas env:create --environment preview    --name EXPO_PUBLIC_SUPABASE_ANON_KEY --value "<pilot anon key>"
eas env:create --environment production --name EXPO_PUBLIC_SUPABASE_ANON_KEY --value "<production anon key>"
```

(`eas secret:create` is the older command and still works.)

**`EXPO_PUBLIC_` is not a naming convention.** Expo inlines every variable with
that prefix into the bundle, which ships to every device. A service role key, an
SMS provider password or an APNs signing key given that prefix would be
published with the next build. Server-side secrets stay in
`supabase/docker/.env`, which the edge functions read and the app never sees.

### Before the first pilot build

`eas init` has not been run: `app.json` carries no `extra.eas.projectId`, and
without it neither `eas build` nor push notifications work. Registration fails
quietly by design, so the notification centre keeps working and only the push
is missing. The URLs in `eas.json` are still `*.klinik.example` placeholders.

## Status

| Phase   | Scope                                                                              | Status |
| ------- | ---------------------------------------------------------------------------------- | ------ |
| Phase 0 | Monorepo, Supabase docker setup, Expo skeleton, design tokens, core components, CI | ✅     |
| Phase 1 | Schema, migrations, RLS, seed data, audit log, pgTAP tests                         | ✅     |
| Phase 2 | Mobile core — auth, dashboard, calendar, patients, session notes                   | ✅     |
| Phase 3 | Team & overtime, work schedules, settings                                          | ✅     |
| Phase 4 | SMS reminders, realtime, empty/error states, EAS distribution                      | ✅     |
