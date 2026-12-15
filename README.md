<div align="center">

<img src="apps/mobile/assets/images/icon.png" width="96" alt="KlinikApp icon" />

# KlinikApp

**Patient management for physiotherapy & reformer pilates clinics.**
Appointments, session notes, packages, payments and team hours — in one app.

![Expo](https://img.shields.io/badge/Expo-58-000?logo=expo)
![React Native](https://img.shields.io/badge/React_Native-TypeScript-2A9D8F?logo=react)
![Supabase](https://img.shields.io/badge/Supabase-self--hosted-3ECF8E?logo=supabase)
![KVKK](https://img.shields.io/badge/data-stored_in_Türkiye-E76F51)

<br/>

<img src="screenshots/dashboard.png" width="240" alt="Dashboard" />
&nbsp;&nbsp;
<img src="screenshots/patient-detail.png" width="240" alt="Patient detail" />
&nbsp;&nbsp;
<img src="screenshots/timeline.png" width="240" alt="Progress timeline" />

</div>

## Why KlinikApp

- **One screen for the whole day** — live room status, today's sessions and who is working right now.
- **Room-aware calendar** — every session has a floor and room (`K2·S3`); double bookings are blocked.
- **Packages that count themselves** — saving a session note uses up one session from the patient's package.
- **Signed clinical notes** — SOAP notes carry the author's signature and can only be amended, never deleted.
- **Private by design** — role-based access is enforced in the database, every access is logged, and all data stays in Türkiye.

## How to use it

### 1. Sign in

Each staff member signs in with their own account. After the first sign-in, a
short PIN unlocks the app.

| Role         | Sees                                                   |
| ------------ | ------------------------------------------------------ |
| Admin        | Everything, including team hours, reports and settings |
| Therapist    | Their own schedule and patients                        |
| Receptionist | Appointments, patient list and payments                |

### 2. Book an appointment

Tap **Yeni randevu**, pick the patient, therapist, room and time. The calendar
updates live on every device.

<p align="center">
  <img src="screenshots/calendar.png" width="240" alt="Calendar by room" />
</p>

### 3. Write the session note

After the session, open the appointment and fill in the SOAP form. Saving it
signs the note and deducts one session from the patient's package.

<p align="center">
  <img src="screenshots/session-note.png" width="240" alt="SOAP session note" />
</p>

Track progress over time on the patient's timeline and export it as a PDF report.

### 4. Take payments

Sell a package and record full or partial payments. Patients with debt or a
package about to run out are flagged in the patient list.

### 5. Manage the team (admin)

See each therapist's planned vs. actual hours, approve overtime, and follow
revenue in the reports.

<p align="center">
  <img src="screenshots/team.png" width="240" alt="Team & hours" />
  &nbsp;&nbsp;
  <img src="screenshots/reports.png" width="240" alt="Reports" />
</p>

Patients also get SMS reminders before their appointments — date and time
only, never any health information.

## Quick start

```bash
npm install
npm run db:start                              # local Supabase
cp apps/mobile/.env.example apps/mobile/.env  # paste the URL + anon key
npm run mobile                                # open in Expo Go or a simulator
```

Try it with the demo admin account `yonetici@klinik.test` / `Klinik2026!`.

Setup, builds and deployment are covered in [DEVELOPMENT.md](DEVELOPMENT.md).

## Built with

React Native · Expo Router · TypeScript · TanStack Query · Supabase (PostgreSQL, Auth, Realtime, Edge Functions)
