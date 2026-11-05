/**
 * Expo's push service (docs/05 § 2).
 *
 * Expo relays to APNs and FCM, which are Apple's and Google's servers and are
 * not in Türkiye. Everything in this file therefore treats the message as
 * something a third party will read: the only text it accepts is the generic
 * sentence the caller has already looked up from `notification_types`, and the
 * data payload carries identifiers, never names.
 */
/** Overridable so a test can capture the exact body that would be sent. */
const EXPO_PUSH_URL = Deno.env.get('EXPO_PUSH_URL') ?? 'https://exp.host/--/api/v2/push/send';

/** Expo rejects batches larger than this. */
const CHUNK_SIZE = 100;

export type PushMessage = {
  to: string;
  title: string;
  body: string;
  /** Identifiers only. A deep link is a route and a row id, not personal data. */
  data: { deep_link: string | null; notification_id: string };
};

export type PushOutcome = {
  token: string;
  ok: boolean;
  /** Set when the device is gone for good and the token should be dropped. */
  unregistered: boolean;
};

type ExpoTicket = {
  status: 'ok' | 'error';
  message?: string;
  details?: { error?: string };
};

function chunk<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let index = 0; index < items.length; index += size) {
    chunks.push(items.slice(index, index + size));
  }
  return chunks;
}

/**
 * Sends and reports per token.
 *
 * A failure here is not an error for the caller: the notification is already in
 * the centre, which is the copy that matters. The push is the doorbell.
 */
export async function sendPush(messages: PushMessage[]): Promise<PushOutcome[]> {
  const outcomes: PushOutcome[] = [];
  const accessToken = Deno.env.get('EXPO_ACCESS_TOKEN');

  for (const batch of chunk(messages, CHUNK_SIZE)) {
    let tickets: ExpoTicket[] = [];

    try {
      const response = await fetch(EXPO_PUSH_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
        },
        body: JSON.stringify(batch),
      });

      const payload = (await response.json()) as { data?: ExpoTicket[] };
      tickets = payload.data ?? [];
    } catch (error) {
      console.error('Expo push failed', error);
    }

    batch.forEach((message, index) => {
      const ticket = tickets[index];
      outcomes.push({
        token: message.to,
        ok: ticket?.status === 'ok',
        // The device was wiped, or the app uninstalled. Keeping the token would
        // mean retrying forever.
        unregistered: ticket?.details?.error === 'DeviceNotRegistered',
      });
    });
  }

  return outcomes;
}
