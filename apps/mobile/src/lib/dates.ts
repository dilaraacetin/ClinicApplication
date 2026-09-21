/**
 * Date helpers shared by the calendar, the dashboard and the appointment form.
 *
 * The clinic runs on Türkiye time and so does the device, so local time is used
 * throughout. Values sent to Postgres are ISO strings with an offset, which the
 * `timestamptz` columns store unambiguously.
 */
import { addDays, format, startOfDay, startOfWeek } from 'date-fns';

/** Cache-key and query-parameter format: `2026-09-21`. */
export function toDateKey(value: Date): string {
  return format(value, 'yyyy-MM-dd');
}

export function fromDateKey(key: string): Date {
  const [year, month, day] = key.split('-').map(Number);
  return new Date(year ?? 1970, (month ?? 1) - 1, day ?? 1);
}

/** Half-open range `[start, end)` covering the given day in local time. */
export function dayRange(date: Date): { start: string; end: string } {
  const start = startOfDay(date);
  return { start: start.toISOString(), end: addDays(start, 1).toISOString() };
}

/** The week the given day belongs to, Monday first (tr-TR convention). */
export function weekStart(date: Date): Date {
  return startOfWeek(date, { weekStartsOn: 1 });
}

/** The seven days of the horizontal day picker, centred on the selected day. */
export function weekDays(date: Date): Date[] {
  const first = weekStart(date);
  return Array.from({ length: 7 }, (_, i) => addDays(first, i));
}

export function isSameDay(a: Date, b: Date): boolean {
  return toDateKey(a) === toDateKey(b);
}

/** Minutes since midnight — drives the calendar grid and the "now" line. */
export function minutesSinceMidnight(value: Date | string): number {
  const date = typeof value === 'string' ? new Date(value) : value;
  return date.getHours() * 60 + date.getMinutes();
}

export function durationInMinutes(startsAt: string, endsAt: string): number {
  return Math.round((new Date(endsAt).getTime() - new Date(startsAt).getTime()) / 60_000);
}
