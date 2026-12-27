import { notFound } from 'next/navigation';

import { isDesignPreviewEnabled } from '@/lib/env';
import { isLocale, type Locale } from '@/lib/i18n';
import { MEMBER_ROLES, type MemberRole } from '@/lib/org/types';
import { PrefsProvider } from '@/lib/prefs';
import { inAutomaticCountries } from '@/lib/templates/content-repost/automatic';
import { DOOR_ORDER } from '@/lib/templates/content-repost/doors';
import { OWNER_FILE_STAGES } from '@/lib/templates/content-repost/stages';
import { ACTIVE_FIXTURE, EMPTY_FIXTURE, FIXTURE_YOUTUBE_ACCOUNT, fixtureRunId } from '@/lib/workspace/fixtures';
import type { WorkflowRun, WorkspaceData } from '@/lib/workspace/types';
import { platformCopy } from '@/lib/platform/copy';
import { DashboardShell } from '@/components/shell/DashboardShell';
import { PlatformView } from '@/app/(dashboard)/platform/platform-view';
import type { UploadsInitial } from '@/components/uploads/upload-provider';

import type { PreviewField } from './clips-preview';
import { isPreviewPage } from './pages';
import { previewErasure, previewReviews, previewStops, previewVault } from './platform-preview';
import { PreviewPageBody } from './preview-pages';
import type { PreviewPull } from './takeout-preview';

export const dynamic = 'force-dynamic';

const FIELDS = ['idle', 'looking', 'found', 'already', 'refused', 'reading', 'notyours', 'chosen', 'nochannel', 'sample', 'picked', 'waits'] as const satisfies readonly PreviewField[];
const PULLS = ['sending', 'paused', 'over'] as const satisfies readonly PreviewPull[];
const LASTS = ['uploading', 'stopped', 'needsfile', 'unreachable', 'processing', 'sample'] as const;
type Last = (typeof LASTS)[number];

/** The run the last screen is about: one made from its owner's file (ADR-173), the newest of the workspace. */
const LAST_RUN = fixtureRunId(17);
const LAST_FILE = { name: 'a-whole-year-of-the-podcast.mp4', sizeBytes: 1_840_000_000 } as const;
const LAST_AT = '2026-10-23T08:14:58.000Z';

const NO_UPLOADS: UploadsInitial = { uploads: [], shown: null };

/** The video the install keeps on its server, for `?field=sample`. */
const SAMPLE = { videoId: 'sampleVid01', accountId: FIXTURE_YOUTUBE_ACCOUNT, fileName: 'sample.mp4', fileSizeBytes: 1_840_000_000, durationMs: 2_776_000 } as const;

const withSample = (data: WorkspaceData): WorkspaceData => ({
  ...data,
  installs: data.installs.map((install) => (install.templateId === 'content-repost' ? { ...install, sample: SAMPLE } : install)),
});

/**
 * What `?last=` draws: the run, and this tab's uploads with no network. An upload is sent or stopped with its window
 * closed, so the top bar's control opens it; the rest open on the run. `asked` is what the run's server would say
 * of its file.
 */
function lastScreenAt(last: Last): { run: WorkflowRun; uploads: UploadsInitial } {
  const rendering = ACTIVE_FIXTURE.runs.find((run) => run.id === fixtureRunId(11))!;
  // a file that is in: its first stage is done and the hearing runs
  const isIn = last === 'processing' || last === 'sample';
  const run: WorkflowRun = {
    ...rendering,
    id: LAST_RUN,
    engineRunId: '1017',
    startedAt: LAST_AT,
    progress: {
      seq: 1,
      receivedAt: LAST_AT,
      floor: 0,
      stages: OWNER_FILE_STAGES.map((id, i) => ({ id, expected: 60, state: isIn && i === 0 ? 'done' : isIn && i === 1 ? 'running' : 'pending' })),
    },
    request: {
      ...rendering.request!,
      videoId: 'previewVid1',
      title: 'A whole year of the podcast',
      file: LAST_FILE,
      ...(last === 'sample' ? { ready: true } : isIn ? { fileWhole: true } : {}),
    },
  };

  if (last === 'uploading' || last === 'stopped') {
    const stopped = last === 'stopped';
    const upload = {
      runId: LAST_RUN,
      ...LAST_FILE,
      received: Math.round(LAST_FILE.sizeBytes * 0.4),
      state: stopped ? ('stopped' as const) : ('sending' as const),
      stop: stopped ? ('stopped' as const) : null,
    };
    return { run, uploads: { uploads: [upload], shown: null } };
  }
  const asked = last === 'needsfile' ? { [LAST_RUN]: 'missing' as const } : last === 'unreachable' ? { [LAST_RUN]: 'unreachable' as const } : undefined;
  return { run, uploads: { uploads: [], shown: LAST_RUN, asked } };
}

/**
 * The design preview — the dashboard shell on fixture data, with no session
 * and no database, so a page can be looked at (and screenshotted) in every
 * state. It exists only when `UWU_DESIGN_PREVIEW=1` is set at runtime; the
 * production Worker never sets it, so there it is a 404.
 *
 *   /design-preview/overview?state=empty|active&locale=en|ar&role=owner|admin|member|viewer
 *   /design-preview/workflow — the workflow viewer open over Engines, on a fixture
 *   /design-preview/clips — the clips panel with every run of the fixture open, answered by the preview;
 *     `&country=DE` shows it to a person in one of the automatic way's countries (ADR-173);
 *     `&field=idle|looking|found|refused|nochannel|sample` opens its one field in that state, and
 *     `&field=reading|notyours|chosen` with a link being read, one of another channel's video, and a video that waits
 *     for its file; `&field=already` holds a video that already has a run, so "Process video" asks first; with
 *     `&trial=automatic`, `&field=picked` holds a video of the channel that Google may not hand over yet, and
 *     `&field=waits` shows the ones on their way;
 *     `&last=uploading|stopped|needsfile|unreachable|processing|sample` the last screen of a run made from a file,
 *     and `&trial=takeout&pull=sending|paused|over` how a pull from a Takeout archive goes once one is chosen;
 *     `&tour=first` lets the tour open by itself, as on a first visit
 *   /design-preview/billing-rights — the billing page of an organization that was granted something, its package about to
 *     shrink; `state=empty` when that part could not be read. `/design-preview/billing` is the page of all the others
 *   /design-preview/platform — the platform page, as a platform administrator sees it; `state=active` with two
 *     handovers and two stopped returns waiting and an account's erasure planned, `state=empty` with none and before any plan is read
 *
 * `role` shows what a less privileged member sees — controls their role may not
 * use are not offered (the server refuses them regardless).
 */
export default async function DesignPreviewPage(props: {
  params: Promise<{ page: string }>;
  searchParams: Promise<{ state?: string; locale?: string; role?: string; country?: string; trial?: string; field?: string; last?: string; pull?: string; tour?: string }>;
}) {
  const [params, searchParams] = await Promise.all([props.params, props.searchParams]);
  if (!isDesignPreviewEnabled() || !isPreviewPage(params.page)) notFound();

  const field = FIELDS.find((name) => name === searchParams.field) ?? null;
  const last = LASTS.find((name) => name === searchParams.last) ?? null;
  const pull = PULLS.find((name) => name === searchParams.pull) ?? null;
  const lastScreen = last ? lastScreenAt(last) : null;
  const workspace = searchParams.state === 'empty' ? EMPTY_FIXTURE : ACTIVE_FIXTURE;
  const sampled = field === 'sample' ? withSample(workspace) : workspace;
  const data = lastScreen ? { ...sampled, runs: [lastScreen.run, ...sampled.runs] } : sampled;
  const locale: Locale = isLocale(searchParams.locale) ? searchParams.locale : 'en';
  const role: MemberRole = MEMBER_ROLES.find((r) => r === searchParams.role) ?? 'owner';
  const inside = inAutomaticCountries(searchParams.country);
  // `?trial=takeout` draws the way open, as for a workspace that tries it (`door-trials.ts`)
  const trial = DOOR_ORDER.filter((id) => id === searchParams.trial);
  const org = { id: '11111111-1111-4111-8111-111111111111', name: 'Acme Trading', slug: 'acme', avatarUrl: null, role, memberCount: data.memberCount };

  return (
    <PrefsProvider initialLocale={locale}>
      <DashboardShell
        data={data}
        dropped={0}
        incomplete={false}
        loadedAt="2026-10-23T08:15:00.000Z"
        userName="Zac"
        email="zac@example.com"
        handle="zac"
        avatarUrl={null}
        activeOrg={org}
        // while a file is sent, a second workspace to choose: switching to it asks first
        orgs={last === 'uploading' ? [org, { ...org, id: '22222222-2222-4222-8222-222222222222', name: 'Nile Studio', slug: 'nile-studio' }] : [org]}
        role={role}
        platformAdmin={params.page === 'platform'}
        // given on every address, so an upload begun in a preview is drawn and never sent
        uploadsInitial={lastScreen?.uploads ?? NO_UPLOADS}
      >
        {params.page === 'platform' ? (
          <PlatformView
            copy={platformCopy(locale)}
            reviews={searchParams.state === 'empty' ? [] : previewReviews(locale)}
            stops={searchParams.state === 'empty' ? [] : previewStops(locale)}
            erasure={searchParams.state === 'empty' ? null : previewErasure(locale)}
            vault={previewVault(locale, searchParams.state === 'empty')}
          />
        ) : (
          <PreviewPageBody
            page={params.page}
            empty={searchParams.state === 'empty'}
            inside={inside}
            field={field}
            trial={trial}
            pull={pull}
            firstVisit={searchParams.tour === 'first'}
          />
        )}
      </DashboardShell>
    </PrefsProvider>
  );
}
