import { describe, expect, it } from 'vitest';

import { MAX_STAGES, progressReportSchema, readRunProgress } from './schema';

const stage = (over: Record<string, unknown> = {}) => ({ id: 'encode', expected: 35, state: 'running', fraction: 0.4, elapsed: 14, ...over });
const report = (over: Record<string, unknown> = {}) => ({ seq: 7, stages: [stage()], ...over });

describe('what a producer may send as progress', () => {
  it('takes a well-formed report', () => {
    expect(progressReportSchema.safeParse(report()).success).toBe(true);
  });

  it('takes as many stages as a run can have, each with its own name', () => {
    const full = report({ stages: Array.from({ length: MAX_STAGES }, (_, n) => stage({ id: `s${n}`, state: 'pending', fraction: undefined })) });
    expect(progressReportSchema.safeParse(full).success).toBe(true);
  });

  it('keeps only what the contract names: nothing else a producer adds is stored', () => {
    const parsed = progressReportSchema.parse(report({ note: 'a title', stages: [stage({ transcript: 'spoken words', path: '/srv/video.mp4' })] }));
    expect(JSON.stringify(parsed)).toBe('{"seq":7,"stages":[{"id":"encode","expected":35,"state":"running","fraction":0.4,"elapsed":14}]}');
  });

  it.each([
    ['a stage name that is not a plain lower-case word', report({ stages: [stage({ id: 'Encode clip #2' })] })],
    ['a state it does not know', report({ stages: [stage({ state: 'paused' })] })],
    ['a fraction past the whole', report({ stages: [stage({ fraction: 1.2 })] })],
    ['a negative expected time', report({ stages: [stage({ expected: -1 })] })],
    ['a number that is not finite', report({ stages: [stage({ expected: Number.POSITIVE_INFINITY })] })],
    ['a sequence number that is not a whole number', report({ seq: 1.5 })],
    ['no stages at all', report({ stages: [] })],
    ['two stages running at once', report({ stages: [stage(), stage({ id: 'decode' })] })],
    ['two stages with one name', report({ stages: [stage({ state: 'done' }), stage({ state: 'pending', fraction: undefined })] })],
    ['more stages than a run can have', report({ stages: Array.from({ length: MAX_STAGES + 1 }, (_, n) => stage({ id: `s${n}`, state: 'pending', fraction: undefined })) })],
  ])('refuses %s', (_, body) => {
    expect(progressReportSchema.safeParse(body).success).toBe(false);
  });
});

describe('what the database hands back', () => {
  const stored = { ...report(), receivedAt: '2026-11-11T19:00:00.000Z', floor: 0.4 };

  it('is read as the model types it', () => {
    expect(readRunProgress(stored)).toEqual(stored);
  });

  it('is no progress when there is none, or when it cannot be read', () => {
    expect(readRunProgress(null)).toBeNull();
    expect(readRunProgress(undefined)).toBeNull();
    expect(readRunProgress({ ...stored, floor: 3 })).toBeNull();
    expect(readRunProgress('seq 7')).toBeNull();
  });
});
