/**
 * SMS providers.
 *
 * Only Turkish providers are used: a reminder carries a patient's name and
 * phone number, so it must not leave the country (docs/00-PROJE-GENEL.md § 2).
 *
 * Every provider takes the same input and returns the same result, so swapping
 * one for another is an environment variable, not a code change.
 */

export type SmsMessage = {
  /** Digits only, no spaces: `05321112201`. */
  phone: string;
  text: string;
};

export type SmsResult =
  { ok: true; providerMessageId: string | null } | { ok: false; error: string };

export type SmsProvider = {
  name: string;
  send(message: SmsMessage): Promise<SmsResult>;
};

export type SmsConfig = {
  provider: string;
  apiUrl?: string;
  username?: string;
  password?: string;
  /** The registered sender title, e.g. the clinic's short name. */
  sender?: string;
};

/** Strips formatting and drops the leading zero Turkish numbers are written with. */
export function normalisePhone(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (digits.startsWith('90')) return digits;
  if (digits.startsWith('0')) return `90${digits.slice(1)}`;
  return `90${digits}`;
}

/**
 * Netgsm's GET endpoint. It answers with a short code rather than JSON: a
 * two-part `00 <message id>` means accepted, anything else is an error code.
 */
function netgsm(config: SmsConfig): SmsProvider {
  const url = config.apiUrl ?? 'https://api.netgsm.com.tr/sms/send/get';

  return {
    name: 'netgsm',
    async send({ phone, text }) {
      const params = new URLSearchParams({
        usercode: config.username ?? '',
        password: config.password ?? '',
        gsmno: normalisePhone(phone),
        message: text,
        msgheader: config.sender ?? '',
        dil: 'TR',
      });

      const response = await fetch(`${url}?${params.toString()}`);
      const body = (await response.text()).trim();

      if (!response.ok) {
        return { ok: false, error: `HTTP ${response.status}: ${body.slice(0, 120)}` };
      }

      const [code, messageId] = body.split(/\s+/);
      if (code === '00' || code === '01' || code === '02') {
        return { ok: true, providerMessageId: messageId ?? null };
      }
      return { ok: false, error: `Netgsm kodu ${body.slice(0, 60)}` };
    },
  };
}

/** İleti Merkezi's JSON API. */
function iletiMerkezi(config: SmsConfig): SmsProvider {
  const url = config.apiUrl ?? 'https://api.iletimerkezi.com/v1/send-sms/json';

  return {
    name: 'iletimerkezi',
    async send({ phone, text }) {
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          request: {
            authentication: { key: config.username, hash: config.password },
            order: {
              sender: config.sender,
              message: { text, receipents: { number: [normalisePhone(phone)] } },
            },
          },
        }),
      });

      const body = await response.text();
      if (!response.ok) {
        return { ok: false, error: `HTTP ${response.status}: ${body.slice(0, 120)}` };
      }

      try {
        const parsed = JSON.parse(body);
        const status = parsed?.response?.status;
        if (status?.code === 200 || status?.code === '200') {
          return { ok: true, providerMessageId: parsed?.response?.order?.id ?? null };
        }
        return { ok: false, error: `İleti Merkezi: ${status?.message ?? body.slice(0, 60)}` };
      } catch {
        return { ok: false, error: `Yanıt çözümlenemedi: ${body.slice(0, 60)}` };
      }
    },
  };
}

/**
 * Sends nothing and reports success. This is the default, so a misconfigured
 * deployment cannot text real patients by accident — a provider has to be
 * chosen on purpose.
 */
function dryRun(): SmsProvider {
  return {
    name: 'dry-run',
    send({ phone }) {
      console.log(`[dry-run] would text ${normalisePhone(phone).slice(-4)}`);
      return Promise.resolve({ ok: true, providerMessageId: null });
    },
  };
}

export function createProvider(config: SmsConfig): SmsProvider {
  switch (config.provider) {
    case 'netgsm':
      return netgsm(config);
    case 'iletimerkezi':
      return iletiMerkezi(config);
    default:
      return dryRun();
  }
}

/**
 * The reminder text (docs/01-BACKEND.md § 6). It carries a name, a time and
 * the clinic — never a diagnosis, a note or a therapist.
 */
export function buildReminder(input: {
  patientName: string;
  time: string;
  clinicName: string;
}): string {
  return `Sayın ${input.patientName}, yarın ${input.time} randevunuz bulunmaktadır. ${input.clinicName}`;
}
