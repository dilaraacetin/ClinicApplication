#!/usr/bin/env python3
"""Measure what RLS costs at the scale of an established clinic.

Finding B2 in docs/test-raporu-2026-10-02.md says the policies call their
helper functions once per ROW instead of once per query, and that a therapist
opening the revenue screen waits eight seconds for it. Rewriting 42 policies on
the strength of a report alone would be faith, not engineering, so this script
exists to measure the claim, and then to measure the fix.

    python3 supabase/tests/benchmark/bench_rls.py generate
    python3 supabase/tests/benchmark/bench_rls.py measure before
    #   ... apply the migration ...
    python3 supabase/tests/benchmark/bench_rls.py measure after
    python3 supabase/tests/benchmark/bench_rls.py compare before after
    python3 supabase/tests/benchmark/bench_rls.py cleanup

`measure` records two things, and the second matters more than the first:

  * how long each query takes, per role;
  * WHICH ROWS each role can see, per table, as a checksum.

A policy rewrite that makes things fast and quietly widens what a therapist can
read would be far worse than the slowness it cured. `compare` fails loudly if
any checksum moved.

The data lives in a clinic of its own, so `cleanup` is a single delete and the
seed is never touched.
"""

from __future__ import annotations

import json
import os
import subprocess
import sys
import time

CLINIC = "cbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb01"
FLOOR = "dbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb01"

# Roughly the shape the report measured: a two-year clinic.
PATIENTS = 2000
THERAPISTS = 6
DAYS = 700
SLOTS_PER_DAY = 5

RESULTS_DIR = os.environ.get("KLINIK_BENCH_DIR", "/tmp/klinik-bench")

# The seeded identities this script impersonates. Created by `generate`.
ADMIN_USER = "abbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb01"
RECEPTION_USER = "abbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb02"
THERAPIST_USER = "abbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb11"

ROLES = {
    "admin": ADMIN_USER,
    "receptionist": RECEPTION_USER,
    "therapist": THERAPIST_USER,
}


def _psql_command() -> list[str]:
    url = os.environ.get("KLINIK_DB_URL")
    if url:
        return ["psql", url]
    container = os.environ.get("KLINIK_DB_CONTAINER")
    if not container:
        found = subprocess.run(
            ["docker", "ps", "--filter", "name=supabase_db_", "--format", "{{.Names}}"],
            capture_output=True, text=True,
        ).stdout.split()
        if not found:
            sys.exit("no running supabase_db_* container; start the stack first")
        container = found[0]
    return ["docker", "exec", "-i", container,
            "psql", "-U", "postgres", "-d", "postgres"]


PSQL = _psql_command()


def psql(sql: str, *, timeout: int = 1800) -> str:
    proc = subprocess.run(
        PSQL + ["-v", "ON_ERROR_STOP=1", "-q", "-t", "-A", "-F", "|"],
        input=sql, capture_output=True, text=True, timeout=timeout,
    )
    if proc.returncode != 0:
        sys.exit(f"psql failed:\n{proc.stderr}")
    return proc.stdout.strip()


def as_role(user: str, body: str) -> str:
    return (
        "begin;\n"
        "set local role authenticated;\n"
        f"set local request.jwt.claims = '{{\"sub\":\"{user}\",\"role\":\"authenticated\"}}';\n"
        f"{body}\n"
        "rollback;\n"
    )


# ---------------------------------------------------------------------------
# generate
# ---------------------------------------------------------------------------

def generate() -> None:
    cleanup(quiet=True)
    print(f"Generating a clinic of {PATIENTS} patients and "
          f"~{THERAPISTS * DAYS * SLOTS_PER_DAY} appointments. This takes a few minutes.\n")

    started = time.monotonic()

    step("clinic, staff and rooms", f"""
        insert into auth.users (id, instance_id, aud, role, email, created_at, updated_at)
        select
          ('abbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb' || lpad(g::text, 2, '0'))::uuid,
          '00000000-0000-0000-0000-000000000000'::uuid, 'authenticated', 'authenticated',
          'bench' || g || '@klinik.test', now(), now()
        from generate_series(1, 2) g
        union all
        select
          ('abbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb' || (10 + g)::text)::uuid,
          '00000000-0000-0000-0000-000000000000'::uuid, 'authenticated', 'authenticated',
          'benchter' || g || '@klinik.test', now(), now()
        from generate_series(1, {THERAPISTS}) g;

        insert into public.clinics (id, name, timezone)
        values ('{CLINIC}', 'Olcum Kliniği', 'Europe/Istanbul');

        insert into public.profiles (id, user_id, clinic_id, full_name, role, is_active)
        values
          ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb01', '{ADMIN_USER}', '{CLINIC}',
           'Olcum Yonetici', 'admin', true),
          ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb02', '{RECEPTION_USER}', '{CLINIC}',
           'Olcum Resepsiyon', 'receptionist', true);

        insert into public.profiles (id, user_id, clinic_id, full_name, role, is_active)
        select
          ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb' || (10 + g)::text)::uuid,
          ('abbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb' || (10 + g)::text)::uuid,
          '{CLINIC}', 'Olcum Terapist ' || g, 'therapist', true
        from generate_series(1, {THERAPISTS}) g;

        insert into public.floors (id, clinic_id, name) values ('{FLOOR}', '{CLINIC}', 'Kat 1');

        -- One room per therapist, so no appointment ever collides on a room.
        insert into public.rooms (id, clinic_id, floor_id, name, sort_order, capacity)
        select
          ('ebbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb' || (10 + g)::text)::uuid,
          '{CLINIC}', '{FLOOR}', 'Salon ' || g, g, 1
        from generate_series(1, {THERAPISTS}) g;

        -- 09:00-18:00 every weekday, so the slots below never look like overtime.
        insert into public.work_schedules (clinic_id, therapist_id, weekday, starts_at, ends_at)
        select '{CLINIC}',
               ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb' || (10 + g)::text)::uuid,
               d, time '09:00', time '18:00'
        from generate_series(1, {THERAPISTS}) g, generate_series(0, 6) d;
    """)

    step(f"{PATIENTS} patients", f"""
        insert into public.patients
          (clinic_id, full_name, phone, birth_date, diagnosis, primary_therapist_id, created_at)
        select
          '{CLINIC}',
          'Hasta ' || g,
          '05' || lpad((g % 100000000)::text, 9, '0'),
          date '1960-01-01' + (g % 20000),
          (array['Lomber disk hernisi', 'Omuz impingement', 'Boyun düzleşmesi',
                 'Diz osteoartriti', 'Postür bozukluğu'])[1 + (g % 5)],
          ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb' || (10 + 1 + (g % {THERAPISTS}))::text)::uuid,
          now() - make_interval(days => (g % 730))
        from generate_series(1, {PATIENTS}) g;
    """)

    step("packages and payments", f"""
        insert into public.patient_packages
          (clinic_id, patient_id, total_sessions, used_sessions, price, purchased_at, status)
        select
          '{CLINIC}', p.id,
          (array[8, 10, 12, 20])[1 + (p.patient_number % 4)],
          (p.patient_number % 8),
          (array[8000, 10000, 12000, 22000])[1 + (p.patient_number % 4)],
          now() - make_interval(days => (p.patient_number % 700)),
          case when p.patient_number % 11 = 0 then 'completed' else 'active' end
        from public.patients p
        where p.clinic_id = '{CLINIC}';

        -- Most packages part paid, some settled, some untouched: the mix the
        -- balance column has to cope with.
        insert into public.payments
          (clinic_id, patient_package_id, amount, method, paid_at)
        select '{CLINIC}'::uuid, pp.id, round(pp.price * 0.3, 2), 'card',
               pp.purchased_at + interval '1 day'
        from public.patient_packages pp where pp.clinic_id = '{CLINIC}'
        union all
        select '{CLINIC}'::uuid, pp.id, round(pp.price * 0.3, 2), 'cash',
               pp.purchased_at + interval '20 days'
        from public.patient_packages pp
        where pp.clinic_id = '{CLINIC}' and pp.id::text like '%1%'
        union all
        select '{CLINIC}'::uuid, pp.id, round(pp.price * 0.3, 2), 'transfer',
               pp.purchased_at + interval '40 days'
        from public.patient_packages pp
        where pp.clinic_id = '{CLINIC}' and pp.id::text like '%2%';
    """)

    # Appointments carry five triggers each, so this is the slow part. created_by
    # is the therapist, which keeps appointments_notify from generating a
    # notification per row — notifications are not what B2 is about.
    step(f"~{THERAPISTS * DAYS * SLOTS_PER_DAY} appointments", f"""
        insert into public.appointments
          (clinic_id, patient_id, therapist_id, room_id, starts_at, ends_at, status, created_by)
        select
          '{CLINIC}',
          pat.id,
          ther.id,
          room.id,
          slot_start,
          slot_start + interval '45 minutes',
          case when slot_start < now() then 'completed' else 'planned' end,
          ther.id
        from generate_series(0, {DAYS - 1}) d
        cross join generate_series(1, {THERAPISTS}) t
        cross join generate_series(0, {SLOTS_PER_DAY - 1}) s
        cross join lateral (
          select (current_date - {DAYS} + d + make_interval(hours => 9 + s)) as slot_start
        ) when_
        cross join lateral (
          select ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb' || (10 + t)::text)::uuid as id
        ) ther
        cross join lateral (
          select ('ebbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb' || (10 + t)::text)::uuid as id
        ) room
        cross join lateral (
          select p.id from public.patients p
          where p.clinic_id = '{CLINIC}'
            and p.patient_number = 1 + ((d * 30 + (t - 1) * {SLOTS_PER_DAY} + s) % {PATIENTS})
        ) pat;
    """)

    step("session notes on past appointments", f"""
        insert into public.session_notes
          (clinic_id, appointment_id, patient_id, author_id,
           subjective, objective, assessment, plan, status, finalized_at)
        select
          '{CLINIC}', a.id, a.patient_id, a.therapist_id,
          'Hasta agri tarifliyor', 'ROM kisitli', 'Ilerleme var', 'Devam',
          'final', a.starts_at + interval '1 hour'
        from public.appointments a
        where a.clinic_id = '{CLINIC}'
          and a.status = 'completed'
          and (('x' || substr(md5(a.id::text), 1, 8))::bit(32)::bigint % 100) < 45;
    """)

    print(f"\ngenerated in {time.monotonic() - started:.0f}s")
    print(counts())


def step(label: str, sql: str) -> None:
    started = time.monotonic()
    sys.stdout.write(f"  {label} ... ")
    sys.stdout.flush()
    # session_replication_role stays ON, so the audit and overtime triggers run
    # exactly as they do in production: their rows are part of the shape being
    # measured.
    psql(sql)
    print(f"{time.monotonic() - started:.0f}s")


def counts() -> str:
    return psql(f"""
        select 'patients      ' || count(*) from public.patients where clinic_id = '{CLINIC}'
        union all
        select 'appointments  ' || count(*) from public.appointments where clinic_id = '{CLINIC}'
        union all
        select 'session_notes ' || count(*) from public.session_notes where clinic_id = '{CLINIC}'
        union all
        select 'packages      ' || count(*) from public.patient_packages where clinic_id = '{CLINIC}'
        union all
        select 'payments      ' || count(*) from public.payments where clinic_id = '{CLINIC}'
        union all
        select 'audit_logs    ' || count(*) from public.audit_logs where clinic_id = '{CLINIC}';
    """)


# ---------------------------------------------------------------------------
# measure
# ---------------------------------------------------------------------------

# What each role's screens actually ask for. The names match the report.
QUERIES = {
    "revenue summary (RPC)": "select * from public.get_revenue_summary(current_date - 365, current_date)",
    "monthly revenue (RPC)": "select * from public.get_monthly_revenue(12)",
    "day summary (RPC)": "select * from public.get_day_summary(current_date)",
    "patient balances": "select * from public.patient_balances",
    "patient list": (
        "select id, full_name, phone, diagnosis, primary_therapist_id "
        "from public.patients where is_active order by full_name limit 1000"
    ),
    "calendar week": (
        "select id, patient_id, therapist_id, room_id, starts_at, status "
        "from public.appointments "
        "where starts_at >= current_date and starts_at < current_date + 7"
    ),
    "patient search": (
        "select id, full_name from public.patients "
        "where is_active and full_name ilike '%Hasta 1%' limit 50"
    ),
}

# Row visibility per role. A rewrite must not change a single one of these.
VISIBILITY = [
    "patients", "appointments", "session_notes", "patient_packages",
    "payments", "patient_measurements", "overtime_records", "work_schedules",
    "profiles", "audit_logs", "sms_logs", "rooms", "floors",
]

REPEATS = 5


def measure(label: str) -> None:
    os.makedirs(RESULTS_DIR, exist_ok=True)
    out: dict = {"label": label, "timings": {}, "visibility": {}, "counts": counts()}

    print(f"Measuring ({label}). {REPEATS} runs per query after a warm-up.\n")

    for role, user in ROLES.items():
        out["timings"][role] = {}
        for name, sql in QUERIES.items():
            psql(as_role(user, f"{sql};"))  # warm-up, discarded
            samples = []
            for _ in range(REPEATS):
                started = time.monotonic()
                psql(as_role(user, f"{sql};"))
                samples.append((time.monotonic() - started) * 1000)
            samples.sort()
            median = samples[len(samples) // 2]
            out["timings"][role][name] = {"median_ms": round(median, 1),
                                          "max_ms": round(samples[-1], 1)}
            print(f"  {role:<13} {name:<24} {median:8.0f} ms")

        # The checksum: a stable digest of every id the role can read, plus the
        # row count. Cheap to compare and impossible to pass by accident.
        sums = {}
        for table in VISIBILITY:
            row = psql(as_role(user, f"""
                select count(*) || '/' || coalesce(md5(string_agg(t.id::text, ',' order by t.id::text)), '-')
                from public.{table} t;
            """))
            sums[table] = row.strip()
        out["visibility"][role] = sums
        print()

    path = os.path.join(RESULTS_DIR, f"{label}.json")
    with open(path, "w") as fh:
        json.dump(out, fh, indent=2)
    print(f"written to {path}")


# ---------------------------------------------------------------------------
# compare
# ---------------------------------------------------------------------------

def compare(before_label: str, after_label: str) -> int:
    with open(os.path.join(RESULTS_DIR, f"{before_label}.json")) as fh:
        before = json.load(fh)
    with open(os.path.join(RESULTS_DIR, f"{after_label}.json")) as fh:
        after = json.load(fh)

    print("Row visibility — every role must see exactly what it saw before\n")
    drift = []
    for role in before["visibility"]:
        for table, digest in before["visibility"][role].items():
            now = after["visibility"].get(role, {}).get(table)
            if now != digest:
                drift.append(f"{role}.{table}: {digest} -> {now}")
    if drift:
        print("  CHANGED — the rewrite altered who can read what:")
        for line in drift:
            print(f"    {line}")
    else:
        tables = len(before["visibility"]["admin"])
        print(f"  unchanged across {len(before['visibility'])} roles x {tables} tables")

    print("\nLatency\n")
    header = f"  {'role':<13} {'query':<24} {'before':>10} {'after':>10} {'change':>10}"
    print(header)
    print("  " + "-" * (len(header) - 2))
    for role in before["timings"]:
        for name, stats in before["timings"][role].items():
            was = stats["median_ms"]
            now = after["timings"].get(role, {}).get(name, {}).get("median_ms")
            if now is None:
                continue
            factor = f"{was / now:.1f}x faster" if now > 0 and was > now * 1.1 else (
                f"{now / was:.1f}x SLOWER" if was > 0 and now > was * 1.1 else "same")
            print(f"  {role:<13} {name:<24} {was:>8.0f}ms {now:>8.0f}ms {factor:>14}")

    return 1 if drift else 0


# ---------------------------------------------------------------------------
# cleanup
# ---------------------------------------------------------------------------

def cleanup(*, quiet: bool = False) -> None:
    # Same shape as the concurrency script's teardown, and for the same two
    # reasons: profiles are ON DELETE RESTRICT, and a clinic cannot be deleted
    # while its audit trigger is live, because the trigger's own row references
    # the clinic being removed.
    psql(f"""
        begin;
        set local session_replication_role = replica;
        do $$
        declare child text;
        begin
          for child in
            select distinct c.conrelid::regclass::text
            from pg_constraint c
            where c.confrelid = 'public.clinics'::regclass and c.contype = 'f'
          loop
            execute format('delete from %s where clinic_id = %L', child, '{CLINIC}');
          end loop;
        end $$;
        delete from public.clinics where id = '{CLINIC}';
        commit;

        delete from auth.users
        where id::text like 'abbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb%';
    """)
    if not quiet:
        print("benchmark clinic removed")


def main() -> int:
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    command = sys.argv[1]
    if command == "generate":
        generate()
    elif command == "measure":
        measure(sys.argv[2] if len(sys.argv) > 2 else "run")
    elif command == "compare":
        return compare(sys.argv[2], sys.argv[3])
    elif command == "cleanup":
        cleanup()
    else:
        sys.exit(f"unknown command {command!r}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
