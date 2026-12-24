import { describe, expect, it } from 'vitest';

import type { PortabilityExportRow } from '@/types/db';

import { nextStep, type NextStep } from './next-step';
import { answered, started, taken, tooSoon, type ExportAnswer } from './transitions';

/**
 * The record after each thing that happens to an export: a worker takes its turn, Google starts it, says it is too
 * soon, or says how it is. Read back through `nextStep` where what matters is what follows.
 */

const at = (iso: string): number => Date.parse(iso);
const NOON = '2026-12-01T12:00:00.000Z';
const ADDRESSES = ['https://storage.googleapis.com/a?sig=1'];

const ROW: PortabilityExportRow = {
  id: 'export-1',
  org_id: 'org-1',
  grant_id: 'grant-1',
  state: 'asked',
  job_id: null,
  job_at: null,
  asked_at: NOON,
  checked_at: null,
  tries: 0,
  next_start_at: NOON,
  held_until: '2026-12-01T12:05:00.000Z',
  addresses_ciphertext: null,
  addresses_end_at: null,
  created_at: NOON,
  updated_at: NOON,
};
const RUNNING: PortabilityExportRow = { ...ROW, ...started(ROW, 'job-1', at(NOON)) };

const next = (last: PortabilityExportRow | null, nowMs: number): NextStep =>
  nextStep({ grant: { grant_ends_at: '2027-05-30T12:00:00.000Z' }, record: last, videoPublicAt: '2026-11-01T00:00:00.000Z', nowMs });

describe('a worker’s turn to call Google', () => {
  it('lasts five minutes, and a turn to start says when Google was asked', () => {
    const later = at('2026-12-02T12:00:00.000Z');
    expect(taken('ask', RUNNING, later)).toEqual({ held_until: '2026-12-02T12:05:00.000Z' });
    expect(taken('renew', RUNNING, later)).toEqual({ held_until: '2026-12-02T12:05:00.000Z' });
    expect(taken('start', { ...ROW, held_until: null }, later)).toEqual({ held_until: '2026-12-02T12:05:00.000Z', asked_at: '2026-12-02T12:00:00.000Z' });
  });

  it('keeps when Google was first asked if that answer never came, since the job recovered may be that ask’s', () => {
    // the row still carries the turn of a worker that never wrote what Google said
    const askedAgain = { ...ROW, ...taken('start', ROW, at('2026-12-01T12:10:00.000Z')) };
    const recovered = { ...askedAgain, ...started(askedAgain, 'job-of-the-first-ask', at('2026-12-01T12:10:01.000Z')) };
    expect(recovered.asked_at).toBe(NOON);
    expect(recovered.held_until).toBeNull();
  });

  it('counts a try before Google answers it, so a lost answer is still a try', () => {
    expect(taken('retry', { tries: 1, held_until: null }, at(NOON))).toMatchObject({ tries: 2 });
  });
});

describe('Google accepts an export', () => {
  it('keeps its job, lets the turn go, and says the next may start a day later', () => {
    expect(started(ROW, 'job-1', at('2026-12-01T12:00:02.000Z'))).toEqual({
      state: 'in-progress',
      job_id: 'job-1',
      job_at: '2026-12-01T12:00:02.000Z',
      checked_at: null,
      held_until: null,
      next_start_at: '2026-12-02T12:00:02.000Z',
    });
  });

  it('leaves the day counted from the first start when it is a try again', () => {
    const failed: PortabilityExportRow = { ...RUNNING, state: 'failed' };
    expect({ ...failed, ...started(failed, 'job-2', at('2026-12-01T20:00:00.000Z')) }).toMatchObject({ state: 'in-progress', job_id: 'job-2', job_at: '2026-12-01T20:00:00.000Z', next_start_at: '2026-12-02T12:00:00.000Z' });
  });
});

describe('Google says it is too soon', () => {
  it('waits for the instant it named, and starts then', () => {
    const row = { ...ROW, ...tooSoon(at('2026-12-02T07:30:00.000Z'), at(NOON)) };
    expect(next(row, at(NOON))).toEqual({ kind: 'wait', until: '2026-12-02T07:30:00.000Z' });
    expect(next(row, at('2026-12-02T07:30:00.000Z'))).toEqual({ kind: 'start' });
  });

  it('waits five minutes when the instant it named has passed, never asking again at once', () => {
    expect(tooSoon(at('2026-12-01T11:00:00.000Z'), at(NOON))).toEqual({ next_start_at: '2026-12-01T12:05:00.000Z', held_until: null });
  });

  it('never waits longer than Google’s own 24 hours, whatever instant it was told or could not read', () => {
    for (const named of [at('2999-01-01T00:00:00.000Z'), Number.NaN])
      expect(tooSoon(named, at(NOON))).toEqual({ next_start_at: '2026-12-02T12:00:00.000Z', held_until: null });
  });
});

describe('Google says how an export is', () => {
  const says = (answer: ExportAnswer, now: string, last = RUNNING) => answered(last, answer, at(now));

  it('is looked at again later while it is in progress', () => {
    expect(says({ state: 'in-progress', urls: [] }, '2026-12-01T12:05:00.000Z')).toEqual({
      state: 'in-progress',
      checked_at: '2026-12-01T12:05:00.000Z',
      held_until: null,
      addresses_end_at: null,
    });
  });

  it('gives addresses for six hours once it is complete, and again each time it is asked', () => {
    expect(says({ state: 'complete', urls: ADDRESSES }, '2026-12-01T13:00:00.000Z')).toMatchObject({ state: 'complete', addresses_end_at: '2026-12-01T19:00:00.000Z' });
    expect(says({ state: 'complete', urls: ADDRESSES }, '2026-12-03T13:00:00.000Z')).toMatchObject({ addresses_end_at: '2026-12-03T19:00:00.000Z' });
  });

  it('gives addresses no longer than Google keeps the data', () => {
    expect(says({ state: 'complete', urls: ADDRESSES }, '2026-12-15T10:00:00.000Z')).toMatchObject({ addresses_end_at: '2026-12-15T12:00:00.000Z' });
  });

  it('has failed when it is called complete and gives no address', () => {
    expect(says({ state: 'complete', urls: [] }, '2026-12-01T13:00:00.000Z')).toMatchObject({ state: 'failed', addresses_end_at: null });
  });

  it('has failed when it is still in progress after Google’s seven days, not a moment before', () => {
    expect(says({ state: 'in-progress', urls: [] }, '2026-12-08T11:59:59.999Z')).toMatchObject({ state: 'in-progress' });
    expect(says({ state: 'in-progress', urls: [] }, '2026-12-08T12:00:00.000Z')).toMatchObject({ state: 'failed' });
  });

  it('keeps Google’s own word when it failed or was cancelled', () => {
    for (const state of ['failed', 'cancelled'] as const) expect(says({ state, urls: [] }, '2026-12-01T13:00:00.000Z')).toMatchObject({ state, addresses_end_at: null });
  });
});

describe('a whole export', () => {
  /** more than four jobs of seven days take, looked at every hour, with the wait before every look */
  const TURNS_MAX = 2000;

  /** An export followed from its first ask with `answer` as Google's every state, until something is said to the waiting video. */
  function follow(answer: ExportAnswer): { readonly end: NextStep; readonly calls: readonly string[] } {
    const calls: string[] = [];
    let row: PortabilityExportRow | null = null;
    let nowMs = at(NOON);
    for (let turn = 0; turn < TURNS_MAX; turn += 1) {
      const step = next(row, nowMs);
      if (step.kind === 'use' || step.kind === 'give-up') return { end: step, calls };
      if (step.kind === 'wait') {
        nowMs = at(step.until);
        continue;
      }
      calls.push(step.kind);
      const held: PortabilityExportRow = { ...(row ?? ROW), ...taken(step.kind, row ?? ROW, nowMs) };
      const change = step.kind === 'start' || step.kind === 'retry' ? started(held, `job-${calls.length}`, nowMs) : answered(held, answer, nowMs);
      row = { ...held, ...change };
    }
    throw new Error('the export never ended');
  }

  it('is used after one start and one look when Google is quick', () => {
    expect(follow({ state: 'complete', urls: ADDRESSES })).toMatchObject({ end: { kind: 'use' }, calls: ['start', 'ask'] });
  });

  it('ends in a word after one start and three tries when Google always fails', () => {
    const { end, calls } = follow({ state: 'failed', urls: [] });
    expect(end).toMatchObject({ kind: 'give-up', word: 'export-failed' });
    expect(calls.filter((call) => call !== 'ask')).toEqual(['start', 'retry', 'retry', 'retry']);
  });

  it('ends in a word when Google never finishes', () => {
    expect(follow({ state: 'in-progress', urls: [] }).end).toMatchObject({ kind: 'give-up', word: 'export-failed' });
  });
});
