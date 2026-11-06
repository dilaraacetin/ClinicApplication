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
SECRET_NAME = f"clinic_sms_password:{CLINIC}"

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
        delete from public.clinic_sms_settings where clinic_id = '{CLINIC}';
        delete from public.profiles where clinic_id = '{CLINIC}';
        delete from public.patients where clinic_id = '{CLINIC}';
        begin;
        set local session_replication_role = replica;
        delete from public.audit_logs where clinic_id = '{CLINIC}';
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


CHECKS = [
    ("R12  B1  two admins demote each other", check_r12_mutual_demotion),
    ("R12b B1  two admins demote themselves", check_r12b_self_demotion),
    ("R10  B10 five simultaneous PDF exports", check_r10_export_numbers),
    ("R13  B11 two first-time SMS account saves", check_r13_first_sms_save),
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
