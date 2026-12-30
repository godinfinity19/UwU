import { describe, expect, it } from 'vitest';

import { fail, ok } from '@/lib/action-result';
import type { RunStatus } from '@/lib/workspace/types';

import { afterAsking, cancelFace, isBeingStopped, sentItsFile } from './clips-cancel-model';

const WORKING = ['queued', 'running'] as const satisfies readonly RunStatus[];
const OVER = ['succeeded', 'failed', 'cancelled'] as const satisfies readonly RunStatus[];
const PLAIN = { stopping: false, asked: false, mayManage: true };

describe('what the control that cancels a run shows', () => {
  it('offers to cancel a run that waits or works', () => {
    for (const status of WORKING) expect(cancelFace({ ...PLAIN, status })).toBe('offer');
  });

  it('offers nothing once the run is over: its clips are out, or it stopped', () => {
    for (const status of OVER) expect(cancelFace({ ...PLAIN, status })).toBe('none');
  });

  it('says it is stopping from the press until the run is over', () => {
    for (const status of WORKING) expect(cancelFace({ ...PLAIN, status, asked: true })).toBe('stopping');
  });

  it('says the same on a page opened after the press, and on a colleague’s, by the server’s own word', () => {
    for (const status of WORKING) expect(cancelFace({ ...PLAIN, status, stopping: true })).toBe('stopping');
  });

  it('says the run is over where it was asked for, so the focus has somewhere to go', () => {
    for (const status of OVER) expect(cancelFace({ ...PLAIN, status, asked: true })).toBe('over');
  });

  it('is not there for a person who may not start a run', () => {
    for (const status of [...WORKING, ...OVER]) expect(cancelFace({ status, stopping: true, asked: true, mayManage: false })).toBe('none');
  });
});

describe('what an answer to a cancel changes on the page', () => {
  it('waits for the run to stop once its server is stopping it, or has', () => {
    for (const word of ['stopping', 'cancelled'] as const) expect(afterAsking(ok({ word }))).toEqual({ asked: true, failure: null });
  });

  it('claims no cancel for a run that had ended before the press', () => {
    expect(afterAsking(ok({ word: 'ended' }))).toEqual({ asked: false, failure: null });
  });

  it('keeps the server’s refusal, and the run as it was', () => {
    const refusal = fail('clips.err.cancelNeedsUpdate');
    expect(afterAsking(refusal)).toEqual({ asked: false, failure: refusal });
  });
});

describe('whether a copy of the person’s own file goes with the run', () => {
  const request = { v: 1 as const, source: 'youtube' as const, videoId: 'dQw4w9WgXcQ', title: null, channel: null, quality: 'max' as const, count: 3, destinations: [] };

  it('says so for a run made from a file they sent', () => {
    expect(sentItsFile({ ...request, file: { name: 'talk.mp4', sizeBytes: 100 } })).toBe(true);
  });

  it('says nothing of a file for the ready sample, for a run that brought none, or for one whose request was not kept', () => {
    expect(sentItsFile({ ...request, file: { name: 'sample.mp4', sizeBytes: 100 }, ready: true })).toBe(false);
    expect(sentItsFile(request)).toBe(false);
    expect(sentItsFile(null)).toBe(false);
  });
});

describe('whether a run is being stopped', () => {
  it('is so from the press the server took, or from its server’s own word, until the run is over', () => {
    for (const status of WORKING) {
      expect(isBeingStopped({ status, stopping: false, asked: false })).toBe(false);
      expect(isBeingStopped({ status, stopping: true, asked: false })).toBe(true);
      expect(isBeingStopped({ status, stopping: false, asked: true })).toBe(true);
    }
    for (const status of OVER) expect(isBeingStopped({ status, stopping: true, asked: true })).toBe(false);
  });
});
