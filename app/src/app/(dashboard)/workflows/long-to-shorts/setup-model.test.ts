import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { MAX_LINK_LENGTH } from '@/lib/templates/content-repost/link';
import type { SourceTakes } from '@/lib/templates/content-repost/sources';
import type { WorkflowRun } from '@/lib/workspace/types';

import {
  blockedStep,
  canVisit,
  EMPTY_DRAFT,
  FIRST_STEP,
  openedAs,
  openingChannel,
  openingDestinations,
  queueAhead,
  readDraft,
  SETUP_STEPS,
  standingOf,
  startRequestOf,
  stepAfter,
  stepBefore,
  stepProblem,
  takesFormat,
  writeDraft,
  type SetupDraft,
} from './setup-model';

// how a YouTube run gets its video (`sources.ts`): the tests below were written for the link, and the owner's file
// has a block of its own
const taking = vi.hoisted(() => ({ value: 'link' as SourceTakes }));
vi.mock('@/lib/templates/content-repost/sources', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  get YOUTUBE_TAKES() {
    return taking.value;
  },
}));

const VIDEO = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';
const PAGE = 'a0000000-0000-4000-8000-000000000001';
const CHANNEL = 'a0000000-0000-4000-8000-000000000003';
const SECOND_CHANNEL = 'a0000000-0000-4000-8000-000000000004';
const INSTAGRAM = 'a0000000-0000-4000-8000-000000000002';

const draft = (rest: Partial<SetupDraft> = {}): SetupDraft => ({ ...EMPTY_DRAFT, ...rest });
const ready = draft({ link: VIDEO, rights: true });

describe('the setup window’s steps', () => {
  it('are the board’s five, in its order, and the window opens on the source: the mode was chosen by asking for one video', () => {
    expect(SETUP_STEPS).toEqual(['mode', 'source', 'processing', 'publishing', 'review']);
    expect(FIRST_STEP).toBe('source');
  });

  it('walk forward and back, and stop at either end', () => {
    expect(stepAfter('mode')).toBe('source');
    expect(stepAfter('publishing')).toBe('review');
    expect(stepAfter('review')).toBeNull();
    expect(stepBefore('source')).toBe('mode');
    expect(stepBefore('mode')).toBeNull();
  });

  it('hold the person at the source until the link is a video’s and they have said it is theirs to reuse', () => {
    expect(stepProblem('source', draft())).toBe('link');
    expect(stepProblem('source', draft({ link: 'https://example.com/watch?v=dQw4w9WgXcQ', rights: true }))).toBe('link');
    expect(stepProblem('source', draft({ link: VIDEO }))).toBe('rights');
    expect(stepProblem('source', ready)).toBeNull();
    // no other step can stop a start: its choices all have a default, and publishing to nobody is allowed
    for (const step of ['mode', 'processing', 'publishing', 'review'] as const) expect(stepProblem(step, draft())).toBeNull();
  });

  it('name the first step that stops a start, or none', () => {
    expect(blockedStep(draft())).toBe('source');
    expect(blockedStep(draft({ link: VIDEO }))).toBe('source');
    expect(blockedStep(ready)).toBeNull();
  });

  it('let the rail reach any step up to the one that is blocked, and none past it', () => {
    expect(canVisit('mode', draft())).toBe(true);
    expect(canVisit('source', draft())).toBe(true);
    expect(canVisit('processing', draft())).toBe(false);
    expect(canVisit('review', draft())).toBe(false);
    for (const step of SETUP_STEPS) expect(canVisit(step, ready)).toBe(true);
  });

  it('say how each step stands beside the one that is open', () => {
    expect(SETUP_STEPS.map((step) => standingOf(step, 'processing', ready))).toEqual(['done', 'done', 'current', 'todo', 'todo']);
    // a step behind the open one that still has a problem is not done: the person went back and emptied the link
    expect(standingOf('source', 'mode', draft())).toBe('todo');
    expect(standingOf('source', 'processing', draft())).toBe('todo');
    expect(standingOf('mode', 'source', draft())).toBe('done');
  });
});

describe('what a start sends', () => {
  it('is nothing while a step is blocked', () => {
    expect(startRequestOf(draft())).toBeNull();
    expect(startRequestOf(draft({ link: VIDEO }))).toBeNull();
  });

  it('is the link as pasted, the choices, and the destinations once, in the order they were chosen', () => {
    expect(startRequestOf(draft({ link: ` ${VIDEO} `, rights: true, quality: 'fast', count: 2, destinations: [INSTAGRAM, PAGE, INSTAGRAM] }))).toEqual({
      link: ` ${VIDEO} `,
      quality: 'fast',
      count: 2,
      destinations: [INSTAGRAM, PAGE],
      rights: true,
    });
  });

  it('asks for clips as long as chosen, and sends no length for the service’s own minute or for stories', () => {
    expect(startRequestOf(draft({ link: VIDEO, rights: true, quality: 'fhd', count: 5, seconds: 180 }))).toEqual({
      link: VIDEO,
      quality: 'fhd',
      count: 5,
      destinations: [],
      rights: true,
      seconds: 180,
    });
    expect(Object.keys(startRequestOf(draft({ link: VIDEO, rights: true, seconds: 60 })) ?? {})).not.toContain('seconds');
    expect(Object.keys(startRequestOf(draft({ link: VIDEO, rights: true, format: 'stories', count: 8, seconds: 180 })) ?? {})).not.toContain('seconds');
  });
});

describe('the draft kept for the tab, across a sign-in at a platform', () => {
  const known = new Set([PAGE, INSTAGRAM]);

  it('comes back as it was written, except the person’s word on the video, which is given again for each start', () => {
    const written = writeDraft(draft({ link: VIDEO, rights: true, quality: 'fast', count: 4, destinations: [PAGE] }));
    expect(readDraft(written, known)).toEqual(draft({ link: VIDEO, rights: false, quality: 'fast', count: 4, destinations: [PAGE] }));
  });

  it('drops a destination that is no longer one of the organization’s accounts', () => {
    const written = writeDraft(draft({ link: VIDEO, destinations: [PAGE, 'a0000000-0000-4000-8000-00000000dead'] }));
    expect(readDraft(written, known)?.destinations).toEqual([PAGE]);
    expect(readDraft(written, new Set())?.destinations).toEqual([]);
  });

  it('takes a choice it does not know for the default, and never a link longer than a run takes', () => {
    const odd = JSON.stringify({ link: VIDEO, quality: 'ultra', count: 9, destinations: 'all' });
    expect(readDraft(odd, known)).toEqual(draft({ link: VIDEO }));
    const long = JSON.stringify({ link: 'x'.repeat(MAX_LINK_LENGTH + 1) });
    expect(readDraft(long, known)?.link).toBe('');
  });

  it('keeps the clips’ length for the tab, and takes a length no run makes for the service’s own minute', () => {
    expect(readDraft(writeDraft(draft({ link: VIDEO, seconds: 180 })), known)?.seconds).toBe(180);
    for (const seconds of [95, 0, '180', null]) expect(readDraft(JSON.stringify({ link: VIDEO, seconds }), known)?.seconds).toBe(60);
  });

  it('is nothing for what is not a draft: no text, text that is not JSON, or JSON of another shape', () => {
    for (const stored of [null, '', 'not json', '[]', '"a link"', 'null', '42']) expect(readDraft(stored, known)).toBeNull();
  });
});

describe('a StoryX window (ADR-141)', () => {
  const CHANNEL = 'a0000000-0000-4000-8000-000000000003';

  it('opens for stories with eight in highlights, unless the draft kept chose for stories', () => {
    expect(openedAs('stories', EMPTY_DRAFT)).toEqual(draft({ format: 'stories', count: 8 }));
    expect(openedAs('stories', draft({ format: 'stories', count: 5, style: 'passage' }))).toMatchObject({ count: 5, style: 'passage' });
    // a count kept from clips is not a story count, and a story count clips do not take is theirs
    expect(openedAs('stories', draft({ count: 3 }))).toMatchObject({ format: 'stories', count: 8 });
    expect(openedAs('clips', draft({ format: 'stories', count: 9 }))).toMatchObject({ format: 'clips', count: 3 });
  });

  it('sends its format and its style with the choices, and a clips start sends neither', () => {
    expect(startRequestOf(draft({ link: VIDEO, rights: true, format: 'stories', style: 'passage', count: 9, destinations: [PAGE] }))).toEqual({
      link: VIDEO,
      quality: 'max',
      count: 9,
      destinations: [PAGE],
      rights: true,
      format: 'stories',
      style: 'passage',
    });
    expect(Object.keys(startRequestOf(ready) ?? {})).not.toContain('format');
  });

  it('keeps its format and style for the tab, and a count that fits its format', () => {
    const known = new Set([PAGE]);
    const written = writeDraft(draft({ link: VIDEO, format: 'stories', style: 'passage', count: 9, destinations: [PAGE] }));
    expect(readDraft(written, known)).toEqual(draft({ link: VIDEO, format: 'stories', style: 'passage', count: 9, destinations: [PAGE] }));
    expect(readDraft(JSON.stringify({ link: VIDEO, format: 'stories', style: 'random', count: 12 }), known)).toEqual(draft({ link: VIDEO, format: 'stories', count: 8 }));
  });

  it('ticks only the accounts whose platform publishes stories', () => {
    const accounts = [
      { id: PAGE, status: 'connected', platform: 'facebook' },
      { id: INSTAGRAM, status: 'connected', platform: 'instagram' },
      { id: CHANNEL, status: 'connected', platform: 'youtube' },
    ];
    expect(openingDestinations(null, accounts, 'stories')).toEqual([PAGE, INSTAGRAM]);
    expect(openingDestinations(null, accounts)).toEqual([PAGE, INSTAGRAM, CHANNEL]);
    expect([takesFormat('stories', 'youtube'), takesFormat('stories', 'instagram'), takesFormat('clips', 'youtube')]).toEqual([false, true, true]);
  });
});

describe('the accounts ticked when the window opens', () => {
  const accounts = [
    { id: PAGE, status: 'connected' },
    { id: INSTAGRAM, status: 'error' },
  ] as const;

  it('are every connected account, for a person who has not chosen yet', () => {
    expect(openingDestinations(null, accounts)).toEqual([PAGE]);
    expect(openingDestinations('not json', accounts)).toEqual([PAGE]);
    expect(openingDestinations(null, [])).toEqual([]);
  });

  it('are the ones chosen before that can still be published to', () => {
    const both = writeDraft(draft({ link: VIDEO, destinations: [PAGE, INSTAGRAM] }));
    // the Instagram account needs a new sign-in: it is not ticked for a run it could not take
    expect(openingDestinations(both, accounts)).toEqual([PAGE]);
    expect(openingDestinations(both, [{ id: PAGE, status: 'connected' }, { id: INSTAGRAM, status: 'connected' }])).toEqual([PAGE, INSTAGRAM]);
  });

  it('stay none for a person who unticked them all', () => {
    expect(openingDestinations(writeDraft(draft({ link: VIDEO, destinations: [] })), accounts)).toEqual([]);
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

describe('a YouTube video taken from its owner’s file (ADR-173)', () => {
  beforeEach(() => {
    taking.value = 'owner-file';
  });
  afterEach(() => {
    taking.value = 'link';
  });

  const mine = draft({ link: VIDEO, channel: CHANNEL });

  it('holds the person at the source until the link is a video’s and a channel is chosen, and never asks their word', () => {
    expect(stepProblem('source', draft())).toBe('link');
    expect(stepProblem('source', draft({ link: VIDEO, rights: true }))).toBe('channel');
    expect(stepProblem('source', mine)).toBeNull();
    expect(blockedStep(mine)).toBeNull();
  });

  it('sends the channel with the choices, and no word the server would take instead of YouTube’s answer', () => {
    const request = startRequestOf({ ...mine, destinations: [PAGE] });
    expect(request).toEqual({ link: VIDEO, quality: 'max', count: 3, destinations: [PAGE], channel: CHANNEL });
    expect(request).not.toHaveProperty('rights');
    expect(startRequestOf(draft({ link: VIDEO, rights: true }))).toBeNull();
  });

  it('keeps the chosen channel for the tab, and reads back only a channel the organization still has', () => {
    const text = writeDraft(mine);
    expect(readDraft(text, new Set([CHANNEL]))?.channel).toBe(CHANNEL);
    expect(readDraft(text, new Set())?.channel).toBe('');
  });

  describe('the channel chosen when the window opens', () => {
    const youtube = (id: string, status = 'connected') => ({ id, status, platform: 'youtube' });

    it('is the one kept from before, while it is still connected', () => {
      expect(openingChannel(writeDraft(mine), [youtube(SECOND_CHANNEL), youtube(CHANNEL)])).toBe(CHANNEL);
    });

    it('is the organization’s only connected channel, for a person who has not chosen yet', () => {
      expect(openingChannel(null, [youtube(CHANNEL), { id: PAGE, status: 'connected', platform: 'facebook' }])).toBe(CHANNEL);
    });

    it('is none where the person has to choose: several channels, or none connected', () => {
      expect(openingChannel(null, [youtube(CHANNEL), youtube(SECOND_CHANNEL)])).toBe('');
      expect(openingChannel(null, [youtube(CHANNEL, 'needs_reauth')])).toBe('');
      expect(openingChannel(writeDraft(mine), [youtube(CHANNEL, 'needs_reauth')])).toBe('');
    });
  });
});
