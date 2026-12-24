import { describe, expect, it } from 'vitest';

import type { WorkflowRun } from '@/lib/workspace/types';

import { EMPTY_DRAFT, openedAs, queueAhead, readDraft, takesFormat, type SetupDraft } from './setup-model';

const PAGE = 'a0000000-0000-4000-8000-000000000001';

const draft = (rest: Partial<SetupDraft> = {}): SetupDraft => ({ ...EMPTY_DRAFT, ...rest });

describe('a kept draft, read back', () => {
  const known = new Set([PAGE]);
  const kept = (value: unknown): string => JSON.stringify(value);

  it('comes back as it was kept', () => {
    const stories = draft({ format: 'stories', style: 'passage', quality: 'fast', count: 9, destinations: [PAGE] });
    expect(readDraft(kept(stories), known)).toEqual(stories);
    expect(readDraft(kept(draft({ seconds: 180, count: 4 })), known)).toEqual(draft({ seconds: 180, count: 4 }));
  });

  it('drops a destination that is no longer one of the organization’s accounts', () => {
    const stored = kept({ destinations: [PAGE, 'a0000000-0000-4000-8000-00000000dead', 7] });
    expect(readDraft(stored, known)?.destinations).toEqual([PAGE]);
    expect(readDraft(stored, new Set())?.destinations).toEqual([]);
  });

  it('takes a choice it does not know for the default', () => {
    expect(readDraft(kept({ quality: 'ultra', count: 9, destinations: 'all' }), known)).toEqual(draft());
    expect(readDraft(kept({ format: 'stories', style: 'random', count: 12 }), known)).toEqual(draft({ format: 'stories', count: 8 }));
    for (const seconds of [95, 0, '180', null]) expect(readDraft(kept({ seconds }), known)?.seconds).toBe(60);
  });

  it('is nothing for what is not a draft: no text, text that is not JSON, or JSON of another shape', () => {
    for (const stored of [null, '', 'not json', '[]', '"a link"', 'null', '42']) expect(readDraft(stored, known)).toBeNull();
  });
});

describe('the choices of a format (ADR-141)', () => {
  it('opens for stories with eight in highlights, unless the draft kept chose for stories', () => {
    expect(openedAs('stories', EMPTY_DRAFT)).toEqual(draft({ format: 'stories', count: 8 }));
    expect(openedAs('stories', draft({ format: 'stories', count: 5, style: 'passage' }))).toMatchObject({ count: 5, style: 'passage' });
    // a count kept from clips is not a story count, and a story count clips do not take is theirs
    expect(openedAs('stories', draft({ count: 3 }))).toMatchObject({ format: 'stories', count: 8 });
    expect(openedAs('clips', draft({ format: 'stories', count: 9 }))).toMatchObject({ format: 'clips', count: 3 });
  });

  it('takes any account for clips, and only a story platform’s for stories', () => {
    expect([takesFormat('stories', 'youtube'), takesFormat('stories', 'instagram'), takesFormat('clips', 'youtube')]).toEqual([false, true, true]);
    expect(takesFormat('stories', undefined)).toBe(false);
  });
});

describe('a run’s place in the queue', () => {
  function run(n: number, status: WorkflowRun['status'], startedAt: string): WorkflowRun {
    return {
      id: `44444444-4444-4444-8444-${String(n).padStart(12, '0')}`,
      orgId: '11111111-1111-4111-8111-111111111111',
      connectionId: '22222222-2222-4222-8222-222222222222',
      installId: '33333333-3333-4333-8333-333333333333',
      engineRunId: String(n),
      engineWorkflowId: 'uwuContentRepost',
      workflowName: 'Content repost',
      status,
      startedAt,
      finishedAt: null,
      error: null,
      syncedAt: startedAt,
      progress: null,
    };
  }
  const runs = [
    run(1, 'succeeded', '2026-11-16T08:00:00.000Z'),
    run(2, 'running', '2026-11-16T09:00:00.000Z'),
    run(3, 'queued', '2026-11-16T09:05:00.000Z'),
    run(4, 'queued', '2026-11-16T09:10:00.000Z'),
  ];

  const aheadOf = (list: readonly WorkflowRun[], runId: string): number => queueAhead(list, runId).length;

  it('lists the runs ahead oldest first, whatever order it was handed them in', () => {
    const newestFirst = [...runs].reverse();
    expect(queueAhead(newestFirst, '44444444-4444-4444-8444-000000000099').map((ahead) => ahead.engineRunId)).toEqual(['2', '3', '4']);
    expect(queueAhead(newestFirst, runs[3]?.id ?? '').map((ahead) => ahead.engineRunId)).toEqual(['2', '3']);
  });

  it('counts the runs that wait or work and were started before it', () => {
    expect(aheadOf(runs, runs[3]?.id ?? '')).toBe(2);
    expect(aheadOf(runs, runs[2]?.id ?? '')).toBe(1);
    expect(aheadOf(runs, runs[1]?.id ?? '')).toBe(0);
  });

  it('counts every run that waits or works for a run the list does not hold yet: it was started a moment ago', () => {
    expect(aheadOf(runs, '44444444-4444-4444-8444-000000000099')).toBe(3);
    expect(aheadOf([], '44444444-4444-4444-8444-000000000099')).toBe(0);
  });
});
