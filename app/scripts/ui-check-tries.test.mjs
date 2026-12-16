import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { measuredOnceMore, PAGE_TRIES } from './ui-check-tries.mjs';

/** A page that only knows it was closed, and the pages opened so far. */
function pages() {
  /** @type {{ id: number, closed: boolean }[]} */
  const opened = [];
  const open = async () => {
    const page = { id: opened.length + 1, closed: false, close: async () => { page.closed = true; } };
    opened.push(page);
    return page;
  };
  return { opened, open };
}

/** What Playwright throws when a step outlives its time: a first line, then its call log. */
class TimeoutError extends Error {
  name = 'TimeoutError';
}
const stalled = () => new TimeoutError('page.screenshot: Timeout 30000ms exceeded.\nCall log:\n  - taking page screenshot');

describe('a page measured once more when its first look threw (W-195)', () => {
  it('measures once, on one page it closes, when the first look answers', async () => {
    const { opened, open } = pages();
    /** @type {string[]} */
    const heard = [];
    const findings = await measuredOnceMore(open, async () => ['a finding'], (why) => heard.push(why));
    assert.deepEqual(findings, ['a finding']);
    assert.equal(opened.length, 1);
    assert.equal(opened[0].closed, true);
    assert.deepEqual(heard, []);
  });

  it('opens a page of its own and measures again when the first look stalls, and says what stalled, its first line only', async () => {
    const { opened, open } = pages();
    /** @type {string[]} */
    const heard = [];
    /** @type {number[]} */
    const measuredOn = [];
    const findings = await measuredOnceMore(
      open,
      async (page) => {
        measuredOn.push(page.id);
        if (page.id === 1) throw stalled();
        return [];
      },
      (why) => heard.push(why),
    );
    assert.deepEqual(findings, []);
    assert.deepEqual(measuredOn, [1, 2]);
    assert.deepEqual(opened.map((page) => page.closed), [true, true]);
    assert.deepEqual(heard, ['TimeoutError: page.screenshot: Timeout 30000ms exceeded.']);
  });

  it('throws what the last look threw when every look throws, and never looks a third time', async () => {
    const { opened, open } = pages();
    /** @type {string[]} */
    const heard = [];
    let looks = 0;
    await assert.rejects(
      measuredOnceMore(
        open,
        async () => {
          looks += 1;
          throw new Error(`look ${looks} failed`);
        },
        (why) => heard.push(why),
      ),
      { message: `look ${PAGE_TRIES} failed` },
    );
    assert.equal(PAGE_TRIES, 2);
    assert.equal(looks, PAGE_TRIES);
    assert.equal(opened.length, PAGE_TRIES);
    assert.ok(opened.every((page) => page.closed));
    assert.deepEqual(heard, ['Error: look 1 failed']);
  });
});
