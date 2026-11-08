#!/usr/bin/env python3
"""
Concurrency checks — the half of the suite pgTAP cannot reach.

pgTAP runs in one session inside one transaction, so it can prove that a rule
holds for one caller and nothing more. Findings B1, B10 and B11 in
docs/test-raporu-2026-10-02.md were all rules that held for one caller and
failed for two: each request read the state, decided it was allowed, and
committed without ever seeing the other. Every one of them passed the whole
pgTAP suite while broken.

This script opens real connections in parallel and asserts the outcome.

    python3 supabase/tests/concurrency/run_concurrency_checks.py

It exits non-zero if any check fails, so it can be wired into CI next to
`supabase test db`.

HOW THE RACE IS MADE DETERMINISTIC

Firing two connections at once and hoping they overlap gives a test that
passes by luck. Instead each transaction does its write and then sleeps
before committing:

    begin;
      update ...        -- the trigger reads and decides HERE
      select pg_sleep(1);
    commit;

That holds every transaction inside the dangerous window at the same time, so
an unguarded rule fails on every run rather than one run in eight. With the
per-clinic lock in place, the second transaction blocks inside the trigger
until the first commits, then re-reads under a fresh READ COMMITTED snapshot
and refuses correctly.

The fixtures are a disposable clinic of this script's own, so nothing here
touches the seed data or the rows the pgTAP suite asserts against. Teardown
runs even when a check fails.
"""

from __future__ import annotations

import os
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass

def _psql_command() -> list[str]:
    """How to reach the database here.

    KLINIK_DB_URL wins if it is set. Otherwise the local Supabase container is
    found by name, because `psql` is not installed on a typical development
    machine and the container always is. The name is discovered rather than
    hardcoded so that this runs unchanged in CI, where `supabase start` names
    the container after whatever the project is called there.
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

    The two senders are service_role: get_reminder_targets,
    pending_push_notifications and the sms_logs write are all revoked from
    anon and authenticated.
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

        -- Two active admins: the state finding B1 is about.
        insert into public.profiles (id, user_id, clinic_id, full_name, role, is_active)
        values
          ('{PROFILE_A}', '{USER_A}', '{CLINIC}', 'Yönetici A', 'admin', true),
          ('{PROFILE_B}', '{USER_B}', '{CLINIC}', 'Yönetici B', 'admin', true);

        insert into public.patients (id, clinic_id, full_name)
        values ('{PATIENT}', '{CLINIC}', 'Eszamanli Hasta');

        -- A room, so the payment and cancellation scenarios have an
        -- appointment to hang a session note on.
        insert into public.floors (id, clinic_id, name)
        values ('{FLOOR}', '{CLINIC}', 'Kat 1');

        insert into public.rooms (id, clinic_id, floor_id, name, capacity)
        values ('{ROOM}', '{CLINIC}', '{FLOOR}', 'Salon 1', 1);
    """)
    if not result.ok:
        sys.exit(f"fixtures could not be created:\n{result.err}")


def teardown() -> None:
    """Remove the fixture clinic.

    Two things make this less obvious than it looks:

    * profiles.clinic_id is ON DELETE RESTRICT, so the profiles have to go
      before the clinic.

    * A clinic cannot be deleted at all while its audit trigger is live. The
      trigger writes an audit row FOR the delete, that row carries the
      clinic_id, and audit_logs.clinic_id references clinics — so the delete
      fails on its own audit entry. Nothing in the app deletes a clinic, so
      this is only a fixture problem today. It stops being one the moment
      tenant offboarding is needed, which KVKK erasure requests can force, and
      it is noted in the findings review rather than worked around in the
      schema here.

      session_replication_role is session-local, so a crashed run cannot leave
      auditing switched off for anyone else.
    """
    psql(f"""
        delete from vault.secrets where name = '{SECRET_NAME}';

        begin;
        set local session_replication_role = replica;

        -- Every table that references clinics, discovered rather than listed,
        -- so a scenario added later cannot leave a row behind. Ordering does
        -- not matter here: replica mode switches off foreign key checks along
        -- with the triggers, which is also why each child has to be deleted
        -- explicitly — ON DELETE CASCADE does not fire either.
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

    As service_role, because profiles_restrict_self_update refuses a role
    change from any caller that is neither service_role nor an admin — and the
    bare `postgres` connection is neither. Getting that wrong is silent: the
    scenario then runs as a therapist and fails for an unrelated reason, so the
    result is asserted rather than assumed.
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
    """B1 · two admins demote each other at the same moment.

    Before the fix: 13 of 15 attempts left the clinic with zero admins.
    """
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
    """B1 · two admins demote themselves at the same moment.

    Before the fix: 15 of 15 attempts left the clinic with zero admins. This is
    the likelier of the two in practice — it is what the roles screen does.
    """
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
    """B10 · five simultaneous exports of one patient.

    The report number is how a printed sheet is traced back to the audit row
    that authorised it. Before the fix, 11 of 15 attempts gave all five
    exports the number -R01.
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
    """B11 · two devices saving the SMS account for the first time.

    Before the fix, both found no Vault secret, both called
    vault.create_secret, and 13 of 15 attempts showed one admin a raw
    `duplicate key value violates unique constraint "secrets_name_idx"`.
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
    """B7a · the same payment arriving twice, as a dropped-response retry does.

    This is not a double tap — the button disables itself while the write is in
    flight. It is `mutations: { retry: 1 }` in the mobile client: the INSERT
    lands, the response is lost, and the retry sends the identical write again.

    The check sends both copies carrying one idempotency key, which is what the
    client now does. Against the unfixed schema it fails because the column it
    relies on does not exist yet — the protection being absent is the finding.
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
    """B7b · two partial payments that are each valid alone.

    600 + 600 against a 1.000 TL package. Either one is fine; together they
    overpay. Without the lock each reads a total that does not include the
    other and both are accepted, leaving the patient 200 TL in credit on a
    package they have not finished.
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
    """B8 · reception cancels while the therapist finalises the note.

    What a patient phoning from the car park causes. Before the fix the result
    was the same on all 15 attempts: appointment cancelled, note final, and one
    session gone from a package the patient paid for.

    Either outcome is acceptable as long as it is self-consistent. What must
    never happen is a cancelled appointment that also consumed a session.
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
    """B5 · two reminder runs reaching the same appointment at once.

    The sender used to call the provider first and write the log row second,
    so the unique index refused only the second LOG. The report measured the
    consequence: 5 appointments, 10 messages to the provider, 5 log rows — the
    patient texted twice and the clinic billed twice.

    The claim is the log row, written as 'pending' BEFORE the provider call.
    This check races the claim itself, which is the part that has to be atomic;
    whether the edge function then calls the provider is ordinary sequential
    code once the claim is held.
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
    """B6 · two push senders draining the queue at once.

    pending_push_notifications was a plain select and pushed_at was written
    only after the push had gone out, so both runs read the same rows: in the
    report, both got all 20 of the same notifications on all 5 attempts.

    Reading and claiming are now one statement with `for update skip locked`,
    so the two runs must come back with disjoint sets.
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

        -- Release claims an earlier run of this script left behind. A claim
        -- lasts five minutes, so without this the queue starts in a different
        -- state on a second run inside that window and the arithmetic below
        -- stops meaning anything. Only unpushed rows are touched; a
        -- notification that really was pushed stays pushed.
        --
        -- As service_role, because notifications_restrict_update now names
        -- what may change (read_at, and nothing else) rather than what may
        -- not, and claimed_at is deliberately on the wrong side of that line.
        -- A bare postgres connection is refused here, just like a recipient.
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

    # The queue is not scoped to a clinic — the senders drain it for the whole
    # installation — so the seed's own unpushed notifications are in it too.
    # This has to mirror the function's own eligibility test exactly, claimed_at
    # included, or the expected total is wrong.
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
    ("R12  B1  two admins demote each other", check_r12_mutual_demotion),
    ("R12b B1  two admins demote themselves", check_r12b_self_demotion),
    ("R10  B10 five simultaneous PDF exports", check_r10_export_numbers),
    ("R13  B11 two first-time SMS account saves", check_r13_first_sms_save),
    ("R8   B7a the same payment retried", check_r8_payment_retry),
    ("R8b  B7b two partial payments that overpay", check_r8b_concurrent_overpay),
    ("R15  B8  cancel while the note is finalised", check_r15_cancel_vs_finalize),
    ("R19  B5  two reminder runs, one appointment", check_r19_reminder_claim),
    ("R18  B6  two push senders drain the queue", check_r18_push_claim),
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
