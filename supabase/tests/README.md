# Database tests (pgTAP)

```bash
npm run db:test      # supabase test db
```

| File                         | Coverage                                                                                                                |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `00_seed_freshness_test.sql` | Whether the seed still has today's appointments. Sorts first so a stale database says so before anything else fails.    |
| `rls_test.sql`               | Role-based access: what admin / receptionist / therapist can and cannot see; audit log immutability; overlap constraint |
| `business_rules_test.sql`    | Package decrement, appointment completion, overtime generation, read auditing, recurring appointment series             |
| `function_grants_test.sql`   | Which `security definer` functions an unauthenticated or logged-in caller may execute, against an explicit allowlist    |
| `notifications_test.sql`     | The notification catalogue, that no push can carry a patient's name, preferences, and the push queue                    |
| `sms_reminders_test.sql`     | The reminder privacy rule, quotas and opt-out, delivery reports, and the clinic's own SMS account                       |
| `team_management_test.sql`   | Invitation, roles, deactivation, and the rule that a clinic always keeps an admin                                       |
| `team_and_settings_test.sql` | The weekly figures behind the therapist chart, overtime approval, and admin-only settings writes                        |
| `timeline_export_test.sql`   | Patient timeline, measurements, and report export numbering                                                             |

Each file opens with `begin` and closes with `rollback`, so the tests never
permanently modify the seed data.

Two directories here are deliberately not pgTAP, because one session inside
one transaction against twenty seeded patients cannot see what they look for:

| Directory      | What it measures that pgTAP cannot                                                                                |
| -------------- | ----------------------------------------------------------------------------------------------------------------- |
| `concurrency/` | Rules that read state before deciding, which hold for one caller and fail for two. Runs in CI.                    |
| `benchmark/`   | What RLS costs at the scale of a real clinic, and that a policy rewrite did not change who can see what. By hand. |

Role behaviour is measured by impersonating the user's JWT:

```sql
set local role authenticated;
set local request.jwt.claims = '{"sub":"<auth.users.id>","role":"authenticated"}';
```

**Note:** when RLS blocks a SELECT or UPDATE it does not raise an error, it
filters rows. So "cannot see" tests assert an empty result and "cannot change"
tests assert an unchanged value; only an INSERT violation raises.

Access control is a non-negotiable requirement, so these tests run on every
pull request in CI.
