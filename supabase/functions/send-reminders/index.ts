/**
 * send-reminders — texts tomorrow's patients their appointment time.
 *
 * Run every evening at 18:00 local time (supabase/cron/send-reminders.sh).
 *
 * The message contains a name, a time and the clinic name and nothing else.
 * That is not a convention this file has to remember: `get_reminder_targets`
 * returns only those fields, so there is no diagnosis or note here to leak.
 *
 * Invoke:
 *   POST /functions/v1/send-reminders
 *   Authorization: Bearer <service role key>
 *   { "date": "2026-09-23" }   // optional, defaults to tomorrow
 */
import { createClient } from 'jsr:@supabase/supabase-js@2';
import { buildReminder, createProvider, normalisePhone } from '../_shared/sms.ts';

type ReminderTarget = {
  appointment_id: string;
  clinic_id: string;
  clinic_name: string;
  patient_id: string;
  patient_name: string;
  phone: string;
  phone_masked: string;
  starts_at: string;
  local_time: string;
};

function env(name: string): string | undefined {
  const value = Deno.env.get(name);
  return value && value.length > 0 ? value : undefined;
}

/** Tomorrow in the clinic's timezone, not the server's. */
function tomorrowIn(timeZone: string): string {
  const now = new Date(Date.now() + 24 * 60 * 60 * 1000);
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

Deno.serve(async (request) => {
  if (request.method !== 'POST') {
    return Response.json({ error: 'POST bekleniyor.' }, { status: 405 });
  }

  const supabaseUrl = env('SUPABASE_URL');
  const serviceRoleKey = env('SUPABASE_SERVICE_ROLE_KEY');
  if (!supabaseUrl || !serviceRoleKey) {
    return Response.json({ error: 'Sunucu yapılandırması eksik.' }, { status: 500 });
  }

  // The caller must present the service role key. `get_reminder_targets` is
  // granted to service_role alone, so a user token gets nothing anyway — this
  // just fails early with a clear answer.
  const authorization = request.headers.get('Authorization') ?? '';
  if (authorization !== `Bearer ${serviceRoleKey}`) {
    return Response.json({ error: 'Yetkisiz.' }, { status: 401 });
  }

  const timeZone = env('CLINIC_TIMEZONE') ?? 'Europe/Istanbul';

  let targetDate = tomorrowIn(timeZone);
  try {
    const body = await request.json();
    if (typeof body?.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.date)) {
      targetDate = body.date;
    }
  } catch {
    // An empty body is the normal case for the cron job.
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false },
  });

  const { data, error } = await supabase.rpc('get_reminder_targets', { p_date: targetDate });
  if (error) {
    console.error('get_reminder_targets failed:', error.message);
    return Response.json({ error: 'Hatırlatma listesi alınamadı.' }, { status: 500 });
  }

  const targets = (data ?? []) as ReminderTarget[];
  const provider = createProvider({
    provider: env('SMS_PROVIDER') ?? 'dry-run',
    apiUrl: env('SMS_API_URL'),
    username: env('SMS_USERNAME'),
    password: env('SMS_PASSWORD'),
    sender: env('SMS_SENDER'),
  });

  let sent = 0;
  let failed = 0;

  for (const target of targets) {
    const message = buildReminder({
      patientName: target.patient_name,
      time: target.local_time,
      clinicName: target.clinic_name,
    });

    const result = await provider.send({
      phone: normalisePhone(target.phone),
      text: message,
    });

    // Logged with the number masked: the log is a record that a reminder went
    // out, not a copy of the patient's contact details. The mask comes from
    // the database so there is only one definition of it.
    const { error: logError } = await supabase.from('sms_logs').insert({
      clinic_id: target.clinic_id,
      appointment_id: target.appointment_id,
      patient_id: target.patient_id,
      phone_masked: target.phone_masked,
      message,
      status: result.ok ? 'sent' : 'failed',
      provider: provider.name,
      provider_message_id: result.ok ? result.providerMessageId : null,
      error: result.ok ? null : result.error,
    });

    if (logError) {
      // A unique-index clash means another run already texted this appointment.
      console.warn(`sms_logs insert skipped for ${target.appointment_id}: ${logError.message}`);
    }

    if (result.ok) sent += 1;
    else failed += 1;
  }

  // Patient names never reach the function's own logs.
  console.log(`send-reminders ${targetDate}: ${sent} sent, ${failed} failed`);

  return Response.json({ date: targetDate, total: targets.length, sent, failed });
});
