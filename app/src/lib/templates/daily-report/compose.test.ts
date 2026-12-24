import { describe, expect, it } from 'vitest';

import { composeReport } from './compose';
import { readRows, readSettings, type ReportSettings } from './settings';

/**
 * The report's text (`NewVisionRust/MASTER-PLAN.md` §9, second journey): the fields the customer chose, summed over the
 * day their own clock calls that day. The same rows and settings always give the same bytes.
 */

const settings: ReportSettings = {
  v: 1,
  timeZone: 'Africa/Cairo',
  at: '08:00',
  fields: ['returns', 'orders'],
  locale: 'en',
  destination: { kind: 'test', address: 'desk' },
};

const row = (iso: string, orders: number) => ({ at: Date.parse(iso), orders, items: orders * 2, returns: 1, messages: 0 });

describe('the text of a daily report', () => {
  it('sums the chosen fields over the rows of its day, and names the day and its time zone', () => {
    const rows = [row('2026-12-23T09:00:00Z', 5), row('2026-12-23T15:00:00Z', 7)];
    expect(composeReport({ day: '2026-12-23', settings, rows })).toEqual({
      name: 'daily-report-2026-12-23.txt',
      text: 'Daily operations report\nDay: 2026-12-23 (Africa/Cairo)\n\nOrders: 12\nReturns: 2\n',
    });
  });

  it('takes a day from one local midnight to the next, the 25 hours of a clock going back included', () => {
    const rows = [
      row('2026-10-28T20:59:59.999Z', 1_000),
      row('2026-10-28T21:00:00Z', 1),
      row('2026-10-29T21:59:59.999Z', 2),
      row('2026-10-29T22:00:00Z', 1_000),
    ];
    expect(composeReport({ day: '2026-10-29', settings, rows }).text).toContain('Orders: 3\n');
  });

  it('is the same text whatever order the rows and the fields came in', () => {
    const rows = [row('2026-12-23T09:00:00Z', 5), row('2026-12-23T15:00:00Z', 7)];
    const other = { day: '2026-12-23', settings: { ...settings, fields: ['orders', 'returns'] as const }, rows: [...rows].reverse() };
    expect(composeReport(other)).toEqual(composeReport({ day: '2026-12-23', settings, rows }));
  });

  it('says a day had nothing rather than read as a day of zeros', () => {
    expect(composeReport({ day: '2026-12-22', settings, rows: [row('2026-12-23T09:00:00Z', 5)] }).text).toBe(
      'Daily operations report\nDay: 2026-12-22 (Africa/Cairo)\n\nNothing was recorded on this day.\n',
    );
  });

  it('is written in Arabic for an Arabic reader, with the same digits', () => {
    const { text } = composeReport({ day: '2026-12-23', settings: { ...settings, locale: 'ar' }, rows: [row('2026-12-23T09:00:00Z', 5)] });
    expect(text).toBe('تقرير التشغيل اليومي\nاليوم: 2026-12-23 (Africa/Cairo)\n\nالطلبات: 5\nالمرتجعات: 1\n');
  });
});

describe('what a report is configured with and fed', () => {
  it('reads settings whole, and refuses a member it does not name', () => {
    expect(readSettings(settings)).toEqual(settings);
    expect(readSettings({ ...settings, script: 'rm' })).toBeNull();
    expect(readSettings({ ...settings, v: 2 })).toBeNull();
  });

  it('refuses a time zone nobody keeps, an hour no clock shows, and no field or one twice', () => {
    for (const wrong of [
      { timeZone: 'Africa/Atlantis' },
      { timeZone: '' },
      { at: '24:00' },
      { at: '8:00' },
      { fields: [] },
      { fields: ['orders', 'orders'] },
      { fields: ['profit'] },
      { destination: { kind: 'email', address: 'desk' } },
    ]) {
      expect(readSettings({ ...settings, ...wrong }), JSON.stringify(wrong)).toBeNull();
    }
  });

  it('reads rows of whole counts only, and no more than a day could hold', () => {
    const one = row('2026-12-23T09:00:00Z', 5);
    expect(readRows([one])).toEqual([one]);
    expect(readRows([{ ...one, orders: 0.5 }])).toBeNull();
    expect(readRows([{ ...one, orders: -1 }])).toBeNull();
    expect(readRows([{ ...one, customer: 'someone' }])).toBeNull();
    expect(readRows(Array.from({ length: 10_001 }, () => one))).toBeNull();
  });
});
