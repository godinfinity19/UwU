import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { describe, it } from 'node:test';

import { openContext, READER_ZONE } from './ui-check-reader.mjs';

/** A browser that only writes down what each context was opened with. */
function browser() {
  /** @type {Record<string, unknown>[]} */
  const opened = [];
  return { opened, newContext: async (/** @type {Record<string, unknown>} */ options) => (opened.push(options), { options }) };
}

/** How far a zone's wall clock stands from UTC at an instant, in minutes, read from the runtime's own zone data. */
function minutesFromUtc(zone, at) {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' }).formatToParts(at);
  const of = (/** @type {string} */ type) => Number(parts.find((part) => part.type === type)?.value);
  return (Date.UTC(of('year'), of('month') - 1, of('day'), of('hour'), of('minute')) - at.getTime()) / 60_000;
}

describe("the gate's browser is a reader whose clock is not the server's (BUG-128)", () => {
  it('opens every context in the reader zone, with what its caller asked for', async () => {
    const fake = browser();
    await openContext(fake, { viewport: { width: 390, height: 900 }, reducedMotion: 'reduce' });
    assert.deepEqual(fake.opened, [{ viewport: { width: 390, height: 900 }, reducedMotion: 'reduce', timezoneId: READER_ZONE }]);
  });

  it('lets no caller open a context in another zone', async () => {
    const fake = browser();
    await openContext(fake, { timezoneId: 'UTC' });
    assert.equal(fake.opened[0].timezoneId, READER_ZONE);
  });

  it('keeps a clock whose hour and whose minute both differ from UTC in every month of the year', () => {
    for (let month = 0; month < 12; month += 1) {
      const from = minutesFromUtc(READER_ZONE, new Date(Date.UTC(2027, month, 15, 12, 0)));
      assert.notEqual(Math.trunc(from / 60), 0, `the hour is UTC's in month ${month + 1}`);
      assert.notEqual(from % 60, 0, `the minute is UTC's in month ${month + 1}`);
    }
  });

  it('is the one door: no other script of the gate asks the browser for a context or a page itself', () => {
    const scripts = new URL('.', import.meta.url);
    const others = readdirSync(scripts).filter((name) => /^ui-check.*\.mjs$/.test(name) && !/^ui-check-reader(\.test)?\.mjs$/.test(name));
    assert.ok(others.includes('ui-check.mjs'));
    for (const name of others) {
      const source = readFileSync(new URL(name, scripts), 'utf8');
      assert.doesNotMatch(source, /\bbrowser\s*\.\s*new(Context|Page)\s*\(/, `${name} opens a context past openContext`);
    }
  });
});
