import { describe, expect, it } from 'vitest';

import type { PortabilityExportRow } from '@/types/db';

import { nextStep, type NextStep } from './next-step';

/**
 * What to do next for a video that waits for its person's export, from the record and the hour: every state an export
 * can be in, and each limit of Google's a moment before it and at it.
 */

const at = (iso: string): number => Date.parse(iso);
const ASKED = '2026-12-01T00:00:00.000Z';
const PUBLIC_BEFORE = '2026-11-01T00:00:00.000Z';
const GRANT = { grant_ends_at: '2026-12-31T00:00:00.000Z' };

const record = (values: Partial<PortabilityExportRow>): PortabilityExportRow => ({
  id: 'export-1',
  org_id: 'org-1',
  grant_id: 'grant-1',
  state: 'asked',
  job_id: null,
  job_at: null,
  asked_at: ASKED,
  checked_at: null,
  tries: 0,
  next_start_at: ASKED,
  held_until: null,
  addresses_ciphertext: null,
  addresses_end_at: null,
  created_at: ASKED,
  updated_at: ASKED,
  ...values,
});

const running = (values: Partial<PortabilityExportRow> = {}) => record({ state: 'in-progress', job_id: 'job-1', job_at: ASKED, next_start_at: '2026-12-02T00:00:00.000Z', ...values });
const complete = (values: Partial<PortabilityExportRow> = {}) =>
  running({ state: 'complete', checked_at: '2026-12-01T03:00:00.000Z', addresses_ciphertext: 'sealed', addresses_end_at: '2026-12-01T09:00:00.000Z', ...values });
const failed = (values: Partial<PortabilityExportRow> = {}) => running({ state: 'failed', checked_at: '2026-12-01T03:00:00.000Z', ...values });

const step = (last: PortabilityExportRow | null, now: string, more: { grant?: { grant_ends_at: string | null }; videoPublicAt?: string } = {}): NextStep =>
  nextStep({ grant: more.grant ?? GRANT, record: last, videoPublicAt: more.videoPublicAt ?? PUBLIC_BEFORE, nowMs: at(now) });

const wait = (until: string): NextStep => ({ kind: 'wait', until });

describe('an export not accepted by Google yet', () => {
  it('starts the first export of a grant', () => {
    expect(step(null, ASKED)).toEqual({ kind: 'start' });
  });

  it('waits until the hour Google named when it was too soon, and starts at that hour', () => {
    const tooSoon = record({ next_start_at: '2026-12-02T00:00:00.000Z' });
    expect(step(tooSoon, '2026-12-01T23:59:59.999Z')).toEqual(wait('2026-12-02T00:00:00.000Z'));
    expect(step(tooSoon, '2026-12-02T00:00:00.000Z')).toEqual({ kind: 'start' });
  });

  it('waits while another worker is asking, and starts again when that one never came back', () => {
    const held = record({ held_until: '2026-12-01T00:05:00.000Z' });
    expect(step(held, '2026-12-01T00:04:59.999Z')).toEqual(wait('2026-12-01T00:05:00.000Z'));
    expect(step(held, '2026-12-01T00:05:00.000Z')).toEqual({ kind: 'start' });
  });
});

describe('an export Google is preparing', () => {
  it('asks how it is five minutes after it started, not before', () => {
    expect(step(running(), '2026-12-01T00:04:59.999Z')).toEqual(wait('2026-12-01T00:05:00.000Z'));
    expect(step(running(), '2026-12-01T00:05:00.000Z')).toEqual({ kind: 'ask' });
  });

  it('asks less often the longer it takes, an hour apart at most', () => {
    expect(step(running({ checked_at: '2026-12-01T02:00:00.000Z' }), '2026-12-01T02:10:00.000Z')).toEqual(wait('2026-12-01T02:30:00.000Z'));
    expect(step(running({ checked_at: '2026-12-03T00:00:00.000Z' }), '2026-12-03T00:59:59.999Z')).toEqual(wait('2026-12-03T01:00:00.000Z'));
    expect(step(running({ checked_at: '2026-12-03T00:00:00.000Z' }), '2026-12-03T01:00:00.000Z')).toEqual({ kind: 'ask' });
  });

  it('is asked by one worker at a time', () => {
    expect(step(running({ held_until: '2026-12-01T00:10:00.000Z' }), '2026-12-01T00:06:00.000Z')).toEqual(wait('2026-12-01T00:10:00.000Z'));
  });
});

describe('a finished export', () => {
  it('is used until its addresses end, and they are renewed from that moment', () => {
    expect(step(complete(), '2026-12-01T08:59:59.999Z')).toEqual({ kind: 'use', until: '2026-12-01T09:00:00.000Z' });
    expect(step(complete(), '2026-12-01T09:00:00.000Z')).toEqual({ kind: 'renew' });
  });

  it('stays in use while a worker holds it, and is waited for once its addresses ended and are being renewed', () => {
    const held = { held_until: '2026-12-01T09:05:00.000Z' };
    expect(step(complete(held), '2026-12-01T08:59:00.000Z')).toEqual({ kind: 'use', until: '2026-12-01T09:00:00.000Z' });
    expect(step(complete(held), '2026-12-01T09:01:00.000Z')).toEqual(wait('2026-12-01T09:05:00.000Z'));
  });

  it('serves videos for the 14 days Google keeps it, then another export is started', () => {
    expect(step(complete(), '2026-12-14T23:59:59.999Z')).toEqual({ kind: 'renew' });
    expect(step(complete(), '2026-12-15T00:00:00.000Z')).toEqual({ kind: 'start' });
  });

  it('serves every video that was public when it was asked for, and one made public later waits for the next', () => {
    const now = '2026-12-01T05:00:00.000Z';
    expect(step(complete(), now, { videoPublicAt: ASKED })).toMatchObject({ kind: 'use' });
    const later = { videoPublicAt: '2026-12-01T00:00:00.001Z' };
    expect(step(complete(), now, later)).toEqual(wait('2026-12-02T00:00:00.000Z'));
    expect(step(complete(), '2026-12-01T23:59:59.999Z', later)).toEqual(wait('2026-12-02T00:00:00.000Z'));
    expect(step(complete(), '2026-12-02T00:00:00.000Z', later)).toEqual({ kind: 'start' });
  });
});

describe('an export that failed', () => {
  it('is tried again up to its third try', () => {
    for (const tries of [0, 1, 2]) expect(step(failed({ tries }), '2026-12-01T03:00:00.000Z')).toEqual({ kind: 'retry' });
  });

  it('waits for the answer to its third try, then gives up with when it may be asked for again', () => {
    const third = failed({ tries: 3, held_until: '2026-12-01T03:05:00.000Z' });
    expect(step(third, '2026-12-01T03:01:00.000Z')).toEqual(wait('2026-12-01T03:05:00.000Z'));
    expect(step(third, '2026-12-01T03:05:00.000Z')).toEqual({ kind: 'give-up', word: 'export-failed', again: '2026-12-02T03:00:00.000Z' });
  });

  it('gives up even when the 24 hours passed long before its last failure, and starts another a day after it', () => {
    const slow = failed({ tries: 3, checked_at: '2026-12-06T12:00:00.000Z' });
    expect(step(slow, '2026-12-06T12:00:00.000Z')).toEqual({ kind: 'give-up', word: 'export-failed', again: '2026-12-07T12:00:00.000Z' });
    expect(step(slow, '2026-12-07T11:59:59.999Z')).toMatchObject({ kind: 'give-up' });
    expect(step(slow, '2026-12-07T12:00:00.000Z')).toEqual({ kind: 'start' });
  });

  it('is given up at once when Google never made a job of it, since there is nothing to try again', () => {
    expect(step(failed({ job_id: null, job_at: null }), '2026-12-01T03:00:00.000Z')).toMatchObject({ kind: 'give-up', word: 'export-failed' });
  });

  it('is given up when it was cancelled, which Google does not try again', () => {
    const cancelled = failed({ state: 'cancelled' });
    expect(step(cancelled, '2026-12-01T04:00:00.000Z')).toEqual({ kind: 'give-up', word: 'export-cancelled', again: '2026-12-02T03:00:00.000Z' });
    expect(step(cancelled, '2026-12-02T03:00:00.000Z')).toEqual({ kind: 'start' });
  });
});

describe('the end of the grant', () => {
  const ENDED: NextStep = { kind: 'give-up', word: 'grant-ended', again: null };

  it('stops everything at the moment it ends, a finished export with living addresses among them', () => {
    const lastDay = complete({ asked_at: '2026-12-30T20:00:00.000Z', job_at: '2026-12-30T20:00:00.000Z', addresses_end_at: '2026-12-31T04:00:00.000Z' });
    expect(step(lastDay, '2026-12-30T23:59:59.999Z')).toMatchObject({ kind: 'use' });
    for (const last of [null, record({}), running(), lastDay, failed()]) expect(step(last, '2026-12-31T00:00:00.000Z')).toEqual(ENDED);
  });

  it('does not come by itself when Google named no end', () => {
    expect(step(null, '2030-01-01T00:00:00.000Z', { grant: { grant_ends_at: null } })).toEqual({ kind: 'start' });
  });
});
