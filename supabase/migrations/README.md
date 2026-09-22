# Migrations

Ordered SQL migration files. The schema, RLS policies and triggers are defined
here (design: `docs/01-BACKEND.md`).

| File                                            | Contents                                                                                    |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------- |
| `…120000_extensions_and_helpers`                | Extensions (pgcrypto, btree_gist, pg_trgm), `set_updated_at()`, at-rest encryption decision |
| `…120100_clinics_profiles`                      | Clinics, profiles, RLS helper functions                                                     |
| `…120200_floors_rooms`                          | Floor and room structure, `room_labels` view (`K2·S3`)                                      |
| `…120300_patients`                              | Patients, trigram indexes for patient search                                                |
| `…120400_packages_payments`                     | Package definitions, purchased packages, payments, `patient_balances` view                  |
| `…120500_appointments`                          | Appointments, room and therapist overlap constraints                                        |
| `…120600_session_notes`                         | SOAP notes, amendments, package-decrement and immutability triggers                         |
| `…120700_work_schedules_overtime`               | Work schedules, overtime generation and approval stamp                                      |
| `…120800_audit_logs`                            | Audit log table, write triggers, `log_patient_access`                                       |
| `…120900_rls_policies`                          | Every RLS policy, each with its rationale                                                   |
| `…121000_rpc`                                   | `get_day_summary`, `get_team_overview`, `create_appointment_series`, `approve_overtime`     |
| `…121100_realtime`                              | Realtime publication (appointments, session_notes)                                          |
| `…140000_restrict_therapist_patient_assignment` | Stops a therapist self-granting patient access via appointments; audits appointment writes  |
| `…140100_restrict_patient_column_updates`       | Limits a therapist to a patient's clinical columns                                          |
| `…140200_room_capacity_aware_booking`           | Replaces the room overlap constraint with a capacity-aware check                            |
| `…140300_log_patient_access_requires_access`    | The read-audit RPC verifies access before logging                                           |
| `…140400_overtime_across_midnight`              | Overtime is anchored on the session start, so past-midnight sessions count                  |

## Rules

- File name: `<UTCtimestamp>_<short_description>.sql` — `20260921120000_create_clinics.sql`.
- Existing migrations are never edited; corrections go into a new file.
- RLS is enabled on every table, and each policy is preceded by a comment
  explaining its rationale.
- After a schema change, regenerate the mobile types: `npm run db:types`.
- Verify the change with `npm run db:test` (see `supabase/tests/`).
