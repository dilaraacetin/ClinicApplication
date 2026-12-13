/**
 * send-notifications — drains the notification queue and runs the scheduled
 * generators.
 *
 * The `notifications` table is the queue; pushing from here rather than from a
 * trigger keeps the service role key out of the database and lets a failed
 * push retry on the next tick.
 *
 * Privacy: the push text is the fixed `notification_types` sentence. The row's
 * own title and body carry the patient's name and never leave the server; the
 * app reads them through RLS.
 *
 * Invoke:
 *   POST /functions/v1/send-notifications
 *   Authorization: Bearer <service role key>
 *   {}                              // just drain the queue
 *   { "generate": "daily_agenda" }  // generate, then drain
 */
import { createClient } from 'jsr:@supabase/supabase-js@2';
import { sendPush, type PushMessage } from '../_shared/expo-push.ts';

const GENERATORS: Record<string, string> = {
  daily_agenda: 'generate_daily_agenda',
  daily_summary: 'generate_daily_summary',
  note_missing: 'generate_note_reminders',
};

/** One tick's worth; the next run picks up whatever is left. */
const BATCH = 200;

type PendingRow = {
  id: string;
  recipient_id: string;
  type: string;
  deep_link: string | null;
  push_title: string;
  push_body: string;
  tokens: string[];
};

function env(name: string): string | undefined {
  const value = Deno.env.get(name);
  return value && value.length > 0 ? value : undefined;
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

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const payload = (await request.json().catch(() => ({}))) as { generate?: string };
  let generated = 0;

  if (payload.generate) {
    const rpc = GENERATORS[payload.generate];
    if (!rpc) {
      return Response.json({ error: 'Bilinmeyen üretici.' }, { status: 400 });
    }
    const { data, error } = await admin.rpc(rpc);
    if (error) {
      console.error(error);
      return Response.json({ error: 'Bildirimler üretilemedi.' }, { status: 500 });
    }
    generated = data ?? 0;
  }

  const { data: pending, error: pendingError } = await admin.rpc('pending_push_notifications', {
    p_limit: BATCH,
  });

  if (pendingError) {
    console.error(pendingError);
    return Response.json({ error: 'Kuyruk okunamadı.' }, { status: 500 });
  }

  const rows = (pending ?? []) as PendingRow[];
  const messages: PushMessage[] = [];

  for (const row of rows) {
    for (const token of row.tokens) {
      messages.push({
        to: token,
        // Catalogue text only; never `row.title` or `row.body`.
        title: row.push_title,
        body: row.push_body,
        data: { deep_link: row.deep_link, notification_id: row.id },
      });
    }
  }

  const outcomes = messages.length > 0 ? await sendPush(messages) : [];

  // A token repeats once per queued notification; count devices, not attempts.
  const dead = [...new Set(outcomes.filter((outcome) => outcome.unregistered).map((o) => o.token))];
  if (dead.length > 0) {
    await admin.from('device_tokens').delete().in('expo_push_token', dead);
  }

  // Rows with no device are stamped too: there is nothing to retry.
  if (rows.length > 0) {
    await admin.rpc('mark_notifications_pushed', { p_ids: rows.map((row) => row.id) });
  }

  return Response.json({
    generated,
    notifications: rows.length,
    pushes: outcomes.filter((outcome) => outcome.ok).length,
    tokens_removed: dead.length,
  });
});
