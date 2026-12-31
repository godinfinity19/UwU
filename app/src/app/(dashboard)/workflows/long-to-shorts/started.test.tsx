import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { fail, type Failure } from '@/lib/action-result';
import { MESSAGES } from '@/lib/messages';
import { RoleProvider } from '@/lib/org/role-context';
import type { MemberRole } from '@/lib/org/types';
import { PrefsProvider } from '@/lib/prefs';
import { PUBLISHING_ANCHOR } from '@/lib/publishing/processing-link';
import type { RunRequest } from '@/lib/templates/content-repost/request';
import { LONG_TO_SHORTS_PATH } from '@/lib/templates/pages';
import { WorkspaceProvider } from '@/lib/workspace/provider';
import type { EngineConnection, WorkflowInstall, WorkflowRun } from '@/lib/workspace/types';
import { ActivityIsland } from '@/components/shell/ActivityIsland';
import { Topbar } from '@/components/shell/Topbar';
import { OverviewView } from '@/app/(dashboard)/overview/overview-view';
import { RunsView } from '@/app/(dashboard)/runs/runs-view';

import { UNREAD, type ClipsRead } from '../clips-model';
import { RunOutcome } from '../clips-run';
import type { Upload } from '@/lib/uploads/upload-model';
import { UploadProvider, useUploads, type Uploads, type UploadsInitial } from '@/components/uploads/upload-provider';
import { History } from './history';
import { LongToShortsView } from './long-to-shorts-view';
import { Started } from './started';
import type * as OneVideoModule from './use-one-video';

const page = vi.hoisted(() => ({ path: '/' }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: () => undefined, push: () => undefined }), usePathname: () => page.path }));
// a window is a portal, which static markup leaves out: the page's test asks only which run it is drawn for
vi.mock('./last-screen', () => ({ LastScreen: ({ runId, count }: { runId: string; count: number }) => `last screen ${runId} ${count}` }));
// what the page handed the hook and the window, so that the window's buttons can be held to the hook's own answers
const followed = vi.hoisted(() => ({ heard: new Map<string, ClipsRead>() }));
vi.mock('../use-followed-runs', async (original) => ({
  ...(await original<typeof import('../use-followed-runs')>()),
  useFollowedRuns: () => followed.heard,
}));

const wired = vi.hoisted(() => ({ hook: null as Ways | null, window: null as { onStart: unknown; onClose: unknown } | null }));
type Ways = { startAnyway: unknown; dismissAlreadyRunning: unknown };
vi.mock('./already-running', () => ({
  AlreadyRunning: (props: { video: string | null; onStart: unknown; onClose: unknown }) => {
    wired.window = props;
    return props.video === null ? null : `already running ${props.video}`;
  },
}));
// a refused start, or one that asks first, is state behind a press, which static markup cannot make: the page's test hands
// the hook one
const start = vi.hoisted(() => ({ refusal: null as Failure | null, asks: null as string | null }));
vi.mock('./use-one-video', async (original) => {
  const real = await original<typeof OneVideoModule>();
  return {
    useOneVideo: (input: Parameters<typeof real.useOneVideo>[0]) => {
      const video = real.useOneVideo(input);
      wired.hook = video;
      return { ...video, failure: start.refusal ?? video.failure, alreadyRunning: start.asks ?? video.alreadyRunning };
    },
  };
});

type Locale = 'en' | 'ar';
const LOCALES = ['en', 'ar'] as const;
const EN = MESSAGES.en;

const ORG = '11111111-1111-4111-8111-111111111111';
const CONNECTION = '22222222-2222-4222-8222-222222222222';
const INSTALL = '33333333-3333-4333-8333-333333333333';
const RUN = '44444444-4444-4444-8444-444444444444';
const AT = '2026-11-13T12:00:00.000Z';

const install: WorkflowInstall = {
  id: INSTALL,
  orgId: ORG,
  connectionId: CONNECTION,
  templateId: 'content-repost',
  templateVersion: 1,
  engineWorkflowId: '57',
  status: 'active',
  lastError: null,
  installedAt: AT,
  updatedAt: AT,
};

const request: RunRequest = {
  v: 1,
  source: 'youtube',
  videoId: 'dQw4w9WgXcQ',
  title: 'A talk',
  channel: null,
  quality: 'max',
  count: 3,
  destinations: [],
  file: { name: 'talk.mp4', sizeBytes: 100 },
};

/** A run of the owner-file kind that works, its file not begun. */
function waiting(rest: Partial<WorkflowRun> = {}): WorkflowRun {
  return {
    id: RUN,
    orgId: ORG,
    connectionId: CONNECTION,
    installId: INSTALL,
    engineRunId: 'e-1',
    engineWorkflowId: '57',
    workflowName: 'Long to Shorts',
    status: 'running',
    startedAt: AT,
    finishedAt: null,
    error: null,
    syncedAt: AT,
    progress: { seq: 1, stages: [{ id: 'receive', expected: 5, state: 'pending' }, { id: 'hear', expected: 5, state: 'pending' }], receivedAt: AT, floor: 0 },
    request,
    ...rest,
  };
}

const upload = (rest: Partial<Upload>): Upload => ({ runId: RUN, name: 'talk.mp4', sizeBytes: 100, received: 40, state: 'sending', stop: null, ...rest });
const initialOf = (rest: Partial<UploadsInitial> = {}): UploadsInitial => ({ uploads: [], shown: null, ...rest });

type Screen = { readonly runs?: WorkflowRun[]; readonly initial?: UploadsInitial; readonly role?: MemberRole; readonly locale?: Locale };

/** React escapes these in text; the words are compared as they are read. */
const read = (html: string): string => html.replaceAll('&#x27;', "'").replaceAll('&quot;', '"').replaceAll('&amp;', '&');

function render(node: ReactNode, { runs = [waiting()], initial = initialOf(), role = 'owner', locale = 'en' }: Screen = {}): string {
  return read(
    renderToStaticMarkup(
      <PrefsProvider initialLocale={locale}>
        <WorkspaceProvider data={{ connections: [], installs: [install], runs, servers: [], memberCount: 1 }} loadedAt={AT}>
          <RoleProvider role={role}>
            <UploadProvider initial={initial}>{node}</UploadProvider>
          </RoleProvider>
        </WorkspaceProvider>
      </PrefsProvider>,
    ),
  );
}

const started = (screen: Screen = {}): string => render(<Started runId={RUN} count={3} />, screen);
const asked = (said: 'whole' | 'missing' | 'unreachable'): UploadsInitial => initialOf({ asked: { [RUN]: said } });
const hasFileInput = (html: string): boolean => html.includes('type="file"');
const RUNNING = `>${EN['runs.status.running']}<`;

describe('a run just started', () => {
  it('asks for the file it still needs, and never says it is running', () => {
    for (const locale of LOCALES) {
      const words = MESSAGES[locale];
      const html = started({ initial: asked('missing'), locale });
      expect(html).toContain(words['upload.title.needsFile']);
      expect(html).toContain(words['source.add']);
      expect(html).toContain(words['runs.status.waitingFile']);
      expect(hasFileInput(html)).toBe(true);
      expect(html).not.toContain(`>${words['runs.status.running']}<`);
      expect(html).not.toContain('role="progressbar"');
      expect(html).not.toContain(words['runsetup.started.working']);
    }
  });

  it('never asks a sample run for a file, though it works with its file not begun', () => {
    const html = started({ runs: [waiting({ request: { ...request, ready: true } })], initial: asked('missing') });
    expect(html).toContain(EN['runsetup.started.title']);
    expect(html).toContain(RUNNING);
    expect(hasFileInput(html)).toBe(false);
  });

  it('asks nothing of a queued run whose file arrived whole', () => {
    const html = started({ runs: [waiting({ status: 'queued', progress: null, request: { ...request, fileWhole: true } })], initial: asked('missing') });
    expect(html).toContain(EN['runsetup.started.title']);
    expect(hasFileInput(html)).toBe(false);
  });

  it('shows a second run of the same video waiting its turn behind the first', () => {
    const first = waiting({ id: '55555555-5555-4555-8555-555555555555', engineRunId: 'e-0', startedAt: '2026-11-13T11:30:00.000Z', request: { ...request, ready: true } });
    const second = waiting({ status: 'queued', progress: null, request: { ...request, fileWhole: true } });
    const html = started({ runs: [second, first] });
    expect(html).toContain(EN['runsetup.started.title']);
    expect(html).toContain(EN['runsetup.started.ahead.one']);
    expect(html).toContain(`>${EN['runs.status.queued']}<`);
    expect(html).not.toContain(EN['runsetup.started.working']);
  });

  it('never says the file is missing when the server could not be asked', () => {
    const html = started({ initial: asked('unreachable') });
    expect(html).toContain(EN['upload.ask.failed']);
    expect(html).toContain(EN['action.retry']);
    expect(html).not.toContain(EN['upload.title.needsFile']);
    expect(hasFileInput(html)).toBe(false);
  });

  it('shows no file picker and no track while the server is being asked', () => {
    const html = started();
    expect(html).toContain(EN['clips.run.reading']);
    expect(hasFileInput(html)).toBe(false);
    expect(html).not.toContain('role="progressbar"');
  });

  it('shows no file picker and no waiting word for a run not read yet', () => {
    const html = started({ runs: [] });
    expect(hasFileInput(html)).toBe(false);
    expect(html).not.toContain(EN['runs.status.waitingFile']);
    expect(html).not.toContain(EN['runsetup.started.title']);
  });

  it('shows the upload on its way with how much is in, and only that bar', () => {
    const html = started({ initial: initialOf({ uploads: [upload({})] }) });
    expect(html).toContain(EN['upload.title.sending']);
    expect(html).toContain(EN['upload.body.sending']);
    expect(html).toContain(EN['runs.status.uploading']);
    expect(html.match(/role="progressbar"/g)).toHaveLength(1);
    expect(html).toContain('aria-valuenow="40"');
    expect(html).not.toContain(RUNNING);
  });

  it('says why an upload stopped, and after another file offers the picker again', () => {
    const html = started({ initial: initialOf({ uploads: [upload({ state: 'stopped', stop: 'other-file' })] }) });
    expect(html).toContain(EN['upload.title.stopped']);
    expect(html).toContain(EN['source.why.other-file']);
    expect(html).toContain(EN['source.again']);
    expect(html).not.toContain(EN['upload.goOn']);
    expect(hasFileInput(html)).toBe(true);
  });

  it('never asks again for a file this tab still holds: only another file, or a run that ended, is said to need one', () => {
    for (const stop of ['stopped', 'unreachable', 'no-room'] as const) {
      expect(EN[`source.why.${stop}`]).not.toMatch(/choose/i);
      expect(MESSAGES.ar[`source.why.${stop}`]).not.toContain('اختر');
    }
    expect(EN['source.why.other-file']).toMatch(/choose that same file/i);
  });

  it('goes back to the run once the file is in, running again', () => {
    const html = started({ initial: initialOf({ uploads: [upload({ state: 'done', received: 100 })] }) });
    expect(html).toContain(EN['runsetup.started.title']);
    expect(html).toContain(RUNNING);
    expect(hasFileInput(html)).toBe(false);
  });

  it('draws the check of a start only over a run that goes, never over an upload or a file still missing', () => {
    const CHECK = 'data-mark="going"';
    expect(started({ initial: initialOf({ uploads: [upload({ state: 'done', received: 100 })] }) })).toContain(CHECK);
    expect(started({ runs: [waiting({ request: { ...request, ready: true } })] })).toContain(CHECK);
    for (const initial of [
      initialOf({ uploads: [upload({})] }),
      initialOf({ uploads: [upload({ state: 'stopped', stop: 'no-room' })] }),
      asked('missing'),
      asked('unreachable'),
    ]) {
      expect(started({ initial })).not.toContain(CHECK);
    }
  });

  it('names a video with no title by its file', () => {
    expect(started({ runs: [waiting({ request: { ...request, title: null } })] })).toContain('talk.mp4');
  });
});

describe('every list says the same of a run that waits for its file', () => {
  const history = (screen: Screen = {}): string =>
    render(<History library={screen.runs ?? [waiting()]} published={null} tab="queue" onTab={() => undefined} onOpen={() => undefined} />, screen);

  it('History offers the file and says it waits, with no server asked for a row', () => {
    const html = history();
    expect(html).toContain(EN['runs.status.waitingFile']);
    expect(html).toContain(EN['runs.progress.waitingFile']);
    expect(html).toContain(EN['source.add']);
    expect(html).not.toContain(RUNNING);
  });

  it('History offers no file to a viewer, or for a run this tab is sending', () => {
    expect(history({ role: 'viewer' })).not.toContain(EN['source.add']);
    const sending = history({ initial: initialOf({ uploads: [upload({})] }) });
    expect(sending).not.toContain(EN['source.add']);
    expect(sending).toContain(EN['runs.status.uploading']);
  });

  it('Overview says it waits too', () => {
    const html = render(<OverviewView />);
    expect(html).toContain(EN['runs.status.waitingFile']);
    expect(html).not.toContain(RUNNING);
  });

  it('Processing counts it as queued, not running, and its row still says it waits', () => {
    const html = render(<RunsView />);
    const countOf = (label: string): string | undefined => new RegExp(`>${label}</span><span[^>]*>(\\d+)<`).exec(html)?.[1];
    expect(countOf(EN['runs.tile.running'])).toBe('0');
    expect(countOf(EN['runs.tile.queued'])).toBe('1');
    expect(html).toContain(EN['runs.status.waitingFile']);
    expect(html).toContain(EN['runs.progress.waitingFile']);
  });

  it('Processing says its publications could not be read, never that there are none', () => {
    const html = render(<RunsView publishing="unread" />);
    expect(html).toContain(EN['runs.publishing.unread']);
    expect(html).toContain(`id="${PUBLISHING_ANCHOR}"`);
  });

  it('the activity bell says what a waiting run waits for, and counts only the others as running', () => {
    const alone = render(<ActivityIsland />);
    expect(alone).toContain(EN['runs.status.waitingFile']);
    expect(alone).not.toContain(EN['act.quiet']);
    expect(alone).not.toContain(EN['act.running'].replace('{n}', '1'));

    const working = waiting({ id: '55555555-5555-4555-8555-555555555555', request: { ...request, ready: true } });
    const both = render(<ActivityIsland />, { runs: [waiting(), working] });
    expect(both).toContain(EN['act.running'].replace('{n}', '1'));

    const sending = render(<ActivityIsland />, { initial: initialOf({ uploads: [upload({})] }) });
    expect(sending).toContain(EN['runs.status.uploading']);
  });

  it('a run’s details say it waits for its file under the bar, not for its turn', () => {
    const run = waiting();
    const outcome = (waitingFile: boolean): string =>
      render(<RunOutcome runId={RUN} name="A talk" status="running" known={UNREAD} progress={run.progress} reading={false} onAgain={() => undefined} onSetUp={() => undefined} waitingFile={waitingFile} />);
    expect(outcome(true)).toContain(EN['runs.progress.waitingFile']);
    expect(outcome(true)).not.toContain(EN['runs.progress.queued']);
    expect(outcome(false)).toContain(EN['runs.progress.queued']);
  });
});

describe('the Long to Shorts page', () => {
  const view = (shown: string | null): string => render(<LongToShortsView openRun={null} autoTour={false} />, { initial: initialOf({ shown }) });

  it('draws the upload window for the run it was asked for, with that run’s own count, and none unasked', () => {
    expect(view(RUN)).toContain(`last screen ${RUN} 3`);
    expect(view(null)).not.toContain('last screen');
  });

  /** The page as an owner sees it with one set-up connection and a file already found in the field. */
  const withFile = (locale: Locale): string => {
    const connection = { id: CONNECTION, orgId: ORG, engine: 'n8n', label: 'Shop', status: 'connected' } as EngineConnection;
    const found = {
      kind: 'found',
      file: { name: 'talk.mp4' } as File,
      facts: { name: 'talk.mp4', sizeBytes: 100, durationMs: 60_000 },
      video: { videoId: 'dQw4w9WgXcQ', accountId: 'acc', title: 'A talk', picture: '' },
    } as const;
    return renderToStaticMarkup(
      <PrefsProvider initialLocale={locale}>
        <WorkspaceProvider data={{ connections: [connection], installs: [install], runs: [], servers: [], memberCount: 1 }} loadedAt={AT}>
          <RoleProvider role="owner">
            <UploadProvider initial={initialOf()}>
              <LongToShortsView openRun={null} autoTour={false} fieldInitial={found} />
            </UploadProvider>
          </RoleProvider>
        </WorkspaceProvider>
      </PrefsProvider>,
    );
  };

  it('takes one video by one field and one button, with Customise above it, and asks for no link', () => {
    for (const locale of LOCALES) {
      const words = MESSAGES[locale];
      // Customise shows once there is a video to set choices for
      const html = withFile(locale);

      expect(html.match(/data-tour="lts-field"/g)).toHaveLength(1);
      expect(html.match(/data-tour="lts-go"/g)).toHaveLength(1);
      expect(html).toContain(words['lts.manual.title']);
      expect(html.indexOf(`${words['lts.customise']}</`)).toBeGreaterThan(-1);
      expect(html.indexOf(`${words['lts.customise']}</`)).toBeLessThan(html.indexOf(`${words['lts.manual.go']}</`));
      expect(html).not.toContain('inputMode="url"');
      expect(html).not.toContain('youtube.com/watch');
    }
  });

  it('puts "Set up again" beside the sentence, in Customise’s place, when a start is refused for the run key', () => {
    const offered = `>${EN['clips.setUp.again']}<`;
    expect(withFile('en')).not.toContain(offered);

    start.refusal = fail('clips.err.notSetUp');
    const html = withFile('en');
    start.refusal = null;

    expect(html).toContain(offered);
    expect(html).not.toContain(`${EN['lts.customise']}</`);
    expect(html.indexOf(offered)).toBeLessThan(html.indexOf(`${EN['lts.manual.go']}</`));
  });
});

describe('the page, on a video that already has a run', () => {
  it('asks in a window of its own, whatever its tabs hold, and draws none unasked', () => {
    const view = (): string => render(<LongToShortsView openRun={null} autoTour={false} startTab="settings" />);
    expect(view()).not.toContain('already running');

    start.asks = 'A talk';
    const html = view();
    start.asks = null;

    expect(html).toContain('already running A talk');
  });

  it('gives that window the start that carries the person’s word, and the way out that starts nothing', () => {
    render(<LongToShortsView openRun={null} autoTour={false} />);
    expect(wired.window?.onStart).toBe(wired.hook?.startAnyway);
    expect(wired.window?.onClose).toBe(wired.hook?.dismissAlreadyRunning);
  });
});

describe('the top bar’s upload control', () => {
  afterEach(() => {
    page.path = '/';
  });

  const org = { id: ORG, name: 'Corner Shop', slug: 'corner-shop', avatarUrl: null, role: 'owner' as const, memberCount: 1 };
  const bar = (shown: string | null): string =>
    render(<Topbar onOpenPalette={() => undefined} activeOrg={org} orgs={[org]} />, { initial: initialOf({ uploads: [upload({})], shown }) });

  it('is hidden only while the upload’s window is on screen', () => {
    page.path = LONG_TO_SHORTS_PATH;
    expect(bar(RUN)).not.toContain('40% sent');
    expect(bar(null)).toContain('40% sent');

    // the window is still named, but no other page draws it
    page.path = '/overview';
    expect(bar(RUN)).toContain('40% sent');
  });

  it('offers a stopped upload before a sending one, and two at most', () => {
    const uploads = [
      upload({ runId: 'run-first', name: 'first.mp4' }),
      upload({ runId: 'run-second', name: 'second.mp4' }),
      upload({ runId: 'run-third', name: 'third.mp4', state: 'stopped', stop: 'stopped' }),
    ];
    const html = render(<Topbar onOpenPalette={() => undefined} activeOrg={org} orgs={[org]} />, { initial: initialOf({ uploads }) });

    expect(html).toContain('third.mp4');
    expect(html.indexOf('third.mp4')).toBeLessThan(html.indexOf('first.mp4'));
    expect(html).not.toContain('second.mp4');
  });
});

describe('start', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  /** The uploads of a real page, as a component under the provider meets them. */
  function liveUploads(): Uploads {
    let seen: Uploads | null = null;
    function Probe(): null {
      seen = useUploads();
      return null;
    }
    renderToStaticMarkup(
      <UploadProvider>
        <Probe />
      </UploadProvider>,
    );
    if (!seen) throw new Error('the probe did not render');
    return seen;
  }

  it('sends nothing of a file of another size than the run’s own, and asks the run first for one that matches', () => {
    const fetch = vi.fn(async () => new Response(null, { status: 404 }));
    vi.stubGlobal('fetch', fetch);
    const uploads = liveUploads();

    uploads.start(RUN, new File(['12345'], 'other.mp4'), 100);
    expect(fetch).not.toHaveBeenCalled();
    expect(uploads.holds(RUN)).toBe(false);

    uploads.start(RUN, new File(['12345'], 'talk.mp4'), 5);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(uploads.holds(RUN)).toBe(true);
  });
});

describe('a run a person can cancel (PRD-71)', () => {
  const PRESS = 'data-opens="cancel-run"';
  const FACES: readonly { readonly where: string; readonly html: (screen?: Screen) => string }[] = [
    { where: 'the last screen', html: (screen) => started(screen) },
    { where: 'Processing', html: (screen) => render(<RunsView />, screen) },
  ];

  it('is offered where the run is followed, while it waits and while it works, in both languages', () => {
    for (const { where, html } of FACES) {
      for (const status of ['queued', 'running'] as const) {
        for (const locale of LOCALES) {
          const drawn = html({ runs: [waiting({ status })], initial: asked('whole'), locale });
          expect(drawn, `${where}, ${status}, ${locale}`).toContain(PRESS);
          expect(drawn).toContain(MESSAGES[locale]['clips.cancel.press']);
        }
      }
    }
  });

  it('is offered while its file is still on its way, or stopped: a run started by mistake need not be sent its video', () => {
    for (const state of ['sending', 'stopped'] as const) {
      const initial = initialOf({ uploads: [upload({ state, stop: state === 'stopped' ? 'stopped' : null })] });
      for (const { where, html } of FACES) expect(html({ initial }), `${where}, ${state}`).toContain(PRESS);
    }
  });

  it('is offered to no one once the run is over, nor to a viewer', () => {
    for (const { where, html } of FACES) {
      for (const status of ['succeeded', 'failed', 'cancelled'] as const) {
        expect(html({ runs: [waiting({ status, finishedAt: AT })] }), `${where}, ${status}`).not.toContain(PRESS);
      }
      expect(html({ role: 'viewer' }), where).not.toContain(PRESS);
    }
  });

  it('is offered for a video’s clips alone: a burn of hook lines and a check of the server have no door that stops them', () => {
    const burn = waiting({ request: null, installId: null });
    expect(render(<RunsView />, { runs: [burn] })).not.toContain(PRESS);
  });

  it('names the video beside the press where several runs are listed, for a screen reader', () => {
    expect(render(<RunsView />)).toContain(`<span class="sr-only"> — A talk</span>`);
  });

  it('says a run being stopped is being stopped, asks for no file and offers none, in both languages', () => {
    const view: ClipsRead['view'] = { status: 'running', stopping: true, progress: null, error: null, clips: [], dropped: [], format: 'clips', madeAsAsked: true, hooks: null };
    followed.heard = new Map([[RUN, { view, progress: null, failure: null }]]);
    // the server still says the file is missing, and an upload may stand stopped in this tab
    const screens = [asked('missing'), asked('unreachable'), initialOf({ uploads: [upload({ state: 'stopped', stop: 'stopped' })] })];
    try {
      for (const locale of LOCALES) {
        const words = MESSAGES[locale];
        for (const initial of screens) {
          const last = started({ initial, locale });
          expect(last).toContain(words['runsetup.stopping.title']);
          expect(last).toContain(words['clips.cancel.body']);
          for (const html of [last, render(<RunsView />, { initial, locale })]) {
            expect(html).toContain(words['clips.cancel.stopping']);
            expect(html).toContain(words['runs.status.stopping']);
            for (const word of ['runs.status.waitingFile', 'upload.title.stopped', 'source.add', 'source.again'] as const) expect(html).not.toContain(words[word]);
            expect(hasFileInput(html)).toBe(false);
          }
        }
      }
    } finally {
      followed.heard = new Map();
    }
  });

  it('says a cancelled run was cancelled, never that it is being made, and asks for no file', () => {
    for (const locale of LOCALES) {
      const words = MESSAGES[locale];
      const cancelled = waiting({ status: 'cancelled', finishedAt: AT });
      // the upload the cancel stopped is still known to the page
      const html = started({ runs: [cancelled], initial: initialOf({ uploads: [upload({ state: 'stopped', stop: 'stopped' })] }), locale });
      expect(html).toContain(words['runsetup.cancelled.title']);
      expect(html).toContain(words['clips.run.cancelled']);
      for (const word of ['runsetup.started.title', 'upload.title.stopped', 'source.add'] as const) expect(html).not.toContain(words[word]);
      expect(hasFileInput(html)).toBe(false);
    }
  });

  it('draws no moving bar and no alarm for a cancelled run in the video’s details', () => {
    const run = waiting({ status: 'cancelled', finishedAt: AT });
    const view = { status: 'cancelled' as const, progress: null, error: null, clips: [], dropped: [], format: 'clips' as const, madeAsAsked: true, hooks: null };
    for (const known of [{ view, progress: run.progress, failure: null }, { ...UNREAD, progress: run.progress }]) {
      const html = render(
        <RunOutcome runId={RUN} name="A talk" status="cancelled" known={known} progress={run.progress} reading={false} onAgain={() => undefined} onSetUp={() => undefined} />,
      );
      expect(html).toContain(EN['clips.run.cancelled']);
      expect(html).not.toContain('role="progressbar"');
      expect(html).not.toContain('text-critical-ink');
    }
  });
});
