/**
 * send-reminders — the clinic's outgoing SMS.
 *
 *   reminders         tomorrow's appointments; 18:00 daily, retry at 19:00.
 *   cancellations     appointments cancelled after their reminder went out;
 *                     every 15 minutes.
 *   delivery-reports  fetches delivery status for sent messages.
 *
 * The database functions return only the fields a message may contain, so no
 * diagnosis or note ever reaches this code.
 *
 * Invoke:
 *   POST /functions/v1/send-reminders
 *   Authorization: Bearer <service role key>
 *   {}                              // tomorrow's reminders
 *   { "date": "2026-09-23" }        // a particular day's reminders
 *   { "mode": "cancellations" }     // the cancellation queue
 *   { "mode": "delivery-reports" }  // delivery status polling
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
 * Resolves the sending account per clinic, cached for the run: the clinic's own
 * credentials if set, otherwise the central account. `clinic_sms_config`
 * decrypts the password and is callable by the service role only.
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

/** Shared send path: quiet hours, claim, mobile check, provider call, log row. */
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
  // Targets held by an overlapping run; normally zero.
  let alreadyClaimed = 0;

  for (const target of targets) {
    // Not logged, so the next run within hours still picks the target up.
    const hour = localHourIn(target.clinic_timezone);
    if (hour < QUIET_HOURS_START || hour >= QUIET_HOURS_END) {
      outOfHours += 1;
      continue;
    }

    const provider = await providerFor(target.clinic_id);
    const phone = normalisePhone(target.phone);
    const message = compose(target);

    /*
     * Claim before sending: the 'pending' row is inserted before the provider
     * call, and the unique index on (appointment_id, kind) covers pending rows,
     * so a concurrent run collides here before anything is sent or billed.
     * Only the masked number (from the database) is stored.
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
      // 23505: another run owns this target. Any other error also skips the
      // send, since a message without a log row cannot be accounted for.
      if (claimError.code === '23505') {
        alreadyClaimed += 1;
      } else {
        console.error(`sms claim failed for ${target.appointment_id}: ${claimError.message}`);
        failed += 1;
      }
      continue;
    }

    // Non-mobile numbers are logged as skipped so the record can be fixed.
    const result = isMobileNumber(phone)
      ? await provider.send({ phone, text: message })
      : ({ status: 'skipped', reason: 'Cep telefonu değil.' } as const);

    const { error: resolveError } = await supabase
      .from('sms_logs')
      .update({
        status: result.status,
        provider_message_id: result.status === 'sent' ? result.providerMessageId : null,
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
       * The message is already sent. The row stays 'pending' until
       * release_stale_sms_claims marks it 'failed' after 15 minutes, which
       * counts against the retry budget.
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
 * Send window in the clinic's local time. Guards against manual runs, a wrong
 * crontab or a UTC server clock.
 */
const QUIET_HOURS_START = 9;
const QUIET_HOURS_END = 20;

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

  // The RPCs are granted to service_role only; this just fails early.
  const authorization = request.headers.get('Authorization') ?? '';
  if (authorization !== `Bearer ${serviceRoleKey}`) {
    return Response.json({ error: 'Yetkisiz.' }, { status: 401 });
  }

  // Only decides which day is "tomorrow"; quiet hours use each clinic's zone.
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

  // Not `SMS_*`: upstream uses that prefix for GoTrue's phone-OTP provider.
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
  // Delivery reports. `sent` only means the provider accepted the message.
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
   * Releases 'pending' claims left by a run that died mid-send; otherwise the
   * unique index blocks those appointments forever. They become 'failed', since
   * delivery is unknown, which counts against the two-attempt retry budget.
   */
  const { data: released, error: releaseError } = await supabase.rpc('release_stale_sms_claims');
  if (releaseError) {
    console.error('release_stale_sms_claims failed:', releaseError.message);
  } else if ((released ?? 0) > 0) {
    console.warn(`released ${released} abandoned SMS claim(s) from an earlier run`);
  }

  // ---------------------------------------------------------------------------
  // Cancellations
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

  // Reminders withheld by the clinic allowance are never retried, so they are
  // reported in the response and the cron log.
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

  // Notifies admins, once per clinic: an empty credit balance fails every send
  // at once.
  if (failed > 0) await supabase.rpc('report_sms_failures', { p_date: targetDate });

  // Patient names never reach the function's own logs.
  console.log(
    `send-reminders ${targetDate}: ${sent} sent, ${failed} failed, ` +
      `${skipped} skipped, ${outOfHours} outside hours, ` +
      `${alreadyClaimed} held by another run`,
  );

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
