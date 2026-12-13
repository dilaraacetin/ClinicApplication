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

These are the rules checked here:

| The rule                                   | What two unguarded callers do to it                                         |
| ------------------------------------------ | --------------------------------------------------------------------------- |
| a clinic keeps at least one admin          | both count, both see one admin left, both commit — zero admins              |
| one reminder per appointment               | both text the patient; the index refuses only the second log, after billing |
| one push per notification                  | both runs read the same rows, so every phone buzzes twice                   |
| one payment is recorded once               | a retried write whose response was lost records the payment a second time   |
| payments do not exceed the package price   | two partial payments each read a total that does not include the other      |
| a cancelled appointment costs no session   | cancelling and finalising a note both succeed, and a paid session is lost   |
| each PDF export gets its own report number | five exports read `count(*)` together and all print `-R01`                  |
| a clinic has one SMS password in Vault     | both find no secret, both create one, the second hits the unique name       |

The payment retry needs no second user: the mobile client retries a failed
write once (`mutations: { retry: 1 }`), so a lost response is enough.

## What the reminder check does and does not prove

An SMS costs money the moment the provider accepts it, and the edge function
reaches the database through separate PostgREST calls, each its own
transaction, so no lock can span the send. The guard is a durable claim: a log
row written as `pending` before the provider is called.

The check races that claim and proves it is atomic — one run gets it, the
other is refused, and the row it holds is `pending`. It does **not** execute
the edge function, so it does not prove that the function calls the provider
only after claiming; that ordering is in `deliver()` in
`supabase/functions/send-reminders/index.ts`.

Covering that would mean running the function twice concurrently against a
fake provider and counting the requests. It needs `KLINIK_SMS_*` set on the
local edge runtime, which `supabase start` does not configure, so it is not
wired up here.

## How the race is made deterministic

Firing requests at once and hoping they collide produces a test that passes by
luck. So each transaction does its write and then waits before committing:

```sql
begin;
  update ...        -- the trigger reads and decides here
  select pg_sleep(1);
commit;
```

Every transaction is inside the race window simultaneously, so an unguarded
rule fails on every run. With the per-clinic lock in place, the second
transaction blocks _inside the trigger_ until the first commits, then re-reads
under a fresh `READ COMMITTED` snapshot and refuses correctly.

**The guards depend on `READ COMMITTED`**, which is what PostgREST uses. Under
`REPEATABLE READ` the count after the lock would still read the old snapshot
and the lock would not help.

## Adding a check

A check that cannot fail proves nothing. Run a new check against code without
the guard and confirm it fails for the right reason before trusting it.

## Fixtures

The script creates a disposable clinic of its own (`cfffffff-…`), with two
admins and one patient, so nothing it does touches the seed data or the rows
the pgTAP suite asserts against. Teardown runs even when a check fails, and
`setup()` clears a previous run's leftovers first.

Teardown deletes `profiles` before the clinic (`profiles.clinic_id` is
`ON DELETE RESTRICT`) and runs with triggers and foreign key checks off
(`session_replication_role = replica`), so every child table is deleted
explicitly.
