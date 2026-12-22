import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
const { reported } = vi.hoisted(() => ({ reported: vi.fn() }));
vi.mock('@/lib/observability/server', () => ({ reportServerTrouble: reported }));

const { tellRunFailed } = await import('./run-failed');

/** A run that failed on its server, told once where its end is written down (ADR-203): grouped by the service's word. */
describe('tellRunFailed', () => {
  beforeEach(() => reported.mockClear());

  it('tells the tracker which word of the media service ended the run', () => {
    tellRunFailed('run-1', 'render: ffmpeg-stopped');
    expect(reported.mock.calls).toEqual([['run.failed', '[runs] run run-1 failed on its server: render: ffmpeg-stopped', 'warning', { why: 'ffmpeg-stopped' }]]);
  });

  it('groups a word this build does not know, and a run that said nothing, under names of our own', () => {
    tellRunFailed('run-1', 'render: a-word-nobody-listed');
    tellRunFailed('run-2', 'constructor');
    tellRunFailed('run-3', null);
    expect(reported.mock.calls.map(([, , , tags]) => tags)).toEqual([{ why: 'unknown' }, { why: 'unknown' }, { why: 'unsaid' }]);
    expect(reported.mock.calls[2]?.[1]).toBe('[runs] run run-3 failed on its server: no reason given');
  });
});
