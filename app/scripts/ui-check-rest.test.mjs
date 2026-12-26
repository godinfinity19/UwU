// Run with `npm run deploy:test` (app/). What the UI gate takes for a page at rest, on a page that draws its frames on a
// clock of its own, and which of axe's findings it takes for the page's.
import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';

import { REST_LOOKS, comesToRest, standing } from './ui-check-rest.mjs';

const LIMIT_MS = 4_000;
const ours = { document: globalThis.document, requestAnimationFrame: globalThis.requestAnimationFrame };
afterEach(() => Object.assign(globalThis, ours));

/**
 * A page that draws a frame when it is asked for one, `frameMs` apart on the test's own clock, and says which frames it was asked on.
 *
 * @param {(frame: number) => object[]} movesOn the animations of each frame, counted from the moment the page is first asked
 */
function pageDrawing(movesOn) {
  const page = { frame: 0, asked: /** @type {number[]} */ ([]) };
  globalThis.document = /** @type {any} */ ({
    getAnimations: () => {
      page.asked.push(page.frame);
      return movesOn(page.frame);
    },
  });
  globalThis.requestAnimationFrame = (draw) =>
    /** @type {any} */ (setImmediate(() => {
      page.frame += 1;
      draw(page.frame);
    }));
  return page;
}

const running = (iterations = 1) => ({ playState: 'running', effect: { getComputedTiming: () => ({ iterations }) } });
const ended = { playState: 'finished', effect: { getComputedTiming: () => ({ iterations: 1 }) } };

describe('when the UI gate takes a page for one at rest', () => {
  it('is once nothing has moved on any of its looks in a row', async () => {
    const page = pageDrawing(() => [ended]);
    assert.equal(await comesToRest({ looks: REST_LOOKS, limitMs: LIMIT_MS }), true);
    assert.deepEqual(page.asked, [0, 1, 2, 3, 4]);
  });

  it('waits for what a scroll started: the bar\'s title begins to leave on the second frame after it', async () => {
    const page = pageDrawing((frame) => (frame >= 2 && frame < 20 ? [running()] : []));
    assert.equal(await comesToRest({ looks: REST_LOOKS, limitMs: LIMIT_MS }), true);
    assert.equal(page.frame, 20 + REST_LOOKS - 1);
  });

  it('does not wait for what never ends, like the drift of the sky', async () => {
    const page = pageDrawing(() => [running(Infinity)]);
    assert.equal(await comesToRest({ looks: REST_LOOKS, limitMs: LIMIT_MS }), true);
    assert.equal(page.frame, REST_LOOKS - 1);
  });

  it('gives up on a page that never comes to rest, and stops asking it', async () => {
    const page = pageDrawing(() => [running()]);
    assert.equal(await comesToRest({ looks: REST_LOOKS, limitMs: 30 }), false);
    const { frame } = page;
    await new Promise((done) => setTimeout(done, 20));
    assert.ok(page.frame <= frame + 1, `asked for ${page.frame - frame} more frames`);
  });

  it('gives up on a page that draws no frame at all', async () => {
    pageDrawing(() => []);
    globalThis.requestAnimationFrame = () => 0;
    assert.equal(await comesToRest({ looks: REST_LOOKS, limitMs: 30 }), false);
  });
});

describe('which of axe\'s findings the UI gate takes for the page\'s', () => {
  const [contrast, passing, late] = ['axe color-contrast (serious): .chip', 'axe color-contrast (serious): :root', 'axe button-name (critical): .late'];

  /** @param {string[][]} looks what each look finds, one after the other */
  function pageFound(looks) {
    const page = { looked: 0, paused: 0 };
    return {
      page,
      found: standing(
        async () => looks[page.looked++] ?? assert.fail('looked more often than it had to'),
        async () => void (page.paused += 1),
      ),
    };
  }

  it('looks once at a page without any', async () => {
    const { page, found } = pageFound([[]]);
    assert.deepEqual(await found, []);
    assert.deepEqual(page, { looked: 1, paused: 0 });
  });

  it('says what the second look still sees', async () => {
    const { page, found } = pageFound([[contrast], [contrast]]);
    assert.deepEqual(await found, [contrast]);
    assert.deepEqual(page, { looked: 2, paused: 1 });
  });

  it('lets go of what the second look no longer sees', async () => {
    assert.deepEqual(await pageFound([[contrast, passing], [contrast]]).found, [contrast]);
    assert.deepEqual(await pageFound([[passing], []]).found, []);
  });

  it('looks once more at what only the second look saw, and lets go of it when it has passed', async () => {
    const { page, found } = pageFound([[late], [passing], []]);
    assert.deepEqual(await found, []);
    assert.deepEqual(page, { looked: 3, paused: 2 });
  });

  it('keeps what came late and stayed', async () => {
    assert.deepEqual(await pageFound([[contrast], [contrast, late], [contrast, late]]).found, [contrast, late]);
  });

  it('lets nothing off for not holding still: what its last look sees counts', async () => {
    assert.deepEqual(await pageFound([[contrast], [passing], [late]]).found, [late]);
  });
});
