# Concurrency checks

```
python3 supabase/tests/concurrency/run_concurrency_checks.py
```

No arguments, no dependencies beyond Python 3 and a running local stack. Exits
non-zero if a check fails, and runs in CI next to `supabase test db`.

## Why this is separate from the pgTAP suite

pgTAP runs in **one session inside one transaction**. That is the right shape
for almost everything — a rule either rejects a bad write or it does not — but
it cannot express a second caller, and a rule that reads state before deciding
can only be wrong when there _is_ a second caller.

Several findings in `docs/test-raporu-2026-10-02.md` were of exactly that kind:

| Finding | The rule                                   | What two callers did to it                                                    |
| ------- | ------------------------------------------ | ----------------------------------------------------------------------------- |
| B1      | a clinic keeps at least one admin          | both counted, both saw one admin left, both committed — zero admins           |
| B5      | one reminder per appointment               | both texted the patient; the index refused only the second log, after billing |
| B6      | one push per notification                  | both runs read the same rows, so every phone buzzed twice                     |
| B7a     | one payment is recorded once               | a retried write whose response was lost recorded the payment a second time    |
| B7b     | payments do not exceed the package price   | two partial payments each read a total that did not include the other         |
| B8      | a cancelled appointment costs no session   | cancelling and finalising a note both succeeded, and a paid session was lost  |
| B10     | each PDF export gets its own report number | five exports read `count(*)` together and all printed `-R01`                  |
| B11     | a clinic has one SMS password in Vault     | both found no secret, both created one, the second hit the unique name        |

Every one of them passed the entire pgTAP suite while broken. B1 left a clinic
unable to manage its own team, with no way back that does not involve direct
database access. B7 and B8 left money and paid sessions quietly wrong, which
nobody notices until a patient disputes a balance months later.

B7a is the one worth reading twice, because it needs no second user at all:
the mobile client retries a failed write once (`mutations: { retry: 1 }`), so
a lost response over the clinic's wifi was enough.

## What R19 does and does not prove

B5 differs from the others in where the expensive part happens. An SMS costs
money the moment the provider accepts it, and the edge function reaches the
database through separate PostgREST calls, each its own transaction, so no
lock can span the send. The fix is a durable claim: a log row written as
`pending` before the provider is called.

R19 races that claim and proves it is atomic — one run gets it, the other is
refused, and the row it holds is `pending` rather than already resolved. It
does **not** execute the edge function, so it does not prove that the function
calls the provider only after claiming. That ordering is verified by reading
`deliver()` in `supabase/functions/send-reminders/index.ts`.

Closing that last gap means running the function twice concurrently against a
fake provider and counting the requests it receives, the way the original
report did. It needs `KLINIK_SMS_*` set on the local edge runtime, which
`supabase start` does not configure, so it is not wired up here.

## How the race is made deterministic

Firing requests at once and hoping they collide produces a test that passes by
luck — the original report saw B1 fail 13 times in 15, which also means it
_passed_ twice without being fixed. So each transaction here does its write and
then waits before committing:

```sql
begin;
  update ...        -- the trigger reads and decides HERE
  select pg_sleep(1);
commit;
```

Every transaction is inside the dangerous window simultaneously, so an
unguarded rule fails on every run. With the per-clinic lock in place, the
second transaction blocks _inside the trigger_ until the first commits, then
re-reads under a fresh `READ COMMITTED` snapshot and refuses correctly.

This is worth stating plainly: **the fixes depend on `READ COMMITTED`**, which
is what PostgREST uses. Under `REPEATABLE READ` the count after the lock would
still read the old snapshot and the lock would not help.

## Verifying a fix with this script

A check that cannot fail proves nothing. Before trusting a new check, run it
against the unfixed code and watch it fail for the right reason — these four
were confirmed against `070a19e` first, reproducing the report's symptoms
exactly, including the `secrets_name_idx` violation and all five exports
numbered `-R01`.

## Fixtures

The script creates a disposable clinic of its own (`cfffffff-…`), with two
admins and one patient, so nothing it does touches the seed data or the rows
the pgTAP suite asserts against. Teardown runs even when a check fails, and
`setup()` clears a previous run's leftovers first.

Two things about teardown are not obvious, and both are explained at the
function:

- `profiles.clinic_id` is `ON DELETE RESTRICT`, so profiles go before the clinic.
- A clinic cannot be deleted while its audit trigger is live — the trigger
  writes an audit row _for_ the delete, that row carries the `clinic_id`, and
  `audit_logs.clinic_id` references `clinics`. Nothing in the app deletes a
  clinic, so this is only a fixture problem today; it stops being one if tenant
  offboarding is ever needed, which a KVKK erasure request can force.
