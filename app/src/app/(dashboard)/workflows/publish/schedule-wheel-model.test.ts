import { describe, expect, it } from 'vitest';

import { HOURS, MINUTES, localOf, partsOf, scheduleDays } from './schedule-wheel-model';

describe('the schedule wheels', () => {
  it('show a morning time on a twelve-hour clock', () => {
    expect(partsOf('2026-11-19T09:30')).toEqual({ day: '2026-11-19', hour: '9', minute: '30', period: 'am' });
  });

  it('show noon as twelve in the afternoon and midnight as twelve in the morning', () => {
    expect(partsOf('2026-11-19T12:00')).toMatchObject({ hour: '12', period: 'pm' });
    expect(partsOf('2026-11-19T00:05')).toMatchObject({ hour: '12', minute: '05', period: 'am' });
  });

  it('read a minute between two fives as the five before it', () => {
    expect(partsOf('2026-11-19T18:37')).toMatchObject({ hour: '6', minute: '35', period: 'pm' });
  });

  it('give the time back as the draft keeps it', () => {
    for (const local of ['2026-11-19T09:30', '2026-11-19T12:00', '2026-11-19T00:05', '2026-11-19T23:55']) {
      const parts = partsOf(local);
      expect(parts && localOf(parts)).toBe(local);
    }
  });

  it('refuse what is not a local date and time', () => {
    expect(partsOf('')).toBeNull();
    expect(partsOf('2026-11-19 09:30')).toBeNull();
  });

  it('offer the hours one to twelve and the minutes in fives', () => {
    expect(HOURS).toHaveLength(12);
    expect(HOURS[0]).toBe('1');
    expect(MINUTES).toEqual(['00', '05', '10', '15', '20', '25', '30', '35', '40', '45', '50', '55']);
  });

  it('offer every day from today to the last day of the window, once each', () => {
    const now = new Date(2026, 10, 18, 22, 0).getTime();
    const days = scheduleDays(now, 29 * 24 * 3600_000);
    expect(days[0]).toBe('2026-11-18');
    expect(days.at(-1)).toBe('2026-12-17');
    expect(days).toHaveLength(30);
    expect(new Set(days).size).toBe(days.length);
  });
});
