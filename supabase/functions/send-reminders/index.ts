/**
 * send-reminders — the clinic's outgoing SMS.
 *
 * Two jobs, because they are the same job with a different list and a
 * different sentence:
 *
 *   reminders      tomorrow's patients, their appointment time. 18:00 daily,
 *                  with one retry an hour later.
 *   cancellations  appointments called off AFTER their reminder went out, so
 *                  the patient does not travel to a clinic expecting nobody.
 *                  Every quarter of an hour.
 *
 * Neither message can carry a health fact. That is not a convention this file
 * has to remember: the database functions return only the fields a message may
 * contain, so there is no diagnosis or note here to leak.
 *
 * Invoke:
 *   POST /functions/v1/send-reminders
 *   Authorization: Bearer <service role key>
 *   {}                              // tomorrow's reminders
 *   { "date": "2026-09-23" }        // a particular day's reminders
 *   { "mode": "cancellations" }     // the cancellation queue
 */
import { createClient, type SupabaseClient } from 'jsr:@supabase/supabase-js@2';
import {
  buildCancellation,
  buildReminder,
  createProvider,
  isMobileNumber,
  normalisePhone,
  type SmsConfig,
  type SmsProvider,
} from '../_shared/sms.ts';

type QuotaRow = {
  clinic_name: string;
  eligible: number;
  allowed: number;
  withheld: number;
  used_today: number;
  daily_limit: number;
  used_month: number;
  monthly_limit: number;
};

type SmsMode = 'reminders' | 'cancellations' | 'delivery-reports';

/**
 * Which account a clinic's messages go out through.
 *
 * Model A is the default: one central account, billed to the subscription.
 * Model B is a clinic that entered its own credentials in Settings, and from
 * then on its own account is used — so the provider is resolved per clinic
 * rather than once per run, and the result is cached for the length of it.
 *
 * The decryption happens in `clinic_sms_config`, which only the service role
 * may call; the password never passes through the app.
 */
function providerResolver(supabase: SupabaseClient, fallback: SmsConfig) {
  const cache = new Map<string, SmsProvider>();

  return async function providerFor(clinicId: string): Promise<SmsProvider> {
    const cached = cache.get(clinicId);
    if (cached) return cached;

    const { data } = await supabase.rpc('clinic_sms_config', { p_clinic: clinicId });
    const own = (data ?? [])[0] as
      { provider: string; username: string; password: string; sender: string } | undefined;

    const provider = createProvider(
      own
        ? {
            provider: own.provider,
            username: own.username,
            password: own.password,
            sender: own.sender,
            apiUrl: fallback.apiUrl,
            reportUrl: fallback.reportUrl,
          }
        : fallback,
    );

    cache.set(clinicId, provider);
    return provider;
  };
}

type PendingReport = {
  id: number;
  clinic_id: string;
  provider: string;
  provider_message_id: string;
};

type SmsTarget = {
  appointment_id: string;
  clinic_id: string;
  clinic_name: string;
  clinic_timezone: string;
  patient_id: string;
  patient_name: string;
  phone: string;
  phone_masked: string;
  starts_at: string;
  local_time: string;
};

/**
 * The part that is identical for both jobs: quiet hours, the mobile check, the
 * provider call and the log row. Only the list and the sentence differ, and
 * both arrive as arguments.
 */
async function deliver(
  supabase: SupabaseClient,
  providerFor: (clinicId: string) => Promise<SmsProvider>,
  targets: SmsTarget[],
  kind: 'reminder' | 'cancellation',
  compose: (target: SmsTarget) => string,
) {
  let sent = 0;
  let failed = 0;
  let skipped = 0;
  let outOfHours = 0;
  // Targets another run was already holding. Normally zero; a number here
  // means two runs overlapped, which is worth seeing in the cron log.
  let alreadyClaimed = 0;

  for (const target of targets) {
    // Outside the clinic's waking hours nothing is sent and nothing is logged:
    // this is a fact about when the run happened, not about the appointment,
    // and the next legitimate run must still pick it up.
    const hour = localHourIn(target.clinic_timezone);
    if (hour < QUIET_HOURS_START || hour >= QUIET_HOURS_END) {
      outOfHours += 1;
      continue;
    }

    const provider = await providerFor(target.clinic_id);
    const phone = normalisePhone(target.phone);
    const message = compose(target);

    /*
     * The claim, and the reason this function is shaped the way it is.
     *
     * The log row is written BEFORE the provider is called, as 'pending'. The
     * unique index on (appointment_id, kind) covers pending as well as sent,
     * so if another run already holds this target the insert collides here —
     * before any money is spent.
     *
     * The old order was the other way round: send, then log. The index then
     * refused only the second LOG, which looks like protection and is not.
     * The report measured it: 5 appointments, 10 messages to the provider, 5
     * log rows. The patient was texted twice and the clinic was billed twice.
     *
     * Masked number, because the log is a record that a message went out and
     * not a copy of the patient's contact details. The mask comes from the
     * database so there is only one definition of it.
     */
    const { data: claim, error: claimError } = await supabase
      .from('sms_logs')
      .insert({
        clinic_id: target.clinic_id,
        appointment_id: target.appointment_id,
        patient_id: target.patient_id,
        phone_masked: target.phone_masked,
        kind,
        message,
        status: 'pending',
        provider: provider.name,
      })
      .select('id')
      .single();

    if (claimError) {
      // 23505 is the expected case: another run owns this target. Anything
      // else is a real problem, and sending without a log row would mean
      // spending money we cannot account for, so neither is sent.
      if (claimError.code === '23505') {
        alreadyClaimed += 1;
      } else {
        console.error(`sms claim failed for ${target.appointment_id}: ${claimError.message}`);
        failed += 1;
      }
      continue;
    }

    // A landline in a patient record is not an error worth failing the run for,
    // but texting it costs money and reaches nobody. This one IS logged: the
    // number needs fixing, and the log is where that becomes visible.
    const result = isMobileNumber(phone)
      ? await provider.send({ phone, text: message })
      : ({ status: 'skipped', reason: 'Cep telefonu değil.' } as const);

    const { error: resolveError } = await supabase
      .from('sms_logs')
      .update({
        status: result.status,
        provider_message_id: result.status === 'sent' ? result.providerMessageId : null,
        // Why there was no delivery — an error for a failure, a reason for a skip.
        error:
          result.status === 'failed'
            ? result.error
            : result.status === 'skipped'
              ? result.reason
              : null,
      })
      .eq('id', claim.id);

    if (resolveError) {
      /*
       * The message is already gone; only our record of it is wrong. Left as
       * 'pending', release_stale_sms_claims turns it into 'failed' after
       * fifteen minutes, which counts against the retry budget rather than
       * freeing the target for an unlimited number of re-sends.
       */
      console.error(`sms_logs update failed for ${target.appointment_id}: ${resolveError.message}`);
    }

    if (result.status === 'sent') sent += 1;
    else if (result.status === 'skipped') skipped += 1;
    else failed += 1;
  }

  return { sent, failed, skipped, outOfHours, alreadyClaimed };
}

function env(name: string): string | undefined {
  const value = Deno.env.get(name);
  return value && value.length > 0 ? value : undefined;
}

/**
 * Reminders go out between these hours, in the clinic's own time.
 *
 * The cron job fires at 18:00, well inside the window, so this guards the other
 * ways the function gets called: a hand-run during a night of debugging, a
 * mis-entered crontab, a server whose clock is in UTC. Nobody's phone should
 * light up at three in the morning because of a deployment mistake.
 */
const QUIET_HOURS_START = 9;
const QUIET_HOURS_END = 20;

/** The hour it is right now where the clinic is. */
function localHourIn(timeZone: string): number {
  return Number(
    new Intl.DateTimeFormat('en-GB', {
      timeZone,
      hour: '2-digit',
      hour12: false,
    }).format(new Date()),
  );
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

  // Only used to work out which day "tomorrow" is before any clinic row has
  // been read; each message is then judged against its own clinic's zone.
  const timeZone = env('KLINIK_TIMEZONE') ?? 'Europe/Istanbul';

  let targetDate = tomorrowIn(timeZone);
  let mode: SmsMode = 'reminders';
  try {
    const body = await request.json();
    if (typeof body?.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.date)) {
      targetDate = body.date;
    }
    if (body?.mode === 'cancellations') mode = 'cancellations';
    if (body?.mode === 'delivery-reports') mode = 'delivery-reports';
  } catch {
    // An empty body is the normal case for the cron job.
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false },
  });

  // Deliberately NOT `SMS_*`: upstream's .env.example already uses that prefix
  // for GoTrue's phone-OTP provider, and a collision there would either hijack
  // our settings or silently leave us in dry-run.
  const central: SmsConfig = {
    provider: env('KLINIK_SMS_PROVIDER') ?? 'dry-run',
    apiUrl: env('KLINIK_SMS_API_URL'),
    username: env('KLINIK_SMS_USERNAME'),
    password: env('KLINIK_SMS_PASSWORD'),
    sender: env('KLINIK_SMS_SENDER'),
    reportUrl: env('KLINIK_SMS_REPORT_URL'),
  };
  const providerFor = providerResolver(supabase, central);

  // ---------------------------------------------------------------------------
  // Delivery reports: what the network made of what we sent
  //
  // `status = 'sent'` only ever meant the provider accepted the message. This
  // is where a wrong number or a disconnected line stops looking like success.
  // ---------------------------------------------------------------------------
  if (mode === 'delivery-reports') {
    const { data, error } = await supabase.rpc('pending_delivery_reports', { p_limit: 50 });
    if (error) {
      console.error('pending_delivery_reports failed:', error.message);
      return Response.json({ error: 'Rapor listesi alınamadı.' }, { status: 500 });
    }

    const rows = (data ?? []) as PendingReport[];
    let delivered = 0;
    let undelivered = 0;
    let waiting = 0;

    for (const row of rows) {
      const provider = await providerFor(row.clinic_id);
      // A provider we have not taught to answer this leaves its messages
      // un-reported rather than blocking the ones we have.
      if (!provider.queryDelivery) continue;

      const report = await provider.queryDelivery(row.provider_message_id);
      await supabase.rpc('apply_delivery_report', {
        p_id: row.id,
        p_status: report.status,
        p_code: report.code,
        p_detail: report.detail,
      });

      if (report.status === 'delivered') delivered += 1;
      else if (report.status === 'undelivered') undelivered += 1;
      else waiting += 1;
    }

    console.log(
      `send-reminders delivery-reports: ${delivered} delivered, ` +
        `${undelivered} undelivered, ${waiting} still waiting`,
    );

    return Response.json({
      mode,
      total: rows.length,
      delivered,
      undelivered,
      waiting,
    });
  }

  /*
   * Claims left behind by a run that died between taking a target and hearing
   * back from the provider. The unique index covers pending rows, so until
   * they are released those appointments can never be texted again.
   *
   * Released rather than deleted, and released to 'failed': it is genuinely
   * unknown whether the provider got the message, and 'failed' counts against
   * the retry budget, so a target that keeps killing the run is tried twice
   * and then left alone instead of forever.
   */
  const { data: released, error: releaseError } = await supabase.rpc('release_stale_sms_claims');
  if (releaseError) {
    console.error('release_stale_sms_claims failed:', releaseError.message);
  } else if ((released ?? 0) > 0) {
    console.warn(`released ${released} abandoned SMS claim(s) from an earlier run`);
  }

  // ---------------------------------------------------------------------------
  // Cancellations: a short second message for an appointment already announced
  // ---------------------------------------------------------------------------
  if (mode === 'cancellations') {
    const { data, error } = await supabase.rpc('get_cancellation_targets');
    if (error) {
      console.error('get_cancellation_targets failed:', error.message);
      return Response.json({ error: 'İptal listesi alınamadı.' }, { status: 500 });
    }

    const targets = (data ?? []) as SmsTarget[];
    const counts = await deliver(supabase, providerFor, targets, 'cancellation', (target) =>
      buildCancellation({ time: target.local_time, clinicName: target.clinic_name }),
    );

    if (counts.failed > 0) await supabase.rpc('report_sms_failures', { p_date: targetDate });

    console.log(
      `send-reminders cancellations: ${counts.sent} sent, ${counts.failed} failed, ` +
        `${counts.skipped} skipped, ${counts.outOfHours} outside hours, ` +
        `${counts.alreadyClaimed} held by another run`,
    );

    return Response.json({
      mode,
      total: targets.length,
      sent: counts.sent,
      failed: counts.failed,
      skipped: counts.skipped,
      out_of_hours: counts.outOfHours,
      already_claimed: counts.alreadyClaimed,
    });
  }

  // ---------------------------------------------------------------------------
  // Reminders
  // ---------------------------------------------------------------------------
  const { data, error } = await supabase.rpc('get_reminder_targets', { p_date: targetDate });
  if (error) {
    console.error('get_reminder_targets failed:', error.message);
    return Response.json({ error: 'Hatırlatma listesi alınamadı.' }, { status: 500 });
  }

  const targets = (data ?? []) as SmsTarget[];

  /*
   * What the clinic allowance held back.
   *
   * The cron targets tomorrow, so a withheld reminder is not retried later —
   * it is simply never sent. A cap that loses reminders quietly would be worse
   * than no cap, so the numbers go into the response and the cron log.
   */
  const { data: quota } = await supabase.rpc('sms_quota_report', { p_date: targetDate });
  const withheld = ((quota ?? []) as QuotaRow[]).filter((row) => row.withheld > 0);

  const { sent, failed, skipped, outOfHours, alreadyClaimed } = await deliver(
    supabase,
    providerFor,
    targets,
    'reminder',
    (target) =>
      buildReminder({
        patientName: target.patient_name,
        time: target.local_time,
        clinicName: target.clinic_name,
      }),
  );

  /*
   * A failure that nobody hears about is the same as no reminder system.
   * Summarised per clinic rather than per message: when the account runs out
   * of credit every send fails at once, and forty notifications say nothing
   * that one does not.
   */
  if (failed > 0) await supabase.rpc('report_sms_failures', { p_date: targetDate });

  // Patient names never reach the function's own logs.
  console.log(
    `send-reminders ${targetDate}: ${sent} sent, ${failed} failed, ` +
      `${skipped} skipped, ${outOfHours} outside hours, ` +
      `${alreadyClaimed} held by another run`,
  );

  // Loud, because this one needs somebody to do something about it.
  for (const row of withheld) {
    console.warn(
      `send-reminders ${targetDate}: ${row.clinic_name} SMS kotası doldu — ` +
        `${row.withheld} hatırlatma gönderilmedi ` +
        `(bugün ${row.used_today}/${row.daily_limit}, bu ay ${row.used_month}/${row.monthly_limit})`,
    );
  }

  return Response.json({
    date: targetDate,
    total: targets.length,
    sent,
    failed,
    skipped,
    out_of_hours: outOfHours,
    already_claimed: alreadyClaimed,
    withheld: withheld.reduce((total, row) => total + row.withheld, 0),
    quota: withheld.map((row) => ({
      clinic: row.clinic_name,
      withheld: row.withheld,
      daily: `${row.used_today}/${row.daily_limit}`,
      monthly: `${row.used_month}/${row.monthly_limit}`,
    })),
  });
});
