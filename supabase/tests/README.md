# Database tests (pgTAP)

```bash
npm run db:test      # supabase test db
```

| File                      | Coverage                                                                                                                |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `rls_test.sql`            | Role-based access: what admin / receptionist / therapist can and cannot see; audit log immutability; overlap constraint |
| `business_rules_test.sql` | Package decrement, appointment completion, overtime generation, read auditing, recurring appointment series             |

Each file opens with `begin` and closes with `rollback`, so the tests never
permanently modify the seed data.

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
