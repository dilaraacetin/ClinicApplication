#!/usr/bin/env python3
"""
Concurrency checks for rules that read state before deciding.

pgTAP runs in one session inside one transaction and cannot express a second
caller. This script opens real connections in parallel and asserts the outcome;
it exits non-zero if any check fails.

    python3 supabase/tests/concurrency/run_concurrency_checks.py

Each transaction writes and then sleeps before committing, so all of them are
inside the race window at once and an unguarded rule fails on every run:

    begin;
      update ...        -- the trigger reads and decides here
      select pg_sleep(1);
    commit;

With the per-clinic lock, the second transaction blocks inside the trigger
until the first commits, then re-reads under a fresh READ COMMITTED snapshot.

Fixtures live in a disposable clinic; teardown runs even when a check fails.
"""

from __future__ import annotations

import os
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass

def _psql_command() -> list[str]:
    """KLINIK_DB_URL if set, otherwise psql inside the local supabase_db_* container.

    The container name is discovered because `supabase start` names it after the
    project, which differs in CI.
    """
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
            sys.exit(
                "no running supabase_db_* container found. Start the stack with "
                "`supabase start`, or set KLINIK_DB_URL to a connection string."
            )
        container = found[0]
    return ["docker", "exec", "-i", container,
            "psql", "-U", "postgres", "-d", "postgres"]


PSQL = _psql_command()

# Deliberately outside every seeded range, so a leaked fixture is obvious.
CLINIC = "cfffffff-ffff-ffff-ffff-ffffffffff01"
USER_A = "afffffff-ffff-ffff-ffff-ffffffffff01"
USER_B = "afffffff-ffff-ffff-ffff-ffffffffff02"
PROFILE_A = "bfffffff-ffff-ffff-ffff-ffffffffff01"
PROFILE_B = "bfffffff-ffff-ffff-ffff-ffffffffff02"
PATIENT = "1fffffff-ffff-ffff-ffff-ffffffffff01"
FLOOR = "dfffffff-ffff-ffff-ffff-ffffffffff01"
ROOM = "efffffff-ffff-ffff-ffff-ffffffffff01"
PACKAGE = "2fffffff-ffff-ffff-ffff-ffffffffff01"
APPOINTMENT = "3fffffff-ffff-ffff-ffff-ffffffffff01"
NOTE = "4fffffff-ffff-ffff-ffff-ffffffffff01"
SECRET_NAME = f"clinic_sms_password:{CLINIC}"

PACKAGE_PRICE = 1000

HOLD = "select pg_sleep(1);"


@dataclass
class Result:
    code: int
    out: str
    err: str

    @property
    def ok(self) -> bool:
        return self.code == 0

    def failed_with(self, needle: str) -> bool:
        return not self.ok and needle in self.err


def psql(sql: str) -> Result:
    """Run SQL on its own connection."""
    proc = subprocess.run(
        PSQL + [
            "-v", "ON_ERROR_STOP=1", "-v", "VERBOSITY=verbose",
            "-q", "-t", "-A", "-F", "|",
        ],
        input=sql,
        capture_output=True,
        text=True,
    )
    return Result(proc.returncode, proc.stdout.strip(), proc.stderr.strip())


def as_user(auth_user: str, body: str) -> str:
    """A transaction that acts as one logged-in user and holds before committing."""
    return (
        "begin;\n"
        "set local role authenticated;\n"
        f"set local request.jwt.claims = '{{\"sub\":\"{auth_user}\",\"role\":\"authenticated\"}}';\n"
        f"{body}\n"
        f"{HOLD}\n"
        "commit;\n"
    )


def as_service_role(body: str) -> str:
    """A transaction that acts as the sender and holds before committing.

    The senders' functions and the sms_logs write are revoked from anon and
    authenticated.
    """
    return (
        "begin;\n"
        "set local role service_role;\n"
        f"{body}\n"
        f"{HOLD}\n"
        "commit;\n"
    )


def in_parallel(statements: list[str]) -> list[Result]:
    with ThreadPoolExecutor(max_workers=len(statements)) as pool:
        return list(pool.map(psql, statements))


# ---------------------------------------------------------------------------
# Fixtures
# ---------------------------------------------------------------------------

def setup() -> None:
    teardown()  # in case an earlier run died before its teardown
    result = psql(f"""
        insert into auth.users (id, instance_id, aud, role, email, created_at, updated_at)
        values
          ('{USER_A}', '00000000-0000-0000-0000-000000000000',
           'authenticated', 'authenticated', 'eszaman-a@klinik.test', now(), now()),
          ('{USER_B}', '00000000-0000-0000-0000-000000000000',
           'authenticated', 'authenticated', 'eszaman-b@klinik.test', now(), now());

        insert into public.clinics (id, name, timezone)
        values ('{CLINIC}', 'Eszamanlilik Test Kliniği', 'Europe/Istanbul');

        -- Two active admins, for the last-admin checks.
        insert into public.profiles (id, user_id, clinic_id, full_name, role, is_active)
        values
          ('{PROFILE_A}', '{USER_A}', '{CLINIC}', 'Yönetici A', 'admin', true),
          ('{PROFILE_B}', '{USER_B}', '{CLINIC}', 'Yönetici B', 'admin', true);

        insert into public.patients (id, clinic_id, full_name)
        values ('{PATIENT}', '{CLINIC}', 'Eszamanli Hasta');

        -- A room, so the cancellation and reminder scenarios can book an appointment.
        insert into public.floors (id, clinic_id, name)
        values ('{FLOOR}', '{CLINIC}', 'Kat 1');

        insert into public.rooms (id, clinic_id, floor_id, name, capacity)
        values ('{ROOM}', '{CLINIC}', '{FLOOR}', 'Salon 1', 1);
    """)
    if not result.ok:
        sys.exit(f"fixtures could not be created:\n{result.err}")


def teardown() -> None:
    """Remove the fixture clinic.

    profiles.clinic_id is ON DELETE RESTRICT, so profiles go before the clinic.
    Runs with triggers off (session_replication_role = replica), which is
    session-local, so a crashed run cannot leave auditing off for anyone else.
    """
    psql(f"""
        delete from vault.secrets where name = '{SECRET_NAME}';

        begin;
        set local session_replication_role = replica;

        -- Every table that references clinics, discovered rather than listed.
        -- Replica mode also disables FK checks and ON DELETE CASCADE, so order
        -- does not matter and each child is deleted explicitly.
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

        delete from auth.users where id in ('{USER_A}', '{USER_B}');
    """)


def reset_admins() -> None:
    """Put both fixtures back to active admins between scenarios.

    As service_role: profiles_restrict_self_update refuses a role change from
    the bare `postgres` connection. The result is asserted, since a scenario
    run as a therapist would fail for an unrelated reason.
    """
    result = psql(f"""
        begin;
        set local role service_role;
        update public.profiles set role = 'admin', is_active = true
        where clinic_id = '{CLINIC}';
        commit;
    """)
    if not result.ok:
        sys.exit(f"could not restore the admin fixtures:\n{result.err}")
    if active_admins() != 2:
        sys.exit(f"expected 2 active admins before the scenario, found {active_admins()}")


def active_admins() -> int:
    return int(psql(f"""
        select count(*) from public.profiles
        where clinic_id = '{CLINIC}' and role = 'admin' and is_active;
    """).out or -1)


# ---------------------------------------------------------------------------
# Checks
# ---------------------------------------------------------------------------

LAST_ADMIN = "Klinikte en az bir aktif yönetici kalmalı."


def check_r12_mutual_demotion() -> tuple[bool, str]:
    """Two admins demote each other at the same moment; one admin must remain."""
    reset_admins()
    results = in_parallel([
        as_user(USER_A, f"update public.profiles set role = 'therapist' where id = '{PROFILE_B}';"),
        as_user(USER_B, f"update public.profiles set role = 'therapist' where id = '{PROFILE_A}';"),
    ])

    remaining = active_admins()
    refused = [r for r in results if r.failed_with(LAST_ADMIN)]

    if remaining < 1:
        return False, f"clinic left with {remaining} active admins"
    if len(refused) != 1:
        other = [r.err.splitlines()[0] if r.err else "succeeded" for r in results]
        return False, f"expected exactly one refusal, got {len(refused)}: {other}"
    return True, f"one demotion refused, {remaining} admin(s) left"


def check_r12b_self_demotion() -> tuple[bool, str]:
    """Two admins demote themselves at the same moment, as the roles screen does."""
    reset_admins()
    results = in_parallel([
        as_user(USER_A, f"update public.profiles set role = 'therapist' where id = '{PROFILE_A}';"),
        as_user(USER_B, f"update public.profiles set role = 'therapist' where id = '{PROFILE_B}';"),
    ])

    remaining = active_admins()
    refused = [r for r in results if r.failed_with(LAST_ADMIN)]

    if remaining < 1:
        return False, f"clinic left with {remaining} active admins"
    if len(refused) != 1:
        other = [r.err.splitlines()[0] if r.err else "succeeded" for r in results]
        return False, f"expected exactly one refusal, got {len(refused)}: {other}"
    return True, f"one demotion refused, {remaining} admin(s) left"


def check_r10_export_numbers() -> tuple[bool, str]:
    """Five simultaneous exports of one patient must get distinct report numbers.

    The report number traces a printed sheet back to the audit row that
    authorised it.
    """
    reset_admins()
    psql(f"delete from public.audit_logs where clinic_id = '{CLINIC}' and action = 'export';")

    results = in_parallel([
        as_user(USER_A, f"select public.log_patient_export('{PATIENT}', false);")
        for _ in range(5)
    ])

    failures = [r for r in results if not r.ok]
    if failures:
        return False, f"{len(failures)} of 5 exports errored: {failures[0].err.splitlines()[0]}"

    numbers = [r.out.splitlines()[0] for r in results if r.out]
    distinct = sorted(set(numbers))
    if len(distinct) != 5:
        return False, f"5 exports produced {len(distinct)} distinct numbers: {sorted(numbers)}"

    sequences = psql(f"""
        select string_agg(distinct meta ->> 'sequence', ',' order by meta ->> 'sequence')
        from public.audit_logs
        where clinic_id = '{CLINIC}' and action = 'export';
    """).out
    if sequences != "1,2,3,4,5":
        return False, f"audit sequences are {sequences}, expected 1,2,3,4,5"
    return True, f"five distinct numbers: {', '.join(distinct)}"


def check_r13_first_sms_save() -> tuple[bool, str]:
    """Two devices save the SMS account for the first time.

    Unguarded, both find no Vault secret, both call vault.create_secret, and one
    hits the unique index `secrets_name_idx`.
    """
    reset_admins()
    psql(f"""
        delete from public.clinic_sms_settings where clinic_id = '{CLINIC}';
        delete from vault.secrets where name = '{SECRET_NAME}';
    """)

    results = in_parallel([
        as_user(USER_A,
                "select public.set_clinic_sms_credentials('netgsm','hesap_a','SifreA','KLINIK');"),
        as_user(USER_B,
                "select public.set_clinic_sms_credentials('netgsm','hesap_b','SifreB','KLINIK');"),
    ])

    failures = [r for r in results if not r.ok]
    if failures:
        return False, f"a save failed: {failures[0].err.splitlines()[0]}"

    secrets = int(psql(
        f"select count(*) from vault.secrets where name = '{SECRET_NAME}';").out or -1)
    if secrets != 1:
        return False, f"{secrets} Vault entries for one clinic, expected 1"

    # Last writer wins, and the stored username must match the stored password
    # rather than being a mix of the two calls.
    row = psql(f"""
        set local role service_role;
        select s.username || '/' || c.password
        from public.clinic_sms_settings s
        cross join public.clinic_sms_config('{CLINIC}') c
        where s.clinic_id = '{CLINIC}';
    """).out
    if row not in ("hesap_a/SifreA", "hesap_b/SifreB"):
        return False, f"credentials are inconsistent: {row}"
    return True, f"both saves succeeded, one Vault entry, stored {row.split('/')[0]}"


def _fresh_package() -> None:
    """One unpaid package of PACKAGE_PRICE, nothing paid against it yet."""
    psql(f"""
        begin;
        set local session_replication_role = replica;
        delete from public.payments where clinic_id = '{CLINIC}';
        delete from public.patient_packages where clinic_id = '{CLINIC}';
        commit;

        insert into public.patient_packages
          (id, clinic_id, patient_id, total_sessions, price)
        values ('{PACKAGE}', '{CLINIC}', '{PATIENT}', 10, {PACKAGE_PRICE});
    """)


def _paid_total() -> float:
    return float(psql(f"""
        select coalesce(sum(amount), 0) from public.payments
        where patient_package_id = '{PACKAGE}';
    """).out or -1)


def check_r8_payment_retry() -> tuple[bool, str]:
    """The same payment arriving twice, as a retry after a lost response does.

    Models the client's `mutations: { retry: 1 }`: both copies carry one
    idempotency key, and exactly one row may result.
    """
    _fresh_package()
    key = "5fffffff-ffff-ffff-ffff-ffffffffff01"
    payment = (
        "insert into public.payments "
        "(clinic_id, patient_package_id, amount, method, received_by, idempotency_key) "
        f"values ('{CLINIC}', '{PACKAGE}', 400, 'cash', '{PROFILE_A}', '{key}');"
    )
    results = in_parallel([as_user(USER_A, payment), as_user(USER_A, payment)])

    rows = int(psql(
        f"select count(*) from public.payments where patient_package_id = '{PACKAGE}';").out or -1)
    refused = [r for r in results if r.failed_with("23505")]

    if any(r.failed_with("42703") for r in results):
        return False, "payments has no idempotency_key column, so a retry is not caught at all"
    if rows != 1:
        return False, f"{rows} payment rows for one payment, {_paid_total():.0f} TL recorded"
    if len(refused) != 1:
        return False, f"expected one duplicate rejection, got {len(refused)}"
    return True, f"one row of {_paid_total():.0f} TL, the retry was rejected"


def check_r8b_concurrent_overpay() -> tuple[bool, str]:
    """Two partial payments that are each valid alone but together overpay.

    600 + 600 against a 1.000 TL package. Without the lock each reads a total
    that does not include the other.
    """
    _fresh_package()
    payment = (
        "insert into public.payments "
        "(clinic_id, patient_package_id, amount, method, received_by) "
        f"values ('{CLINIC}', '{PACKAGE}', 600, 'cash', '{PROFILE_A}');"
    )
    results = in_parallel([as_user(USER_A, payment), as_user(USER_A, payment)])

    total = _paid_total()
    refused = [r for r in results if r.failed_with("Ödeme paket tutarını aşıyor")]

    if total > PACKAGE_PRICE:
        return False, f"{total:.0f} TL paid against a {PACKAGE_PRICE} TL package"
    if len(refused) != 1:
        return False, f"expected one refusal, got {len(refused)}"
    return True, f"{total:.0f} TL of {PACKAGE_PRICE} TL accepted, the second was refused"


def check_r15_cancel_vs_finalize() -> tuple[bool, str]:
    """Reception cancels while the therapist finalises the note.

    Either outcome is acceptable if self-consistent; a cancelled appointment
    must never consume a session.
    """
    _fresh_package()
    psql(f"""
        begin;
        set local session_replication_role = replica;
        delete from public.session_notes where clinic_id = '{CLINIC}';
        delete from public.appointments where clinic_id = '{CLINIC}';
        commit;

        insert into public.appointments
          (id, clinic_id, patient_id, therapist_id, room_id, starts_at, ends_at, status)
        values ('{APPOINTMENT}', '{CLINIC}', '{PATIENT}', '{PROFILE_B}', '{ROOM}',
                now() - interval '2 hours', now() - interval '1 hour', 'planned');

        insert into public.session_notes
          (id, clinic_id, appointment_id, patient_id, author_id, subjective, status)
        values ('{NOTE}', '{CLINIC}', '{APPOINTMENT}', '{PATIENT}', '{PROFILE_B}',
                'Hasta geldi', 'draft');
    """)

    in_parallel([
        as_user(USER_A,
                f"update public.appointments set status = 'cancelled', "
                f"cancelled_reason = 'Hasta aradi' where id = '{APPOINTMENT}';"),
        as_user(USER_B,
                f"update public.session_notes set status = 'final', finalized_at = now() "
                f"where id = '{NOTE}';"),
    ])

    state = psql(f"""
        select a.status, n.status, pp.used_sessions
        from public.appointments a
        join public.session_notes n on n.appointment_id = a.id
        join public.patient_packages pp on pp.id = '{PACKAGE}'
        where a.id = '{APPOINTMENT}';
    """).out
    appointment_status, note_status, used = (state.split("|") + ["", "", ""])[:3]

    if appointment_status == "cancelled" and used != "0":
        return False, (
            f"appointment cancelled but {used} session(s) deducted "
            f"(note is {note_status})"
        )
    if appointment_status == "cancelled" and note_status == "final":
        return False, "appointment cancelled and its note still finalised"
    if appointment_status == "completed" and used != "1":
        return False, f"note finalised but {used} session(s) deducted, expected 1"
    return True, (
        f"appointment {appointment_status}, note {note_status}, "
        f"{used} session(s) deducted"
    )


def check_r19_reminder_claim() -> tuple[bool, str]:
    """Two reminder runs reach the same appointment at once.

    The claim is the log row, written as 'pending' before the provider call, so
    a second run cannot text (and bill) twice. This races the claim itself; the
    edge function's call order is not exercised here.
    """
    _fresh_package()
    psql(f"""
        begin;
        set local session_replication_role = replica;
        delete from public.sms_logs where clinic_id = '{CLINIC}';
        delete from public.appointments where clinic_id = '{CLINIC}';
        commit;

        insert into public.appointments
          (id, clinic_id, patient_id, therapist_id, room_id, starts_at, ends_at)
        values ('{APPOINTMENT}', '{CLINIC}', '{PATIENT}', '{PROFILE_B}', '{ROOM}',
                now() + interval '1 day', now() + interval '1 day 1 hour');
    """)

    claim = (
        "insert into public.sms_logs "
        "(clinic_id, appointment_id, patient_id, phone_masked, kind, message, status, provider) "
        f"values ('{CLINIC}', '{APPOINTMENT}', '{PATIENT}', '0532 *** ** 01', "
        "'reminder', 'Yarin saat 10:00', 'pending', 'netgsm');"
    )
    results = in_parallel([
        as_service_role(claim),
        as_service_role(claim),
    ])

    rows = int(psql(f"""
        select count(*) from public.sms_logs
        where appointment_id = '{APPOINTMENT}' and kind = 'reminder';
    """).out or -1)
    pending = int(psql(f"""
        select count(*) from public.sms_logs
        where appointment_id = '{APPOINTMENT}' and kind = 'reminder' and status = 'pending';
    """).out or -1)
    refused = [r for r in results if r.failed_with("23505")]

    if any(r.failed_with("23514") for r in results):
        return False, (
            "sms_logs has no 'pending' status, so there is nothing to claim with: "
            "the sender can only log after the provider has already been paid"
        )
    if rows != 1:
        return False, f"{rows} claims for one appointment — that many messages would go out"
    if pending != 1:
        return False, f"the claim is not pending ({pending} pending rows); it was not taken first"
    if len(refused) != 1:
        return False, f"expected one collision, got {len(refused)}"
    return True, "one run holds the appointment as pending, the other is refused before sending"


def check_r18_push_claim() -> tuple[bool, str]:
    """Two push senders drain the queue at once.

    Reading and claiming are one statement with `for update skip locked`, so
    the two runs must come back with disjoint sets.
    """
    fixture = psql(f"""
        begin;
        set local session_replication_role = replica;
        delete from public.notifications where clinic_id = '{CLINIC}';
        commit;

        insert into public.notifications
          (clinic_id, recipient_id, type, title, body, deep_link)
        select '{CLINIC}', '{PROFILE_B}', 'appointment_assigned',
               'Yeni randevu', 'govde ' || g, '/(tabs)/calendar'
        from generate_series(1, 20) g;

        -- Release claims left by an earlier run (a claim lasts five minutes),
        -- or the expected totals below are wrong. Only unpushed rows change.
        -- As service_role: notifications_restrict_update lets other callers
        -- change only read_at.
        begin;
        set local role service_role;
        update public.notifications set claimed_at = null where pushed_at is null;
        commit;
    """)
    if not fixture.ok:
        return False, f"fixture failed: {fixture.err.splitlines()[0]}"

    mine = int(psql(f"""
        select count(*) from public.notifications
        where clinic_id = '{CLINIC}' and pushed_at is null;
    """).out or -1)
    if mine != 20:
        return False, f"fixture wrong: {mine} queued notifications, expected 20"

    # The queue spans all clinics, so seed notifications are in it too. This
    # must mirror the function's eligibility test exactly, claimed_at included.
    queued = int(psql("""
        select count(*) from public.notifications
        where pushed_at is null
          and (claimed_at is null or claimed_at < now() - interval '5 minutes')
          and created_at > now() - interval '1 day';
    """).out or -1)

    limit = 20
    results = in_parallel([
        as_service_role(f"select id from public.pending_push_notifications({limit});"),
        as_service_role(f"select id from public.pending_push_notifications({limit});"),
    ])

    sets = []
    for r in results:
        if not r.ok:
            return False, f"a run errored: {r.err.splitlines()[0]}"
        sets.append({line for line in r.out.splitlines() if line.count("-") == 4})

    overlap = sets[0] & sets[1]
    union = len(sets[0] | sets[1])
    expected = min(2 * limit, queued)

    if overlap:
        return False, (
            f"{len(overlap)} notifications handed to both runs — "
            f"each of those would buzz a phone twice"
        )
    if not sets[0] or not sets[1]:
        return False, (
            "one run came back empty, so disjointness proves nothing; "
            f"queue held {queued}"
        )
    if union != expected:
        return False, (
            f"the two runs took {union} of a {queued}-row queue, expected {expected}"
        )
    return True, (
        f"disjoint: {len(sets[0])} + {len(sets[1])} taken from a {queued}-row queue, "
        "nothing twice"
    )


CHECKS = [
    ("two admins demote each other", check_r12_mutual_demotion),
    ("two admins demote themselves", check_r12b_self_demotion),
    ("five simultaneous PDF exports", check_r10_export_numbers),
    ("two first-time SMS account saves", check_r13_first_sms_save),
    ("the same payment retried", check_r8_payment_retry),
    ("two partial payments that overpay", check_r8b_concurrent_overpay),
    ("cancel while the note is finalised", check_r15_cancel_vs_finalize),
    ("two reminder runs, one appointment", check_r19_reminder_claim),
    ("two push senders drain the queue", check_r18_push_claim),
]


def main() -> int:
    probe = psql("select 1;")
    if not probe.ok:
        how = " ".join(PSQL[:4])
        sys.exit(f"cannot reach the database via {how}:\n{probe.err}")

    print("Concurrency checks — each scenario runs its requests simultaneously\n")
    setup()
    failed = 0
    try:
        for label, check in CHECKS:
            try:
                passed, detail = check()
            except Exception as exc:  # a broken check must not hide the others
                passed, detail = False, f"check raised {exc!r}"
            print(f"  {'ok  ' if passed else 'FAIL'}  {label}\n          {detail}")
            if not passed:
                failed += 1
    finally:
        teardown()

    total = len(CHECKS)
    print(f"\n{total - failed}/{total} passed")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
