import {
  dayRange,
  durationInMinutes,
  fromDateKey,
  isSameDay,
  minutesSinceMidnight,
  toDateKey,
  weekDays,
  weekStart,
} from '../dates';

// The suite runs with TZ=Europe/Istanbul (UTC+3, no DST).

describe('toDateKey / fromDateKey', () => {
  it('formats a local date as yyyy-MM-dd', () => {
    expect(toDateKey(new Date(2026, 8, 21, 23, 59))).toBe('2026-09-21');
    expect(toDateKey(new Date(2026, 0, 5))).toBe('2026-01-05');
  });

  it('parses a key to local midnight', () => {
    expect(fromDateKey('2026-09-21')).toEqual(new Date(2026, 8, 21, 0, 0, 0, 0));
  });

  it.each(['2026-09-21', '2026-01-01', '2026-12-31', '2028-02-29'])('round-trips %s', (key) => {
    expect(toDateKey(fromDateKey(key))).toBe(key);
  });
});

describe('weekStart', () => {
  it('returns the previous Monday for a Sunday', () => {
    const sunday = new Date(2026, 8, 27, 15, 0);
    expect(weekStart(sunday)).toEqual(new Date(2026, 8, 21));
  });

  it('returns the same day at midnight for a Monday', () => {
    expect(weekStart(new Date(2026, 8, 21, 10, 0))).toEqual(new Date(2026, 8, 21));
  });

  it('crosses a month boundary', () => {
    expect(weekStart(new Date(2026, 9, 1))).toEqual(new Date(2026, 8, 28));
  });
});

describe('weekDays', () => {
  it('returns seven days from Monday to Sunday', () => {
    const days = weekDays(new Date(2026, 8, 23, 12, 0));
    expect(days.map(toDateKey)).toEqual([
      '2026-09-21',
      '2026-09-22',
      '2026-09-23',
      '2026-09-24',
      '2026-09-25',
      '2026-09-26',
      '2026-09-27',
    ]);
    expect(days[0]?.getDay()).toBe(1);
    expect(days[6]?.getDay()).toBe(0);
  });
});

describe('dayRange', () => {
  it('covers the local day as a half-open UTC range', () => {
    expect(dayRange(new Date(2026, 8, 21, 15, 0))).toEqual({
      start: '2026-09-20T21:00:00.000Z',
      end: '2026-09-21T21:00:00.000Z',
    });
  });

  it('gives the same range for any time within the day', () => {
    expect(dayRange(new Date(2026, 8, 21, 0, 0))).toEqual(
      dayRange(new Date(2026, 8, 21, 23, 59, 59)),
    );
  });
});

describe('isSameDay', () => {
  it('ignores the time of day', () => {
    expect(isSameDay(new Date(2026, 8, 21, 0, 0), new Date(2026, 8, 21, 23, 59))).toBe(true);
  });

  it('separates the two sides of midnight', () => {
    expect(isSameDay(new Date(2026, 8, 21, 23, 59), new Date(2026, 8, 22, 0, 0))).toBe(false);
  });
});

describe('minutesSinceMidnight', () => {
  it('counts minutes for a Date', () => {
    expect(minutesSinceMidnight(new Date(2026, 8, 21, 14, 30))).toBe(870);
    expect(minutesSinceMidnight(new Date(2026, 8, 21, 0, 0))).toBe(0);
  });

  it('uses local time for an ISO string', () => {
    expect(minutesSinceMidnight('2026-09-21T11:30:00Z')).toBe(870);
    expect(minutesSinceMidnight('2026-09-20T21:00:00Z')).toBe(0);
  });
});

describe('durationInMinutes', () => {
  it('measures a session within a day', () => {
    expect(durationInMinutes('2026-09-21T09:00:00+03:00', '2026-09-21T09:45:00+03:00')).toBe(45);
  });

  it('measures a range that crosses midnight', () => {
    expect(durationInMinutes('2026-09-21T23:30:00+03:00', '2026-09-22T00:15:00+03:00')).toBe(45);
  });

  it('compares instants, not wall-clock times, across offsets', () => {
    expect(durationInMinutes('2026-09-21T09:00:00+03:00', '2026-09-21T07:00:00Z')).toBe(60);
  });
});
