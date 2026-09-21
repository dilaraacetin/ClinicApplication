# Seed data

Sample data for the development environment, applied in file-name order during
`supabase db reset`.

| File                            | Contents                                                                                             |
| ------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `01_clinic_and_team.sql`        | Clinic, 2 floors / 5 rooms, 4 therapists + admin + receptionist, work schedules, package definitions |
| `02_patients_and_packages.sql`  | 20 patients, purchased packages, payments                                                            |
| `03_appointments_and_notes.sql` | 18 appointments spread across today, SOAP notes, 2 pending overtime records                          |

The data matches the design mockups — for example Ayşe Yılmaz / lumbar disc
herniation / 4-of-10 package / −₺1.200 debt. Every state the screens can show
is represented: 7 patients in debt, 5 with a package running out, 1 with an
exhausted package, 1 cancelled appointment, 1 note signed by a substitute
therapist and 1 draft note.

Patient names, phone numbers and diagnoses are deliberately kept in Turkish:
they are fictional stand-ins for what the clinic will actually enter.

## Development credentials

Every account uses the password `Klinik2026!`:

| Email                    | Person        | Role                  |
| ------------------------ | ------------- | --------------------- |
| `yonetici@klinik.test`   | Selma Uçar    | admin                 |
| `emre@klinik.test`       | Emre Kaya     | therapist             |
| `zeynep@klinik.test`     | Zeynep Arslan | therapist             |
| `deniz@klinik.test`      | Deniz Öztürk  | therapist             |
| `ayse.tan@klinik.test`   | Ayşe Tan      | therapist (part-time) |
| `resepsiyon@klinik.test` | Merve Şahin   | receptionist          |

The seed is only ever run in local development, never against production.
