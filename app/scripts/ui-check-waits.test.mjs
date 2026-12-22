import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { ANSWER_CEILING_MS, ANSWER_FRAMES, ANSWER_MS, answered } from './ui-check-waits.mjs';

/** A page that draws a frame every `frameMs` and answers `after` ms from the start, on a clock of its own. */
function slowPage({ frameMs, after }) {
  let now = 1_000;
  const began = now;
  return {
    page: {
      holds: async (/** @type {number} */ ms) => {
        const at = began + after;
        if (at > now + ms) {
          now += ms;
          return false;
        }
        now = Math.max(now, at);
        return true;
      },
      frames: async () => Math.floor((now - began) / frameMs),
      now: () => now,
    },
    waited: () => now - began,
  };
}

describe('how long the UI gate waits for a page to answer a press (CL-252)', () => {
  it('goes on the moment the page answers', async () => {
    const { page, waited } = slowPage({ frameMs: 16, after: 40 });
    assert.equal(await answered(page), true);
    assert.equal(waited(), 40);
  });

  it('says a page that draws its frames and never answers did not, once the time is out', async () => {
    const { page, waited } = slowPage({ frameMs: 16, after: Infinity });
    assert.equal(await answered(page), false);
    assert.equal(waited(), ANSWER_MS);
  });

  it('gives a slow page its frames when its time is out first: focus came in after 3.9 s on a loaded machine, and it was right', async () => {
    const { page, waited } = slowPage({ frameMs: 200, after: 3_951 });
    assert.equal(await answered(page), true);
    assert.equal(waited(), 3_951);
  });

  it('says a slow page did not answer once its frames are drawn too', async () => {
    const { page, waited } = slowPage({ frameMs: 200, after: Infinity });
    assert.equal(await answered(page), false);
    assert.ok(waited() >= ANSWER_FRAMES * 200, `gave up after ${waited()} ms`);
    assert.ok(waited() < ANSWER_CEILING_MS);
  });

  it('ends on a page that draws no frame at all', async () => {
    const { page, waited } = slowPage({ frameMs: Infinity, after: Infinity });
    assert.equal(await answered(page), false);
    assert.ok(waited() >= ANSWER_CEILING_MS && waited() < ANSWER_CEILING_MS + ANSWER_MS, `gave up after ${waited()} ms`);
  });
});
