import { describe, expect, it } from 'vitest';

import { nextDue, spanOf } from './calendar';

/**
 * When the daily report is due and which moments its day covers, by the clock on the customer's wall. The clock
 * changes of 2026 are the time zone database's: Cairo goes forward at midnight on Friday 24 April, so 00:00 to 00:59 is
 * not there, and back at the end of Thursday 29 October, so 23:00 to 23:59 comes twice; New York changes at 2 a.m. on 8
 * March and 1 November. A time that is not there, or comes twice, is read as RFC 5545 §3.3.5 reads it.
 */

const HOUR = 3_600_000;
const at = (iso: string): number => Date.parse(iso);
const due = (timeZone: string, time: string, after: string) => {
  const { day, at: moment } = nextDue({ timeZone, at: time }, at(after));
  return [day, new Date(moment).toISOString()];
};

describe('the next report due', () => {
  it('is the next time the wall clock shows the hour chosen, for the day before', () => {
    expect(due('Africa/Cairo', '08:00', '2026-12-24T05:59:59.999Z')).toEqual(['2026-12-23', '2026-12-24T06:00:00.000Z']);
    expect(due('Africa/Cairo', '08:00', '2026-12-24T06:00:00Z')).toEqual(['2026-12-24', '2026-12-25T06:00:00.000Z']);
    expect(due('Asia/Kathmandu', '00:15', '2026-12-31T18:30:00Z')).toEqual(['2027-01-01', '2027-01-01T18:30:00.000Z']);
  });

  it('keeps to the wall clock when Cairo’s changes, forward and back', () => {
    expect(due('Africa/Cairo', '08:00', '2026-04-23T06:00:00Z')).toEqual(['2026-04-23', '2026-04-24T05:00:00.000Z']);
    expect(due('Africa/Cairo', '08:00', '2026-10-29T05:00:00Z')).toEqual(['2026-10-29', '2026-10-30T06:00:00.000Z']);
  });

  it('comes once on a day whose hour is skipped, as much later as the clock went forward', () => {
    expect(due('Africa/Cairo', '00:30', '2026-04-23T12:00:00Z')).toEqual(['2026-04-23', '2026-04-23T22:30:00.000Z']);
    expect(due('Africa/Cairo', '00:30', '2026-04-23T22:30:00Z')).toEqual(['2026-04-24', '2026-04-24T21:30:00.000Z']);
    expect(due('America/New_York', '02:30', '2026-03-08T00:00:00Z')).toEqual(['2026-03-07', '2026-03-08T07:30:00.000Z']);
  });

  it('comes once on a day whose hour comes twice, the first time', () => {
    expect(due('Africa/Cairo', '23:30', '2026-10-29T12:00:00Z')).toEqual(['2026-10-28', '2026-10-29T20:30:00.000Z']);
    expect(due('Africa/Cairo', '23:30', '2026-10-29T20:30:00Z')).toEqual(['2026-10-29', '2026-10-30T21:30:00.000Z']);
    expect(due('America/New_York', '01:30', '2026-11-01T00:00:00Z')).toEqual(['2026-10-31', '2026-11-01T05:30:00.000Z']);
  });

  it('is not lost when the skipped hour carries it past midnight, as in Nuuk', () => {
    expect(due('America/Nuuk', '23:30', '2026-03-29T01:10:00Z')).toEqual(['2026-03-27', '2026-03-29T01:30:00.000Z']);
  });

  it('comes once for each day of a year, always ahead, wherever the clocks change', () => {
    const zones = ['Africa/Cairo', 'America/New_York', 'Australia/Lord_Howe', 'America/Nuuk', 'Asia/Beirut', 'America/Havana', 'UTC'];
    for (const timeZone of zones) {
      for (const time of ['00:00', '01:30', '02:15', '23:30']) {
        let last = nextDue({ timeZone, at: time }, at('2025-12-31T00:00:00Z'));
        for (let count = 0; count < 366; count += 1) {
          const next = nextDue({ timeZone, at: time }, last.at);
          expect(Date.parse(next.day) - Date.parse(last.day), `${timeZone} ${time} after ${last.day}`).toBe(24 * HOUR);
          expect(Math.abs(next.at - last.at - 24 * HOUR), `${timeZone} ${time} after ${last.day}`).toBeLessThanOrEqual(HOUR);
          last = next;
        }
      }
    }
  });
});

describe('the moments a day covers', () => {
  const hours = (timeZone: string, day: string): number => {
    const { from, until } = spanOf(day, timeZone);
    return (until - from) / HOUR;
  };

  it('run from one midnight to the next, 23 or 25 hours when the clocks change', () => {
    expect(spanOf('2026-04-24', 'Africa/Cairo')).toEqual({ from: at('2026-04-23T22:00:00Z'), until: at('2026-04-24T21:00:00Z') });
    expect(spanOf('2026-10-29', 'Africa/Cairo')).toEqual({ from: at('2026-10-28T21:00:00Z'), until: at('2026-10-29T22:00:00Z') });
    expect(hours('Africa/Cairo', '2026-12-24')).toBe(24);
    expect(hours('America/New_York', '2026-03-08')).toBe(23);
    // A change both sets of zone rules know: 2026f has none for Cuba in November 2026, where 2026e had one.
    expect(hours('America/Havana', '2025-11-02')).toBe(25);
  });

  it('leave no moment out and count none twice, through every change', () => {
    for (const timeZone of ['Africa/Cairo', 'Asia/Beirut', 'America/Havana', 'America/Nuuk', 'Pacific/Apia']) {
      let until = spanOf('2011-06-01', timeZone).until;
      for (let day = Date.parse('2011-06-02'); day < Date.parse('2012-06-01'); day += 24 * HOUR) {
        const span = spanOf(new Date(day).toISOString().slice(0, 10), timeZone);
        expect(span.from, `${timeZone} ${new Date(day).toISOString()}`).toBe(until);
        until = span.until;
      }
    }
  });
});
