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
            { n: 1, seconds: 84.6, bytes: 18_430_000, checks: [] },
            { n: 3, seconds: 71.2, bytes: 15_120_000, checks: ['loudness-off'] },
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

function previewSource(): ClipsSource {
  let reads = 0;
  return {
    ready: async () => true,
    read: async (runId) => {
      reads += 1;
      return answerFor(runId, reads);
    },
    files: (runId, n) => ({ ...clipFiles(runId, n), poster: STILL }),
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
