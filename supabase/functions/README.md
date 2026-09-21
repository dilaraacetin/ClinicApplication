# Edge Functions

Filled in during **phase 4**.

- `send-reminders` — runs every evening at 18:00 and sends reminders for the
  next day's appointments through a Turkish SMS provider. The message **never**
  contains a diagnosis, note or therapist name; only the date, time and clinic
  name.

Delivery results are written to the `sms_logs` table with the phone number
masked.
