# RLS benchmark

```bash
python3 supabase/tests/benchmark/bench_rls.py generate
python3 supabase/tests/benchmark/bench_rls.py measure before
#   ... change the policies ...
python3 supabase/tests/benchmark/bench_rls.py measure after
python3 supabase/tests/benchmark/bench_rls.py compare before after
python3 supabase/tests/benchmark/bench_rls.py cleanup
```

**Not part of CI, and run by hand.** `generate` writes a two-year clinic —
2.000 patients, 21.000 appointments, 9.300 session notes, 57.000 audit rows —
which takes about fifteen seconds and then sits in the database until
`cleanup`. Leaving it there breaks the pgTAP suite, because several tests count
rows across a whole table and the benchmark clinic is in all of them.

## What it is for

Access control in this project is enforced by 45 row-level security policies.
They are correct, and correctness is the part pgTAP already checks. What pgTAP
cannot see is that a policy written one way is evaluated once per query and the
same policy written another way is evaluated once per **row** — so the cost of
checking who you are gets multiplied by the size of the clinic.

Nobody notices while developing. The seed has twenty patients, and twenty
times nothing is nothing. Finding B2 in `docs/test-raporu-2026-10-02.md` is
what that looks like at the scale of a real practice, and it is only visible
with a real practice's worth of rows.

Measured on the generated clinic, before and after `20261108100000`:

| Role      | Screen           |  Before | After | Change         |
| --------- | ---------------- | ------: | ----: | -------------- |
| therapist | revenue summary  | 5.074ms | 122ms | **41x faster** |
| therapist | day summary      | 1.632ms | 108ms | 15x faster     |
| therapist | patient balances | 1.250ms |  94ms | 13x faster     |
| therapist | patient list     |   405ms |  86ms | 4,7x faster    |
| admin     | revenue summary  |   742ms | 114ms | 6,5x faster    |
| admin     | day summary      |   428ms | 103ms | 4,2x faster    |

Every "after" figure sits on an ~85ms floor that is `docker exec` and psql
startup, not the query. The real improvements are therefore larger than the
table can show; the measurement cannot resolve below its own overhead.

## The half that matters more

A policy rewrite that makes things fast and quietly widens what a therapist can
read would be far worse than the slowness it cured, and it would not show up in
a timing table.

So `measure` also records, for each role and each of thirteen tables, a
checksum of every row id that role can see. `compare` prints those first and
exits non-zero if a single one moved. The B2 rewrite touched 42 policies and
the checksums were identical across 3 roles and 13 tables — which is a
measurement, not an assurance.

`rls_test.sql` carries the structural half of the same guard: it fails if any
policy calls a helper per row again. Between them, the test says the shape is
right and the benchmark says the shape is worth having.

## Reading the output

`measure` writes JSON to `/tmp/klinik-bench` (override with
`KLINIK_BENCH_DIR`), so `before` survives a migration being applied and the
two runs can be compared afterwards. The database is reached the same way as
the concurrency script: `KLINIK_DB_URL` if set, otherwise the local
`supabase_db_*` container, discovered rather than hardcoded.

## Fixtures

Everything lives in a clinic of its own (`cbbbbbbb-…`) with its own staff,
rooms and schedules, so the seed is never touched and `cleanup` is a single
clinic delete. Appointments are laid out one therapist per room, five slots a
day, so no two ever collide on the exclusion constraints; `created_by` is the
therapist, which keeps the notification trigger from generating a row per
appointment, since notifications are not what B2 is about. The audit and
overtime triggers are left on, because their rows are part of the shape being
measured.
