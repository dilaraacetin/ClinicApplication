/** tr-TR formatting helpers — every date, time and money value goes through here. */
import { format, type Locale } from 'date-fns';
import { tr } from 'date-fns/locale';

const locale: Locale = tr;

/** `₺12.450` — thousands separator, decimals only when needed. */
export function formatCurrency(amount: number): string {
  const hasFraction = !Number.isInteger(amount);
  return new Intl.NumberFormat('tr-TR', {
    style: 'currency',
    currency: 'TRY',
    minimumFractionDigits: hasFraction ? 2 : 0,
    maximumFractionDigits: hasFraction ? 2 : 0,
  }).format(amount);
}

/** Debt display: `−₺1.200` (true minus sign U+2212, not a hyphen). */
export function formatDebt(amount: number): string {
  return `−${formatCurrency(Math.abs(amount))}`;
}

/** `14:30` */
export function formatTime(value: Date | string): string {
  return format(toDate(value), 'HH:mm', { locale });
}

/** `21 Eylül 2026` */
export function formatDate(value: Date | string): string {
  return format(toDate(value), 'd MMMM yyyy', { locale });
}

/** `21 Eyl 2026` — a past date where the year still matters */
export function formatDateMedium(value: Date | string): string {
  return format(toDate(value), 'd MMM yyyy', { locale });
}

/** `11.01.2026 18:42` — a precise moment, as the record tables print it */
export function formatDateTime(value: Date | string): string {
  return format(toDate(value), 'dd.MM.yyyy HH:mm', { locale });
}

/** `21 Eyl` — short form for list rows */
export function formatDateShort(value: Date | string): string {
  return format(toDate(value), 'd MMM', { locale });
}

/** `Pt` — the two-letter form, sized for narrow day columns */
export function formatWeekday(value: Date | string): string {
  return format(toDate(value), 'EEEEEE', { locale });
}

/** Renders minutes as `1,5 sa` / `45 dk` (used by overtime badges). */
export function formatDuration(minutes: number): string {
  if (minutes < 60) return `${minutes} dk`;
  const hours = minutes / 60;
  const text = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 1 }).format(hours);
  return `${text} sa`;
}

/** Initials from a full name: "Ayşe Yılmaz" → "AY" */
export function initials(fullName: string): string {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  const first = parts[0]?.[0] ?? '';
  const last = parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? '') : '';
  return (first + last).toLocaleUpperCase('tr-TR');
}

function toDate(value: Date | string): Date {
  return typeof value === 'string' ? new Date(value) : value;
}
