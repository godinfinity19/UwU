import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { fail, ok, type Failure, type Found } from '@/lib/action-result';
import type { Publication } from '@/lib/publishing/publications';

import { CLIPS_POLL_MS } from './clips-model';
import { READ_LIMIT_MS } from './follow-reads';
import type { RunPublishing } from './publish-actions';
import { ADVANCE_EVERY_MS, ADVANCE_LIMIT_MS, followPublishing, LIVE_REREAD_MIN_MS, type PublishingTrouble } from './publishing-follow';

/**
 * A run's publishing followed by its page (ADR-169, amended): where each clip went, read over HTTP and asked again
 * while a platform works. What is promised: a request that hangs holds nothing else and is let go of; an answer asked
 * for before a later one never replaces it; and what failed is asked again by itself.
 */

const NOW = Date.parse('2026-12-22T06:00:00.000Z');
const publication = (status: Publication['status'], scheduledFor: string | null = null): Publication => ({
  id: 'p1', runId: 'r1', clipNumber: 1, accountId: 'a1', status, error: null, permalink: null, scheduledFor,
} as Publication);
const reading = (...publications: Publication[]): Found<RunPublishing> => ok({ accounts: [], publications, drafts: [] });
const MOVING = reading(publication('processing'));
const UP = reading(publication('published'));

type Answer<T> = Found<T> | Failure;
type Asked<T> = { readonly give: (answer: Answer<T>) => void; readonly drop: (error: Error) => void; readonly signal: AbortSignal | null };

/** Requests that wait until the test answers them. */
function requests<T>(): { ask: (signal?: AbortSignal) => Promise<Answer<T>>; asked: Asked<T>[] } {
  const asked: Asked<T>[] = [];
  return {
    asked,
    ask: (signal) => new Promise((resolve, reject) => asked.push({ give: resolve, drop: reject, signal: signal ?? null })),
  };
}

function page(mayPost = true) {
  const reads = requests<RunPublishing>();
  const advances = requests<{ publications: readonly Publication[] }>();
  const heard: string[] = [];
  const troubles: PublishingTrouble[] = [];
  let visible = true;
  const follow = followPublishing({
    read: reads.ask,
    advance: mayPost ? () => advances.ask() : null,
    heard: (state) => heard.push(state.publications.map((one) => one.status).join(' ')),
    troubled: (trouble) => troubles.push(trouble),
    isVisible: () => visible,
  });
  return { follow, reads: reads.asked, advances: advances.asked, heard, troubles, hide: () => (visible = false), show: () => (visible = true) };
}

const pass = (ms: number): Promise<unknown> => vi.advanceTimersByTimeAsync(ms);
const settle = (): Promise<unknown> => pass(0);

describe('a run’s publishing, followed by its page', () => {
  beforeEach(() => void vi.useFakeTimers({ now: NOW }));
  afterEach(() => void vi.useRealTimers());

  it('is read as the page shows, and never again by itself when nothing moves', async () => {
    const p = page();
    p.reads[0]?.give(UP);
    await settle();
    expect(p.heard).toEqual(['published']);
    // the read's own time limit went with it: a browser's timers were cleared the way a browser takes (ME-308)
    expect(vi.getTimerCount()).toBe(0);
    await pass(10 * 60_000);
    expect(p.reads).toHaveLength(1);
    expect(p.advances).toHaveLength(0);
  });

  it('asks the server to move what a platform works on, every fifteen seconds until nothing moves', async () => {
    const p = page();
    p.reads[0]?.give(MOVING);
    await pass(ADVANCE_EVERY_MS - 1);
    expect(p.advances).toHaveLength(0);
    await pass(1);
    expect(p.advances).toHaveLength(1);
    p.advances[0]?.give(ok({ publications: [publication('processing')] }));
    await pass(ADVANCE_EVERY_MS);
    p.advances[1]?.give(ok({ publications: [publication('published')] }));
    await pass(10 * ADVANCE_EVERY_MS);
    expect(p.advances).toHaveLength(2);
    expect(p.heard).toEqual(['processing', 'processing', 'published']);
  });

  it('asks nothing for one that waits for its time until the time has come', async () => {
    const p = page();
    p.reads[0]?.give(reading(publication('scheduled', new Date(NOW + 2 * ADVANCE_EVERY_MS + 1).toISOString())));
    await pass(2 * ADVANCE_EVERY_MS);
    expect(p.advances).toHaveLength(0);
    await pass(ADVANCE_EVERY_MS);
    expect(p.advances).toHaveLength(1);
  });

  it('asks nothing while the page is hidden, and nothing ever for a person who may not post', async () => {
    const p = page();
    const viewer = page(false);
    p.hide();
    for (const one of [p, viewer]) one.reads[0]?.give(MOVING);
    await pass(4 * ADVANCE_EVERY_MS);
    expect([p.advances.length, viewer.advances.length]).toEqual([0, 0]);
    p.show();
    await pass(ADVANCE_EVERY_MS);
    expect([p.advances.length, viewer.advances.length]).toEqual([1, 0]);
    expect(viewer.troubles).toEqual([]);
  });

  it('never asks twice at once, and lets go of one that hangs without cutting it off: its answer is dropped', async () => {
    const p = page();
    p.reads[0]?.give(MOVING);
    await pass(ADVANCE_EVERY_MS);
    // an answer taken while the first is out sets no second one beside it
    p.follow.replace([publication('processing')]);
    await pass(ADVANCE_LIMIT_MS - 1);
    expect(p.advances).toHaveLength(1);
    await pass(1 + ADVANCE_EVERY_MS);
    expect(p.advances).toHaveLength(2);
    expect(p.advances[0]?.signal).toBeNull();
    expect(p.troubles).toMatchObject([{ asked: 'advance', timedOut: true, streak: 1 }]);
    p.advances[0]?.give(ok({ publications: [publication('failed')] }));
    await settle();
    expect(p.heard).toEqual(['processing', 'processing']);
  });

  it('goes on asking after one that failed, and tells of it on the third in a row', async () => {
    const p = page();
    p.reads[0]?.give(MOVING);
    for (const n of [0, 1, 2, 3]) {
      await pass(ADVANCE_EVERY_MS);
      if (n === 1) p.advances[n]?.give(fail('err.unexpected'));
      else p.advances[n]?.drop(new TypeError('Failed to fetch'));
    }
    await settle();
    expect(p.advances).toHaveLength(4);
    expect(p.troubles).toMatchObject([{ asked: 'advance', timedOut: false, streak: 3 }]);
    await pass(ADVANCE_EVERY_MS);
    p.advances[4]?.give(ok({ publications: [publication('published')] }));
    await settle();
    expect(p.heard).toEqual(['processing', 'published']);
  });

  it('reads again after a change elsewhere, a burst of them once and never sooner than three seconds after its last read', async () => {
    const p = page();
    p.reads[0]?.give(MOVING);
    await pass(1_000);
    p.follow.changed();
    p.follow.changed();
    await pass(LIVE_REREAD_MIN_MS - 1_001);
    expect(p.reads).toHaveLength(1);
    await pass(1);
    expect(p.reads).toHaveLength(2);
    p.reads[1]?.give(UP);
    await pass(60_000);
    expect(p.reads).toHaveLength(2);
    p.follow.changed();
    await settle();
    expect(p.reads).toHaveLength(3);
  });

  it('reads once more after a change that came while it was reading: that read may have looked before it', async () => {
    const p = page();
    p.follow.changed();
    await pass(LIVE_REREAD_MIN_MS);
    expect(p.reads).toHaveLength(1);
    p.reads[0]?.give(MOVING);
    await settle();
    expect(p.reads).toHaveLength(2);
  });

  it('answers a reload once a read that began after it has ended, whatever the read said', async () => {
    const p = page();
    let done = 0;
    void p.follow.reload().then(() => (done += 1));
    p.reads[0]?.give(MOVING);
    await settle();
    expect([p.reads.length, done]).toEqual([2, 0]);
    p.reads[1]?.drop(new TypeError('Failed to fetch'));
    await settle();
    expect(done).toBe(1);
  });

  it('keeps what an action answered over a read asked for before it, and reads again to settle it', async () => {
    const p = page();
    p.reads[0]?.give(reading(publication('scheduled', new Date(NOW + 3_600_000).toISOString())));
    await settle();
    void p.follow.reload();
    p.follow.replace([]);
    p.reads[1]?.give(reading(publication('scheduled', new Date(NOW + 3_600_000).toISOString())));
    await settle();
    expect(p.heard).toEqual(['scheduled', '']);
    await pass(LIVE_REREAD_MIN_MS);
    p.reads[2]?.give(reading());
    await settle();
    expect(p.heard).toEqual(['scheduled', '', '']);
  });

  it('keeps a read over an advance asked for before it, and reads again to settle it', async () => {
    const p = page();
    p.reads[0]?.give(MOVING);
    await pass(ADVANCE_EVERY_MS);
    void p.follow.reload();
    p.reads[1]?.give(UP);
    await settle();
    p.advances[0]?.give(ok({ publications: [publication('processing')] }));
    await settle();
    expect(p.heard).toEqual(['processing', 'published']);
    await pass(LIVE_REREAD_MIN_MS);
    expect(p.reads).toHaveLength(3);
  });

  it('gives up a read that hangs, and reads again by itself until one works', async () => {
    const p = page();
    await pass(READ_LIMIT_MS);
    expect(p.reads[0]?.signal?.aborted).toBe(true);
    expect(p.troubles).toMatchObject([{ asked: 'read', timedOut: true }]);
    await pass(CLIPS_POLL_MS);
    expect(p.reads).toHaveLength(2);
    p.reads[1]?.give(UP);
    await settle();
    expect(p.heard).toEqual(['published']);
  });

  it('has nothing to replace before its first read', async () => {
    const p = page();
    p.follow.replace([publication('published')]);
    p.reads[0]?.give(MOVING);
    await settle();
    expect(p.heard).toEqual(['processing']);
  });

  it('once stopped, never asks for what was still moving', async () => {
    const p = page();
    p.reads[0]?.give(MOVING);
    await settle();
    p.follow.stop();
    await pass(2 * ADVANCE_EVERY_MS);
    expect(p.advances).toHaveLength(0);
  });

  it('once stopped, gives up the read under way, asks nothing more, and hears no late answer', async () => {
    const p = page();
    p.reads[0]?.give(MOVING);
    await pass(ADVANCE_EVERY_MS);
    let reloaded = false;
    void p.follow.reload().then(() => (reloaded = true));
    p.follow.changed();
    p.follow.stop();
    expect(p.reads[1]?.signal?.aborted).toBe(true);
    p.reads[1]?.give(UP);
    p.advances[0]?.give(ok({ publications: [publication('published')] }));
    p.follow.changed();
    p.follow.replace([]);
    await pass(10 * ADVANCE_EVERY_MS);
    expect(p.heard).toEqual(['processing']);
    expect([p.reads.length, p.advances.length]).toEqual([2, 1]);
    expect(reloaded).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });
});
