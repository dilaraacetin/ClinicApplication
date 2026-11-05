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

/**
 * The three outcomes, named to match `sms_logs.status` exactly.
 *
 * `skipped` is not a failure: nothing was sent and nothing went wrong, which is
 * what the dry-run provider does. It matters that the two are different,
 * because a `sent` row permanently bars the appointment from being texted
 * again — so a dry run that reported `sent` would silently burn the reminder.
 */
export type SmsResult =
  | { status: 'sent'; providerMessageId: string | null }
  | { status: 'skipped'; reason: string }
  | { status: 'failed'; error: string };

/**
 * What the network later said about a message we already sent.
 *
 * Separate from SmsResult on purpose: "the provider accepted it" and "the
 * handset received it" are different facts, and only the first one is known at
 * send time.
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
  /**
   * Asks what became of a message. Optional: a provider we have not taught to
   * do this simply leaves its messages un-reported rather than blocking the
   * feature for the ones we have.
   */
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
 * A Turkish mobile line: country code, then `5`, then nine digits.
 *
 * The clinic's own landline is a perfectly valid thing to have in a patient
 * record, and texting it fails at the provider while still being billed as an
 * attempt. Checking here rather than in SQL means there is one definition of
 * what a number looks like — `normalisePhone` runs first and this reads its
 * output.
 */
export function isMobileNumber(normalised: string): boolean {
  return /^905\d{9}$/.test(normalised);
}

/**
 * Netgsm's GET endpoint. It answers with a short code rather than JSON: a
 * two-part `00 <message id>` means accepted, anything else is an error code.
 *
 * ON THE MISSING `filter` PARAMETER — do not "fix" this.
 *
 * Netgsm's `filter` is not a message-type flag. It switches on İYS consent
 * checking for COMMERCIAL content: `11` for commercial messages to an
 * individual, `12` for commercial messages to a trader. Omitting it means no
 * İYS check is applied, which is correct here — an appointment reminder is a
 * service message, not marketing, and needs no prior commercial consent.
 *
 * Sending `filter=11` would put reminders through the commercial-consent
 * check, and every patient who has not opted in to marketing would stop
 * receiving them. The absence of this parameter is the feature.
 *
 * Classifying a message as service or commercial is the sender's own legal
 * responsibility; Netgsm only acts on what it is told.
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
     * GET /sms/report, one bulkid at a time (type=0).
     *
     * The answer is not JSON: rows separated by `<br>`, each one
     * `bulkid cepno durum operator uzunluk tarih saat hatakod`. A response that
     * is a single short number is an error code instead.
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

      // One message, so one row; a bulkid covering several numbers would return
      // several, and the first is the one we sent.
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
 * Netgsm's delivery status codes, from their own SMS package
 * (github.com/netgsm1/sms, src/SmsSend.php). Kept in Turkish because that is
 * what an admin reads in the SMS log.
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
 * Sends nothing and says so. This is the default, so a misconfigured deployment
 * cannot text real patients by accident — a provider has to be chosen on
 * purpose.
 *
 * It reports `skipped`, never `sent`. Reporting `sent` would write a log row
 * that `get_reminder_targets` treats as "already texted", so every appointment
 * a dry run touched would be barred from ever receiving a real reminder — the
 * failure mode of a deployment that was in dry-run without anyone noticing.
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

/**
 * The cancellation text.
 *
 * No name, deliberately. The recipient knows who they are, and a number that
 * has changed hands — the usual reason a clinic's records go stale — should not
 * hand a stranger a patient's name along with the fact that they had an
 * appointment. The reminder still carries one; whether it should is the open
 * question the character-cost test settles.
 */
export function buildCancellation(input: { time: string; clinicName: string }): string {
  return `${input.time} randevunuz iptal edilmiştir. ${input.clinicName}`;
}
