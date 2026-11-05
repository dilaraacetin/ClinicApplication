/** Turkish display labels for values stored as English enums in the database. */
import type { Role } from '@/features/auth/session';

export const roleLabels: Record<Role, string> = {
  admin: 'Yönetici',
  therapist: 'Terapist',
  receptionist: 'Resepsiyonist',
};

export const appointmentStatusLabels: Record<string, string> = {
  planned: 'Planlı',
  in_progress: 'Seansta',
  completed: 'Tamamlandı',
  cancelled: 'İptal',
  no_show: 'Gelmedi',
};

export const paymentMethodLabels: Record<string, string> = {
  cash: 'Nakit',
  card: 'Kart',
  transfer: 'Havale',
};

export const roomTypeLabels: Record<string, string> = {
  reformer: 'Reformer',
  fizyoterapi: 'Fizyoterapi',
};

/**
 * The initial assessment is stored as free-form jsonb, but the clinic fills in
 * a fixed set of fields. The order here drives both the read view and the edit
 * form, so a record written by an older build still renders (unknown keys fall
 * back to the raw key).
 */
export const assessmentFields = [
  { key: 'sikayet_suresi', label: 'Şikâyet süresi', placeholder: 'ör. 6 ay' },
  { key: 'agri_duzeyi', label: 'Ağrı düzeyi (0–10)', placeholder: '0–10 arası' },
  { key: 'agri_bolgesi', label: 'Ağrı bölgesi', placeholder: 'ör. Bel, sol bacağa yayılan' },
  { key: 'gecmis_tedavi', label: 'Geçmiş tedavi', placeholder: 'Önceki tedaviler' },
  { key: 'meslek', label: 'Meslek', placeholder: 'Günlük yaşam ve çalışma düzeni' },
  { key: 'hedef', label: 'Hedef', placeholder: 'Hastanın tedaviden beklentisi' },
] as const;

export const assessmentLabels: Record<string, string> = Object.fromEntries(
  assessmentFields.map((field) => [field.key, field.label]),
);

/** Monday first for reading; the value is Postgres's `extract(dow)`. */
export const weekdays = [
  { value: 1, label: 'Pazartesi', short: 'Pzt' },
  { value: 2, label: 'Salı', short: 'Sal' },
  { value: 3, label: 'Çarşamba', short: 'Çar' },
  { value: 4, label: 'Perşembe', short: 'Per' },
  { value: 5, label: 'Cuma', short: 'Cum' },
  { value: 6, label: 'Cumartesi', short: 'Cmt' },
  { value: 0, label: 'Pazar', short: 'Paz' },
] as const;
