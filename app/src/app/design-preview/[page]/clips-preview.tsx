'use client';

import type { JSX } from 'react';

import { fail, ok } from '@/lib/action-result';
import { useLocale } from '@/lib/prefs';
import { CLIPS_FAILED, CLIPS_RUNNING, clipsStages, fixtureRunId } from '@/lib/workspace/fixtures';
import { PageHeader } from '@/components/shell/PageHeader';
import type { ClipsRunView } from '@/app/(dashboard)/workflows/clips-actions';
import { clipFiles, type ClipsAnswer } from '@/app/(dashboard)/workflows/clips-model';
import { ClipsPanel } from '@/app/(dashboard)/workflows/clips-panel';
import { ClipsSourceProvider, type ClipsSource } from '@/app/(dashboard)/workflows/clips-source';
import type { RunPublishing } from '@/app/(dashboard)/workflows/publish-actions';
import { useClipsConnections } from '@/app/(dashboard)/workflows/use-clips-connections';

/**
 * The clips panel with every run of the fixture's content-repost install open
 * (`lib/workspace/fixtures.ts`), each answered here instead of by its server:
 * one waiting its turn, one rendering, one finished with two clips and one
 * left out, one stopped while reading its video, and one whose engine no
 * longer takes the run key, with the control that sets clips up again. Both
 * n8n connections answer that their engines hold the clips workflow; the
 * other one is not set up. The fixture's two server checks are linked to the
 * same install, as they would be, and are not listed. `?role=viewer` shows
 * what a viewer gets; `?state=empty` is an organization with no engine clips
 * can be made on, which gets no card at all.
 */

const QUEUED = fixtureRunId(12);
const RENDERING = fixtureRunId(11);
const MADE = fixtureRunId(13);
const STOPPED = fixtureRunId(14);
const KEY_CHANGED = fixtureRunId(15);
const OPEN = [QUEUED, RENDERING, MADE, STOPPED, KEY_CHANGED];

/** Every clip's still is the hero's picture, cropped to the clip's shape: the files themselves live on a server. */
const STILL = '/brand/eco-hero-640.webp';
/** And the clip the player plays is the hero's own loop: a real video, with no server to ask. */
const MOVING = '/brand/eco-hero.webm';

const view = (status: ClipsRunView['status'], progress: unknown, rest: Partial<ClipsRunView> = {}): ClipsRunView => ({
  status,
  progress,
  error: null,
  clips: [],
  dropped: [],
  ...rest,
});

/** What the run's server says on the `read`-th read. A running run's report is newer each time, as the media service's is. */
function answerFor(runId: string, read: number): ClipsAnswer {
  switch (runId) {
    case QUEUED:
      return ok(view('queued', { seq: 1, stages: clipsStages('fetch-info', 'pending') }));
    case RENDERING:
      return ok(view('running', { seq: CLIPS_RUNNING.seq + read, stages: CLIPS_RUNNING.stages }));
    case MADE:
      return ok(
        view('succeeded', { seq: 420, stages: clipsStages(null) }, {
          clips: [
            // clip 1 has a small copy, played in the page; clip 3 is of a run that kept none, and opens in a tab
            { n: 1, seconds: 84.6, bytes: 18_430_000, checks: [], preview: true },
            { n: 3, seconds: 71.2, bytes: 15_120_000, checks: ['loudness-off', 'voice-not-cleaned'], preview: false },
          ],
          dropped: [{ n: 2, stage: 'frame', why: 'no-presenter' }],
        }),
      );
    case STOPPED:
      return ok(view('failed', { seq: CLIPS_FAILED.seq, stages: CLIPS_FAILED.stages }, { error: 'fetch-info: video-unavailable' }));
    case KEY_CHANGED:
      return fail('clips.err.notSetUp');
    default:
      return fail('clips.err.notFound');
  }
}

const PAGE_ACCOUNT = 'a0000000-0000-4000-8000-000000000001';
const INSTAGRAM_ACCOUNT = 'a0000000-0000-4000-8000-000000000002';

/** The fixture organisation publishes to a Page and the Instagram account linked to it: clip 1 is up on the Page and on its way to Instagram. */
const PUBLISHING: RunPublishing = {
  accounts: [
    { id: PAGE_ACCOUNT, platform: 'facebook', name: 'Corner Shop', handle: null, parentId: null, status: 'connected', connectedAt: '2026-11-13T09:00:00.000Z' },
    {
      id: INSTAGRAM_ACCOUNT,
      platform: 'instagram',
      name: 'cornershop',
      handle: 'cornershop',
      parentId: PAGE_ACCOUNT,
      status: 'connected',
      connectedAt: '2026-11-13T09:00:00.000Z',
    },
  ],
  publications: [
    {
      id: 'b0000000-0000-4000-8000-000000000001',
      accountId: PAGE_ACCOUNT,
      runId: MADE,
      clipNumber: 1,
      status: 'published',
      permalink: 'https://www.facebook.com/reel/1',
      error: null,
      updatedAt: '2026-11-13T10:05:00.000Z',
    },
    {
      id: 'b0000000-0000-4000-8000-000000000002',
      accountId: INSTAGRAM_ACCOUNT,
      runId: MADE,
      clipNumber: 1,
      status: 'processing',
      permalink: null,
      error: null,
      updatedAt: '2026-11-13T10:05:00.000Z',
    },
  ],
};

function previewSource(): ClipsSource {
  let reads = 0;
  return {
    ready: async () => true,
    read: async (runId) => {
      reads += 1;
      return answerFor(runId, reads);
    },
    files: (runId, n) => ({ ...clipFiles(runId, n), poster: STILL, preview: MOVING }),
    publishing: {
      read: async (runId) => ok({ ...PUBLISHING, publications: PUBLISHING.publications.filter((publication) => publication.runId === runId) }),
      publish: async ({ accountIds }) => ok({ outcomes: accountIds.map((accountId) => ({ accountId, status: 'processing' as const, key: null })) }),
      advance: async (runId) => ok({ publications: PUBLISHING.publications.filter((publication) => publication.runId === runId) }),
    },
  };
}

/** One source for the page's life: the panel follows a run with it, and a new one would start each run over. */
const SOURCE = previewSource();

type Words = { title: string; lede: string };

const WORDS: Record<'en' | 'ar', Words> = {
  en: {
    title: 'Clips from a YouTube video',
    lede: 'The clips panel of the Workflows page, with every run of the fixture open, each answered here rather than by a server.',
  },
  ar: {
    title: 'مقاطع من فيديو على YouTube',
    lede: 'لوحة المقاطع في صفحة مسارات العمل، وكل تشغيلات البيانات التجريبية مفتوحة، تُجاب هنا لا من خادم.',
  },
};

/** The card as the Workflows page shows it: for the connections that said they can make clips, and none without one. */
function PreviewPanel(): JSX.Element | null {
  const connections = useClipsConnections();
  return connections.length > 0 ? <ClipsPanel connections={connections} openRuns={OPEN} /> : null;
}

export function ClipsPreview(): JSX.Element {
  const words = WORDS[useLocale()];
  return (
    <ClipsSourceProvider source={SOURCE}>
      <div className="flex flex-col gap-5">
        <PageHeader title={words.title} lede={words.lede} />
        <PreviewPanel />
      </div>
    </ClipsSourceProvider>
  );
}
