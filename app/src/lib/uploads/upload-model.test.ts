import { describe, expect, it } from 'vitest';

import { holdsUnsent, isSending, neededFrom, sentShare, uploadsReducer, type Upload, type UploadEvent } from './upload-model';

const RUN = 'run-1';
const OTHER = 'run-2';
const STARTED: UploadEvent = { type: 'started', runId: RUN, name: 'talk.mp4', sizeBytes: 100 };

const after = (...events: readonly UploadEvent[]): readonly Upload[] => events.reduce(uploadsReducer, [] as readonly Upload[]);

describe('uploadsReducer', () => {
  it('starts an upload with nothing in', () => {
    expect(after(STARTED)).toEqual([{ runId: RUN, name: 'talk.mp4', sizeBytes: 100, received: 0, state: 'sending', stop: null }]);
  });

  it('keeps one entry per run, and each run its own', () => {
    const uploads = after(STARTED, { ...STARTED, runId: OTHER }, { type: 'progress', runId: RUN, received: 40 }, STARTED);
    expect(uploads.map((upload) => upload.runId).sort()).toEqual([RUN, OTHER]);
  });

  it('keeps what came in when the same file goes on, and begins again for another', () => {
    const half = [STARTED, { type: 'progress', runId: RUN, received: 40 }, { type: 'ended', runId: RUN, stop: 'stopped' }] as const;
    expect(after(...half, STARTED)[0]?.received).toBe(40);
    expect(after(...half, { ...STARTED, sizeBytes: 90 })[0]?.received).toBe(0);
  });

  it('is done with the whole file in, or stopped with its reason', () => {
    expect(after(STARTED, { type: 'ended', runId: RUN, stop: null })[0]).toMatchObject({ state: 'done', received: 100, stop: null });
    expect(after(STARTED, { type: 'progress', runId: RUN, received: 40 }, { type: 'ended', runId: RUN, stop: 'no-room' })[0]).toMatchObject({
      state: 'stopped',
      received: 40,
      stop: 'no-room',
    });
  });

  it('hears nothing more from an upload that ended', () => {
    const stopped = after(STARTED, { type: 'ended', runId: RUN, stop: 'stopped' });
    expect(uploadsReducer(stopped, { type: 'progress', runId: RUN, received: 90 })).toEqual(stopped);
    expect(uploadsReducer(stopped, { type: 'ended', runId: RUN, stop: null })).toEqual(stopped);
  });

  it('drops a dismissed upload', () => {
    expect(after(STARTED, { type: 'dismissed', runId: RUN })).toEqual([]);
  });
});

describe('isSending', () => {
  it('is true while any upload is on its way', () => {
    expect(isSending([])).toBe(false);
    expect(isSending(after(STARTED, { type: 'ended', runId: RUN, stop: null }))).toBe(false);
    expect(isSending(after(STARTED, { type: 'ended', runId: RUN, stop: null }, { ...STARTED, runId: OTHER }))).toBe(true);
  });
});

describe('holdsUnsent', () => {
  it('is true for a file on its way and for one waiting to go on, which only this tab holds', () => {
    expect(holdsUnsent([])).toBe(false);
    expect(holdsUnsent(after(STARTED))).toBe(true);
    expect(holdsUnsent(after(STARTED, { type: 'ended', runId: RUN, stop: 'stopped' }))).toBe(true);
    expect(holdsUnsent(after(STARTED, { type: 'ended', runId: RUN, stop: null }))).toBe(false);
  });
});

describe('sentShare', () => {
  it('is a whole percent, never past what is in', () => {
    expect(sentShare({ received: 0, sizeBytes: 0 })).toBe(0);
    expect(sentShare({ received: 999, sizeBytes: 1000 })).toBe(99);
    expect(sentShare({ received: 1000, sizeBytes: 1000 })).toBe(100);
  });
});

describe('neededFrom', () => {
  const held = (complete: boolean) => ({ status: 200, received: { received: 5, total: 10, complete } });

  it('asks for no file once the run holds it, or takes none any more', () => {
    expect(neededFrom(held(true))).toBe('no');
    expect(neededFrom({ status: 409 })).toBe('no');
  });

  it('asks for the file when it is not whole, none of it yet among it', () => {
    expect(neededFrom(held(false))).toBe('yes');
    expect(neededFrom({ status: 200, received: { received: 0, total: null, complete: false } })).toBe('yes');
  });

  it('never says the file is in or missing when the answer said nothing about it, a door not found (404) among them', () => {
    for (const status of [0, 401, 403, 404, 429, 500, 502, 503, 507]) expect(neededFrom({ status })).toBe('unreachable');
    expect(neededFrom({ status: 200, received: null })).toBe('unreachable');
    expect(neededFrom({ status: 200, received: { received: 5, total: 10 } as never })).toBe('unreachable');
  });
});
