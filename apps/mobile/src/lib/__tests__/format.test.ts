import {
  formatCurrency,
  formatDate,
  formatDateMedium,
  formatDateShort,
  formatDateTime,
  formatDebt,
  formatDuration,
  formatTime,
  formatWeekday,
  initials,
} from '../format';

// ICU versions differ on whether a (narrow) no-break space follows the lira
// sign, so spacing is removed before comparing.
const compact = (text: string) => text.replace(/\s/g, '');

describe('formatCurrency', () => {
  it('prints whole amounts without decimals', () => {
    expect(compact(formatCurrency(12450))).toBe('₺12.450');
    expect(compact(formatCurrency(0))).toBe('₺0');
  });

  it('prints fractional amounts with two decimals and a decimal comma', () => {
    expect(compact(formatCurrency(1234.5))).toBe('₺1.234,50');
    expect(compact(formatCurrency(99.99))).toBe('₺99,99');
  });
});

describe('formatDebt', () => {
  it('prefixes a true minus sign (U+2212), not a hyphen', () => {
    const text = formatDebt(1200);
    expect(compact(text)).toBe('−₺1.200');
    expect(text).not.toContain('-');
  });

  it('uses the absolute value of a negative amount', () => {
    expect(formatDebt(-1200)).toBe(formatDebt(1200));
    expect(compact(formatDebt(-350.5))).toBe('−₺350,50');
  });
});

describe('formatDuration', () => {
  it('prints minutes under an hour', () => {
    expect(formatDuration(45)).toBe('45 dk');
    expect(formatDuration(59)).toBe('59 dk');
  });

  it('prints hours with at most one decimal and a decimal comma', () => {
    expect(formatDuration(60)).toBe('1 sa');
    expect(formatDuration(90)).toBe('1,5 sa');
    expect(formatDuration(100)).toBe('1,7 sa');
  });
});

describe('initials', () => {
  it('takes the first letters of the first and last names', () => {
    expect(initials('Ayşe Yılmaz')).toBe('AY');
    expect(initials('Ayşe Nur Yılmaz')).toBe('AY');
  });

  it('uses a single letter for a single name', () => {
    expect(initials('Ayşe')).toBe('A');
  });

  it('ignores surrounding and repeated whitespace', () => {
    expect(initials('  ayşe \t  yılmaz  ')).toBe('AY');
  });

  it('returns a placeholder for an empty name', () => {
    expect(initials('')).toBe('?');
    expect(initials('   ')).toBe('?');
  });

  it('upper-cases with Turkish rules (i → İ, ı → I)', () => {
    expect(initials('irem ışık')).toBe('İI');
  });
});

// The suite runs with TZ=Europe/Istanbul (UTC+3), so UTC ISO strings shift by three hours.
describe('date formatters', () => {
  const monday = new Date(2026, 8, 21, 14, 30);
  const mondayIso = '2026-09-21T11:30:00Z';

  it('formatTime prints 24-hour time', () => {
    expect(formatTime(monday)).toBe('14:30');
    expect(formatTime(mondayIso)).toBe('14:30');
    expect(formatTime('2026-09-21T06:05:00+03:00')).toBe('06:05');
  });

  it('formatDate prints the full Turkish month name', () => {
    expect(formatDate(monday)).toBe('21 Eylül 2026');
    expect(formatDate(new Date(2026, 1, 3))).toBe('3 Şubat 2026');
    expect(formatDate(mondayIso)).toBe('21 Eylül 2026');
  });

  it('formatDate uses the local day for an ISO string late in the UTC day', () => {
    expect(formatDate('2026-09-20T21:30:00Z')).toBe('21 Eylül 2026');
  });

  it('formatDateMedium prints the abbreviated month and the year', () => {
    expect(formatDateMedium(monday)).toBe('21 Eyl 2026');
    expect(formatDateMedium('2026-08-04T09:00:00Z')).toBe('4 Ağu 2026');
  });

  it('formatDateTime prints the numeric date and time', () => {
    expect(formatDateTime(new Date(2026, 0, 11, 18, 42))).toBe('11.01.2026 18:42');
    expect(formatDateTime('2026-01-11T15:42:00Z')).toBe('11.01.2026 18:42');
  });

  it('formatDateShort prints day and abbreviated month', () => {
    expect(formatDateShort(monday)).toBe('21 Eyl');
    expect(formatDateShort('2026-12-01T10:00:00Z')).toBe('1 Ara');
  });

  it('formatWeekday prints the two-letter Turkish day name', () => {
    expect(formatWeekday(monday)).toBe('Pt');
    expect(formatWeekday('2026-09-23T10:00:00Z')).toBe('Ça');
    expect(formatWeekday(new Date(2026, 8, 27))).toBe('Pz');
  });
});
