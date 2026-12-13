/**
 * SMS providers, all Turkish: a reminder carries a patient's name and phone
 * number, so under KVKK it must not leave the country. Providers share one
 * interface, so switching is a configuration change.
 */

export type SmsMessage = {
  /** Digits only, no spaces: `05321112201`. */
  phone: string;
  text: string;
};

/**
 * Matches `sms_logs.status`. `skipped` means nothing was sent and nothing went
 * wrong (dry run); it must differ from `sent`, because a `sent` row permanently
 * bars the appointment from being texted again.
 */
export type SmsResult =
  | { status: 'sent'; providerMessageId: string | null }
  | { status: 'skipped'; reason: string }
  | { status: 'failed'; error: string };

/**
 * The network's later verdict on a sent message. Separate from SmsResult:
 * provider acceptance is known at send time, handset delivery only later.
 */
export type DeliveryReport = {
  status: 'waiting' | 'delivered' | 'undelivered';
  /** The provider's own code, kept verbatim — see sms_logs.delivery_code. */
  code: string | null;
  detail: string;
};

export type SmsProvider = {
  name: string;
  send(message: SmsMessage): Promise<SmsResult>;
  /** Optional; providers without it leave their messages un-reported. */
  queryDelivery?(providerMessageId: string): Promise<DeliveryReport>;
};

export type SmsConfig = {
  provider: string;
  apiUrl?: string;
  username?: string;
  password?: string;
  /** The registered sender title, e.g. the clinic's short name. */
  sender?: string;
  /** Overrides the delivery-report endpoint — for capturing it in a test. */
  reportUrl?: string;
};

/** Strips formatting and drops the leading zero Turkish numbers are written with. */
export function normalisePhone(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (digits.startsWith('90')) return digits;
  if (digits.startsWith('0')) return `90${digits.slice(1)}`;
  return `90${digits}`;
}

/**
 * A Turkish mobile line: country code, `5`, nine digits. A landline is valid in
 * a patient record but texting it fails and is still billed. Expects the output
 * of `normalisePhone`, so the number format is defined in one place.
 */
export function isMobileNumber(normalised: string): boolean {
  return /^905\d{9}$/.test(normalised);
}

/**
 * Netgsm's GET endpoint. Answers with a short code, not JSON: `00 <message id>`
 * means accepted, anything else is an error code.
 *
 * `filter` is omitted on purpose. It enables İYS commercial-consent checking
 * (`11` individual, `12` trader); reminders are service messages, and with it
 * every patient not opted in to marketing would stop receiving them.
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
        return { status: 'failed', error: `HTTP ${response.status}: ${body.slice(0, 120)}` };
      }

      const [code, messageId] = body.split(/\s+/);
      if (code === '00' || code === '01' || code === '02') {
        return { status: 'sent', providerMessageId: messageId ?? null };
      }
      return { status: 'failed', error: `Netgsm kodu ${body.slice(0, 60)}` };
    },

    /*
     * GET /sms/report, one bulkid at a time (type=0). Rows are separated by
     * `<br>`, each `bulkid cepno durum operator uzunluk tarih saat hatakod`;
     * a single short number is an error code.
     */
    async queryDelivery(providerMessageId) {
      const reportUrl = config.reportUrl ?? 'https://api.netgsm.com.tr/sms/report';
      const params = new URLSearchParams({
        usercode: config.username ?? '',
        password: config.password ?? '',
        bulkid: providerMessageId,
        type: '0',
        status: '100',
        bastar: '',
        bittar: '',
        version: '2',
        telno: '',
      });

      const response = await fetch(`${reportUrl}?${params.toString()}`);
      const body = (await response.text()).trim();

      if (!response.ok) {
        return { status: 'waiting', code: null, detail: `HTTP ${response.status}` };
      }

      const first = body.split(/[\s<]/)[0] ?? '';
      if (NETGSM_REPORT_ERRORS.has(first) && body.length < 12) {
        return { status: 'waiting', code: first, detail: `Rapor alınamadı (${first})` };
      }

      // One message per bulkid, so the first row is the one sent.
      const row = body.split('<br>')[0]?.trim() ?? '';
      const fields = row.split(/\s+/);
      const deliveryCode = fields[2] ?? '';
      const known = NETGSM_DELIVERY[deliveryCode];

      if (!known) {
        return { status: 'waiting', code: deliveryCode || null, detail: 'Bilinmeyen durum kodu' };
      }
      return { status: known.status, code: deliveryCode, detail: known.detail };
    },
  };
}

/**
 * Netgsm delivery status codes (github.com/netgsm1/sms, src/SmsSend.php).
 * Details are Turkish because admins read them in the SMS log.
 */
const NETGSM_DELIVERY: Record<string, { status: DeliveryReport['status']; detail: string }> = {
  '0': { status: 'waiting', detail: 'İletilmeyi bekliyor' },
  '1': { status: 'delivered', detail: 'İletildi' },
  '2': { status: 'undelivered', detail: 'Zaman aşımına uğradı' },
  '3': { status: 'undelivered', detail: 'Hatalı veya kısıtlı numara' },
  '4': { status: 'undelivered', detail: 'Operatöre gönderilemedi' },
  '11': { status: 'undelivered', detail: 'Operatör kabul etmedi' },
  '12': { status: 'undelivered', detail: 'Gönderim hatası' },
  '13': { status: 'undelivered', detail: 'Mükerrer mesaj' },
  '15': { status: 'undelivered', detail: 'Numara kara listede' },
  '16': { status: 'undelivered', detail: 'İYS reddi' },
  '17': { status: 'undelivered', detail: 'İYS hatası' },
};

/** A report response that is one short number is an error, not a result row. */
const NETGSM_REPORT_ERRORS = new Set(['30', '60', '70', '80', '100', '101', '102', '110']);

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
        return { status: 'failed', error: `HTTP ${response.status}: ${body.slice(0, 120)}` };
      }

      try {
        const parsed = JSON.parse(body);
        const answer = parsed?.response?.status;
        if (answer?.code === 200 || answer?.code === '200') {
          return { status: 'sent', providerMessageId: parsed?.response?.order?.id ?? null };
        }
        return {
          status: 'failed',
          error: `İleti Merkezi: ${answer?.message ?? body.slice(0, 60)}`,
        };
      } catch {
        return { status: 'failed', error: `Yanıt çözümlenemedi: ${body.slice(0, 60)}` };
      }
    },
  };
}

/**
 * Default provider: sends nothing, so a misconfigured deployment cannot text
 * patients. Reports `skipped`, never `sent`, which `get_reminder_targets` would
 * treat as already texted.
 */
function dryRun(): SmsProvider {
  return {
    name: 'dry-run',
    send({ phone }) {
      console.log(`[dry-run] would text ${normalisePhone(phone).slice(-4)}`);
      return Promise.resolve({
        status: 'skipped',
        reason: 'Sağlayıcı seçilmedi (dry-run).',
      });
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

/** Name, time and clinic only — never a diagnosis, a note or a therapist. */
export function buildReminder(input: {
  patientName: string;
  time: string;
  clinicName: string;
}): string {
  return `Sayın ${input.patientName}, yarın ${input.time} randevunuz bulunmaktadır. ${input.clinicName}`;
}

/**
 * No patient name: a number that has changed hands should not reveal to a
 * stranger that the patient had an appointment.
 */
export function buildCancellation(input: { time: string; clinicName: string }): string {
  return `${input.time} randevunuz iptal edilmiştir. ${input.clinicName}`;
}
