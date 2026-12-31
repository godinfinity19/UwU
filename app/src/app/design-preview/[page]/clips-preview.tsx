'use client';

import { useState, type JSX } from 'react';

import { fail, ok, type Found } from '@/lib/action-result';
import type { ClipsAutomationView, SourceChoice, StoryAutomationView } from '@/lib/automation/automations';
import type { SourceVideo } from '@/lib/automation/sources';
import { defaultClipsSettings, defaultStoriesSettings } from '@/lib/automation/defaults';
import type { ClipsSettings, StoriesSettings } from '@/lib/automation/settings';
import type { WrittenWords } from '@/lib/editor/words';
import type { GoogleView } from '@/lib/google-way/view';
import { hasFacts, type AccountFacts, type AccountFactsById, type FactPlatform, type FactsFor } from '@/lib/publishing/account-facts';
import type { MentionSuggestion } from '@/lib/publishing/mention-handles';
import type { VimeoPrivacy } from '@/lib/publishing/options/limits';
import type { PinterestBoard, TikTokCreator, YouTubeCategory, YouTubeLanguage } from '@/lib/publishing/options/types';
import {
  CLIPS_FAILED,
  CLIPS_RUNNING,
  clipsStages,
  FIXTURE_INSTAGRAM_ACCOUNT,
  FIXTURE_PAGE_ACCOUNT,
  FIXTURE_PINTEREST_ACCOUNT,
  FIXTURE_SNAPCHAT_ACCOUNT,
  FIXTURE_TIKTOK_ACCOUNT,
  FIXTURE_VIMEO_ACCOUNT,
  FIXTURE_X_ACCOUNT,
  FIXTURE_YOUTUBE_ACCOUNT,
  fixtureRunId,
} from '@/lib/workspace/fixtures';
import type { ClipsRunView } from '@/app/(dashboard)/workflows/clips-actions';
import { clipFiles, type ClipsAnswer } from '@/app/(dashboard)/workflows/clips-model';
import { ClipsSourceProvider, type ClipsSource } from '@/app/(dashboard)/workflows/clips-source';
import { LongToShortsView } from '@/app/(dashboard)/workflows/long-to-shorts/long-to-shorts-view';
import { whenNamed, type FieldState } from '@/app/(dashboard)/workflows/long-to-shorts/source-field-model';
import type { RunPublishing } from '@/app/(dashboard)/workflows/publish-actions';
import type { SampleView } from '@/app/(dashboard)/workflows/sample-actions';
import type { PublishedByRun } from '@/lib/publishing/published';
import type { DoorId } from '@/lib/templates/content-repost/doors';
import type { ChosenVideo, PickedVideo } from '@/lib/templates/content-repost/find';
import { youtubeVideoId } from '@/lib/templates/content-repost/link';
import { OpenDoors } from '@/lib/templates/content-repost/open-doors';
import type { PublishingPlatform } from '@/types/db';

import { previewTakeout, type PreviewPull } from './takeout-preview';

/**
 * Long to Shorts, the workflow's page (ADR-114), on the fixture's content-repost install
 * (`lib/workspace/fixtures.ts`), each run answered here instead of by its server: one waiting its turn and one
 * rendering in the queue; in the processed videos, one finished with two clips and one left out, one that made
 * eight stories (StoryX, the first up on the Page and the second waiting for its hour), one stopped while reading
 * its video, and one whose engine no longer takes the run key, with the control that sets clips up again. Three of the videos kept their title and picture, one of them titled in Arabic; the two older ones
 * kept neither. Both n8n connections answer that their engines hold the workflow; the other one is not set up.
 * The fixture's two server checks are linked to the same install, as they would be, and are not listed.
 * `?role=viewer` shows what a viewer gets; `?state=empty` is an organization with no engine clips can be made
 * on. A file is always found to be one video of the fixture's channel, no install has a sample, and a start answers
 * with the fixture's waiting run, so the last screen shows a run with one ahead of it.
 */

const QUEUED = fixtureRunId(12);
const RENDERING = fixtureRunId(11);
const MADE = fixtureRunId(13);
const STOPPED = fixtureRunId(14);
const KEY_CHANGED = fixtureRunId(15);
const STORIES = fixtureRunId(16);
/** The run the last screen draws (`?last=`). */
const LAST = fixtureRunId(17);

/** A passage's eight parts (StoryX): each ends at its last pause past its twentieth second, never past its thirtieth. */
const PASSAGE_SECONDS = [27.4, 29.1, 24.8, 30, 26.2, 28.7, 22.9, 29.6];

/** Every clip's still is the hero's picture, cropped to the clip's shape: the files themselves live on a server. */
const STILL = '/brand/eco-hero-640.webp';
/** And the clip the player plays is the hero's own loop: a real video, with no server to ask. */
const MOVING = '/brand/eco-hero.webm';

/**
 * The fixture's two YouTube channels as full automation offers them: the first with a picture (the hero's, since a
 * channel's own comes through the account's route), the second without one, so both faces can be seen.
 */
const PREVIEW_CHANNELS = [
  { id: 'a0000000-0000-4000-8000-0000000000y1', name: 'Fardous TAROT', handle: '@fardoustarot', picture: STILL, link: 'https://www.youtube.com/channel/UCa1b2c3d4e5f6g7h8i9j0kL' },
  { id: 'a0000000-0000-4000-8000-0000000000y2', name: 'قناة الحكايات', handle: '@hekayat', picture: null, link: 'https://www.youtube.com/channel/UCb2c3d4e5f6g7h8i9j0kLm1' },
] as const satisfies readonly SourceChoice[];

const view = (status: ClipsRunView['status'], progress: unknown, rest: Partial<ClipsRunView> = {}): ClipsRunView => ({
  status,
  progress,
  error: null,
  clips: [],
  dropped: [],
  format: 'clips',
  madeAsAsked: true,
  hooks: null,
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
            // clip 1 has a small copy, played in the page; clip 3 is of a run that kept none, and opens in a tab. Clip 3
            // lasts three minutes, as the owner's do, so Facebook takes it as a video on the Page, not a Reel (PRD-37)
            { n: 1, seconds: 84.6, bytes: 18_430_000, checks: [], preview: true },
            { n: 3, seconds: 184.2, bytes: 36_840_000, checks: ['loudness-off', 'voice-not-cleaned'], preview: false },
          ],
          dropped: [{ n: 2, stage: 'inspect', why: 'black-picture' }],
        }),
      );
    case STORIES:
      return ok(
        view('succeeded', { seq: 512, stages: clipsStages(null) }, {
          clips: PASSAGE_SECONDS.map((seconds, index) => ({ n: index + 1, seconds, bytes: Math.round(seconds * 210_000), checks: [], preview: true })),
          format: 'stories',
        }),
      );
    case STOPPED:
      return ok(view('failed', { seq: CLIPS_FAILED.seq, stages: CLIPS_FAILED.stages }, { error: 'fetch-info: video-unavailable' }));
    case LAST:
      // its stages stand on its row: a server that says only that it works keeps the run followed
      return ok(view('running', null));
    case KEY_CHANGED:
      return fail('clips.err.notSetUp');
    default:
      return fail('clips.err.notFound');
  }
}

const PAGE_ACCOUNT = FIXTURE_PAGE_ACCOUNT;
const INSTAGRAM_ACCOUNT = FIXTURE_INSTAGRAM_ACCOUNT;

/**
 * The fixture organisation publishes to a Page and the Instagram account linked to it, a YouTube channel, a TikTok
 * account, a Snapchat public profile, an X account, a Pinterest account and a Vimeo account: clip 1 is up on the Page
 * and on YouTube and on its way to Instagram; clip 3 is up on X and TikTok refused it.
 */
const PUBLISHING: RunPublishing = {
  accounts: [
    { id: PAGE_ACCOUNT, platform: 'facebook', name: 'Corner Shop', handle: null, parentId: null, status: 'connected', connectedAt: '2026-11-13T09:00:00.000Z', picture: null, link: null, unlinked: false },
    {
      id: INSTAGRAM_ACCOUNT,
      platform: 'instagram',
      name: 'cornershop',
      handle: 'cornershop',
      parentId: PAGE_ACCOUNT,
      status: 'connected',
      connectedAt: '2026-11-13T09:00:00.000Z',
      picture: null,
      link: null,
      unlinked: false,
    },
    {
      id: FIXTURE_YOUTUBE_ACCOUNT,
      platform: 'youtube',
      name: 'Corner Shop',
      handle: '@cornershop',
      parentId: null,
      status: 'connected',
      connectedAt: '2026-11-18T09:00:00.000Z',
      picture: null,
      link: null,
      unlinked: false,
    },
    {
      id: FIXTURE_TIKTOK_ACCOUNT,
      platform: 'tiktok',
      name: 'Corner Shop',
      handle: 'cornershop',
      parentId: null,
      status: 'connected',
      connectedAt: '2026-11-18T09:00:00.000Z',
      picture: null,
      link: null,
      unlinked: false,
    },
    {
      id: FIXTURE_SNAPCHAT_ACCOUNT,
      platform: 'snapchat',
      name: 'Corner Shop',
      handle: 'cornershop',
      parentId: null,
      status: 'connected',
      connectedAt: '2026-11-18T09:00:00.000Z',
      picture: null,
      link: null,
      unlinked: false,
    },
    {
      id: FIXTURE_X_ACCOUNT,
      platform: 'x',
      name: 'Corner Shop',
      handle: 'cornershop',
      parentId: null,
      status: 'connected',
      connectedAt: '2026-11-18T09:00:00.000Z',
      picture: null,
      link: null,
      unlinked: false,
    },
    {
      id: FIXTURE_PINTEREST_ACCOUNT,
      platform: 'pinterest',
      name: 'Corner Shop',
      handle: 'cornershop',
      parentId: null,
      status: 'connected',
      connectedAt: '2026-11-18T09:00:00.000Z',
      picture: null,
      link: null,
      unlinked: false,
    },
    {
      id: FIXTURE_VIMEO_ACCOUNT,
      platform: 'vimeo',
      name: 'Corner Shop',
      handle: null,
      parentId: null,
      status: 'connected',
      connectedAt: '2026-11-25T09:00:00.000Z',
      picture: null,
      link: null,
      unlinked: false,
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
      scheduledFor: null,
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
      scheduledFor: null,
      updatedAt: '2026-11-13T10:05:00.000Z',
    },
    {
      // clip 1 is up on YouTube too, so its logos stand two side by side with their one check
      id: 'b0000000-0000-4000-8000-000000000006',
      accountId: FIXTURE_YOUTUBE_ACCOUNT,
      runId: MADE,
      clipNumber: 1,
      status: 'published',
      permalink: 'https://www.youtube.com/shorts/dQw4w9WgXcQ',
      error: null,
      scheduledFor: null,
      updatedAt: '2026-11-13T10:07:00.000Z',
    },
    {
      // clip 3 is up on X and TikTok refused it, so the card shows its soft warm frame and why
      id: 'b0000000-0000-4000-8000-000000000007',
      accountId: FIXTURE_X_ACCOUNT,
      runId: MADE,
      clipNumber: 3,
      status: 'published',
      permalink: 'https://x.com/cornershop/status/1',
      error: null,
      scheduledFor: null,
      updatedAt: '2026-11-13T10:08:00.000Z',
    },
    {
      id: 'b0000000-0000-4000-8000-000000000008',
      accountId: FIXTURE_TIKTOK_ACCOUNT,
      runId: MADE,
      clipNumber: 3,
      status: 'failed',
      permalink: null,
      error: 'pub.err.limit',
      scheduledFor: null,
      updatedAt: '2026-11-13T10:09:00.000Z',
    },
    {
      // clip 2 waits for its time on Instagram, so the list shows a scheduled one and its "Call off"
      id: 'b0000000-0000-4000-8000-000000000003',
      accountId: INSTAGRAM_ACCOUNT,
      runId: MADE,
      clipNumber: 2,
      status: 'scheduled',
      permalink: null,
      error: null,
      scheduledFor: '2026-11-20T18:30:00.000Z',
      updatedAt: '2026-11-13T10:06:00.000Z',
    },
    {
      // the stories run's first part is up on the Page as a story, and its second waits for its hour there
      id: 'b0000000-0000-4000-8000-000000000004',
      accountId: PAGE_ACCOUNT,
      runId: STORIES,
      clipNumber: 1,
      status: 'published',
      permalink: 'https://www.facebook.com/stories/1',
      error: null,
      scheduledFor: null,
      updatedAt: '2026-11-13T11:00:00.000Z',
    },
    {
      id: 'b0000000-0000-4000-8000-000000000005',
      accountId: PAGE_ACCOUNT,
      runId: STORIES,
      clipNumber: 2,
      status: 'scheduled',
      permalink: null,
      error: null,
      scheduledFor: '2026-11-20T19:30:00.000Z',
      updatedAt: '2026-11-13T11:00:00.000Z',
    },
  ],
  // clip 3 waits as a draft the pipeline prepared (ADR-143): the writer wrote no words for it, so it took our plain ones
  drafts: [
    {
      id: 'd0000000-0000-4000-8000-000000000003',
      clip: 3,
      written: false,
      sensitive: [],
      request: {
        runId: MADE,
        clip: 3,
        accountIds: [PAGE_ACCOUNT, INSTAGRAM_ACCOUNT],
        when: { mode: 'now' },
        facebook: { title: 'A year of the podcast', description: 'A year of the podcast', hashtags: [], countries: [], minAge: null, aiLabel: false, draft: false, cover: false, abTest: null },
        instagram: { caption: 'A year of the podcast', hashtags: [], shareToFeed: true, collaborators: [], peopleTags: [], coverAtMs: null, audioName: '', trial: 'off', aiLabel: false },
        youtube: null,
        tiktok: null,
        snapchat: null,
        x: null,
        pinterest: null,
        vimeo: null,
        stories: null,
      },
    },
  ],
};

/** The fixture TikTok account's settings: every visibility, and Duet turned off in TikTok, so the window shows a greyed one. */
const CREATOR: TikTokCreator = {
  nickname: 'Corner Shop',
  username: 'cornershop',
  privacyOptions: ['PUBLIC_TO_EVERYONE', 'MUTUAL_FOLLOW_FRIENDS', 'FOLLOWER_OF_CREATOR', 'SELF_ONLY'],
  commentDisabled: false,
  duetDisabled: true,
  stitchDisabled: false,
  maxSeconds: 600,
};

/** How long the fixture takes to answer for one account: long enough to see the sending, short enough to wait for. */
const SEND_MS = 1_100;

/** The accounts the preview's captions may mention: the workspace's own, then two mentioned before. */
const MENTIONS: readonly MentionSuggestion[] = [
  { handle: 'cornershop', uses: 0, own: true },
  { handle: 'nour.adel', uses: 4, own: false },
  { handle: 'omar_said', uses: 2, own: false },
];

/** The fixture Pinterest account's boards, one in Arabic. */
const BOARDS: readonly PinterestBoard[] = [
  { id: '549755885175', name: 'New in the shop' },
  { id: '549755885176', name: 'وصفات المخبز' },
];

/** The fixture Vimeo account is on a free plan: Unlisted is for paid plans, so the window shows it locked, with why. */
const VIMEO_VIEWS: readonly VimeoPrivacy[] = ['anybody', 'nobody'];

/** A few of the categories YouTube lists, as it names them in English (ADR-153). */
const YOUTUBE_CATEGORIES: readonly YouTubeCategory[] = [
  { id: '22', title: 'People & Blogs' },
  { id: '24', title: 'Entertainment' },
  { id: '26', title: 'Howto & Style' },
  { id: '27', title: 'Education' },
];

/** A few of the languages YouTube lists, as it names them in English (ADR-155). */
const YOUTUBE_LANGUAGES: readonly YouTubeLanguage[] = [
  { code: 'ar', name: 'Arabic' },
  { code: 'en', name: 'English' },
  { code: 'fr', name: 'French' },
  { code: 'de', name: 'German' },
  { code: 'es-419', name: 'Spanish (Latin America)' },
  { code: 'tr', name: 'Turkish' },
  { code: 'ur', name: 'Urdu' },
];

/** What the window reads of a fixture account as it opens, by its platform (ADR-155). */
const FIXTURE_FACTS: { readonly [P in FactPlatform]: FactsFor<P> } = {
  tiktok: { platform: 'tiktok', creator: CREATOR },
  pinterest: { platform: 'pinterest', boards: BOARDS },
  vimeo: { platform: 'vimeo', views: VIMEO_VIEWS },
  youtube: { platform: 'youtube', categories: YOUTUBE_CATEGORIES, languages: YOUTUBE_LANGUAGES },
};

/** The fixture's answer for the accounts a window asks about: each by its platform, as the server answers. */
function fixtureFacts(accountIds: readonly string[]): AccountFactsById {
  const answers: Record<string, Found<AccountFacts>> = {};
  for (const accountId of accountIds) {
    const platform = PUBLISHING.accounts.find((account) => account.id === accountId)?.platform;
    if (platform && hasFacts(platform)) answers[accountId] = ok(FIXTURE_FACTS[platform]);
  }
  return answers;
}

/** What the fixture writer hands back for one platform: Arabic, as a customer's clip would be written for. */
const WRITTEN: WrittenWords = {
  title: 'اللي خانك مايستاهلش دمعة',
  text: 'إزاي تقوم تاني بعد ما أقرب الناس خذلك؟ الكلام ده ليك.',
  tags: ['تعافي', 'قوة'],
  alt: 'رجل يتحدث إلى الكاميرا في غرفة هادئة.',
};

/**
 * The fixture's writer: there or not, words that come back after a moment for every platform asked, and X's held as
 * too long, so the control, its waiting and a platform it could not write for can all be seen. Its cinematic cover is
 * the frame the page drew, handed back after a moment, so the maker's stages and its result can be seen too.
 */
function previewEditor(ready: boolean): NonNullable<ClipsSource['editor']> {
  const soon = <T,>(value: T): Promise<T> => new Promise((resolve) => setTimeout(() => resolve(value), SEND_MS));
  return {
    read: async () => ok({ ready }),
    write: async (_runId, _clip, platforms) => {
      const words: { [P in PublishingPlatform]?: WrittenWords } = {};
      for (const platform of platforms) if (platform !== 'x') words[platform] = WRITTEN;
      return soon(ok({ words, held: platforms.includes('x') ? { x: 'tooLong' as const } : {}, sensitive: [], language: 'ar-EG' }));
    },
    pick: async () => soon(ok({ atMs: 2_000, face: true, smiling: true })),
    paint: async (_runId, frame) => {
      const image = await new Promise<string>((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.readAsDataURL(frame);
      });
      return soon(ok({ image }));
    },
  };
}

/**
 * A run's hook lines, clips or stories (ADR-141 #3, ADR-152): each one's line is written after a moment, the even ones
 * left to the plain line, and the burn is started after another; that run then reads as burned, so the gallery's line
 * and its "Write the hooks again" can be seen.
 */
function previewHooks(onBurn: (runId: string) => void): NonNullable<ClipsSource['hooks']> {
  const soon = <T,>(value: T): Promise<T> => new Promise((resolve) => setTimeout(() => resolve(value), SEND_MS));
  return {
    write: async (_runId, n) => soon(ok({ n, hook: n % 2 === 1 ? 'سنة كاملة في البودكاست، وده اللي اتعلمته' : null, language: 'ar' as const, held: null, writer: true })),
    burn: async (runId) => {
      onBurn(runId);
      return soon(ok({ hooksRunId: 'b0000000-0000-4000-8000-000000000016' }));
    },
  };
}

/** An automation and its last videos as a source starts from: none until it is saved on, unless one is handed in. */
type AutomationStart<V extends { automation: unknown; recent: unknown }> = Pick<V, 'automation' | 'recent'>;

/**
 * Full StoryX's automation (ADR-139, ADR-141): one YouTube channel to choose, the fixture's Pages and Instagram
 * accounts to send to, off until it is saved on, and then two videos at two of their steps, so the switch, the window
 * and the list of videos can each be seen. `start` begins it on instead, with its videos (the Automation tab's preview).
 */
function previewAutomation(start: AutomationStart<StoryAutomationView> = { automation: null, recent: [] }): ClipsSource['automation'] {
  const soon = <T,>(value: T): Promise<T> => new Promise((resolve) => setTimeout(() => resolve(value), SEND_MS));
  const accounts = PUBLISHING.accounts.flatMap((account) =>
    account.platform === 'facebook' || account.platform === 'instagram' ? [{ id: account.id, platform: account.platform, name: account.name }] : [],
  );
  let view: StoryAutomationView = {
    sources: [PREVIEW_CHANNELS[0]],
    accounts,
    ...start,
  };
  return {
    read: async () => soon(ok(view)),
    save: async (input) => {
      const asked = input as { accountId: string; settings: StoriesSettings; enabled: boolean };
      view = {
        ...view,
        automation: { enabled: asked.enabled, sourceAccountId: asked.accountId, settings: asked.settings, rightsAt: '2026-11-28T12:00:00.000Z' },
        recent: asked.enabled
          ? [
              { title: 'سنة كاملة في البودكاست، وده اللي اتعلمته', step: 'write', why: null, at: '2026-11-28T12:05:00.000Z' },
              { title: 'A whole year of the podcast', step: 'done', why: null, at: '2026-11-28T11:00:00.000Z' },
            ]
          : view.recent,
      };
      return soon(ok(view));
    },
  };
}

/**
 * The channel's videos tab: two YouTube channels to choose between, the first page of eight videos (two out since
 * full automation was turned on, one made already, and a Short, a live stream, one not public and one without a length
 * that cannot be made) with more to load, and a second page of three that ends the list, so every row's state, the
 * filters and "Show 50 more" can be seen.
 */
function previewChannel(): ClipsSource['channel'] {
  const soon = <T,>(value: T): Promise<T> => new Promise((resolve) => setTimeout(() => resolve(value), SEND_MS));
  const channels = [...PREVIEW_CHANNELS];
  const row = (n: number, title: string, publishedAt: string, more: Partial<SourceVideo> = {}): SourceVideo => ({
    id: `c0000000-0000-4000-8000-0000000000${String(n).padStart(2, '0')}`,
    videoId: `vid${String(n).padStart(8, '0')}`,
    title,
    publishedAt,
    seconds: 1500 + n * 97,
    eligibility: 'eligible',
    state: 'listed',
    runId: null,
    workedAt: null,
    ...more,
  });
  const first = [
    row(1, 'سنة كاملة في البودكاست، وده اللي اتعلمته', '2026-11-29T09:00:00.000Z'),
    row(2, 'A whole year of the podcast: what changed', '2026-11-28T20:00:00.000Z', { runId: STORIES, workedAt: '2026-11-28T20:05:00.000Z' }),
    row(3, 'Reading the cards live with you', '2026-11-27T19:00:00.000Z', { eligibility: 'live' }),
    row(4, 'ثلاث دقائق عن الحظ', '2026-11-26T10:00:00.000Z', { seconds: 58, eligibility: 'short' }),
    row(5, 'The tower card, explained slowly', '2026-11-24T10:00:00.000Z'),
    row(6, 'أسئلة المتابعين: الحلقة الأولى', '2026-11-22T10:00:00.000Z', { eligibility: 'not-public' }),
    row(7, 'What the moon card asks of you', '2026-11-20T10:00:00.000Z', { seconds: 0, eligibility: 'short' }),
    row(8, 'حكاية الكارت الأخير', '2026-11-18T10:00:00.000Z', { eligibility: null }),
  ];
  const second = [
    row(9, 'The first episode, recorded again', '2026-11-15T10:00:00.000Z'),
    row(10, 'لقاء مع ضيف من بعيد', '2026-11-12T10:00:00.000Z'),
    row(11, 'An old video that left the channel', '2026-11-10T10:00:00.000Z', { state: 'removed' }),
  ];
  return {
    read: async (ask) => {
      const accountId = ask.accountId ?? channels[0]!.id;
      if (accountId !== channels[0]!.id) return soon(ok({ channels, accountId, videos: [], cursor: null, more: false, watchedSince: null }));
      const page = ask.after === null ? { videos: first, cursor: 'next', more: true } : { videos: second, cursor: null, more: false };
      return soon(ok({ channels, accountId, ...page, watchedSince: '2026-11-28T17:00:00.000Z' }));
    },
    picture: () => STILL,
  };
}

/**
 * Full automation of clips (ADR-143): the fixture's YouTube channel to choose, every connected account to send to,
 * off until it is saved on, so the switch and its window can be seen. `start` begins it on, with its videos.
 */
function previewClipsAutomation(start: AutomationStart<ClipsAutomationView> = { automation: null, recent: [] }): ClipsSource['clipsAutomation'] {
  const soon = <T,>(value: T): Promise<T> => new Promise((resolve) => setTimeout(() => resolve(value), SEND_MS));
  let view: ClipsAutomationView = {
    sources: [PREVIEW_CHANNELS[0]],
    accounts: PUBLISHING.accounts.map((account) => ({ id: account.id, platform: account.platform, name: account.name })),
    ...start,
  };
  return {
    read: async () => soon(ok(view)),
    save: async (input) => {
      const asked = input as { accountId: string; settings: ClipsSettings; enabled: boolean };
      view = { ...view, automation: { enabled: asked.enabled, sourceAccountId: asked.accountId, settings: asked.settings, rightsAt: '2026-11-29T12:00:00.000Z' } };
      return soon(ok(view));
    },
  };
}

const NOTHING_FROM_GOOGLE: GoogleView = { grants: [], waits: [] };

/** One video in each standing a video that waits for Google can have, and one that stopped, under a permission that holds. */
const WAITING_FOR_GOOGLE: GoogleView = {
  grants: [{ channelId: `UC${'p'.repeat(22)}`, channel: PREVIEW_CHANNELS[0].name, until: '2027-04-22T12:00:00.000Z' }],
  waits: [
    { title: 'A whole year of the podcast', standing: { kind: 'preparing' as const, until: '2026-12-31T12:00:00.000Z' } },
    { title: 'لقاء مع ضيف من بعيد', standing: { kind: 'next-day' as const, until: '2026-12-25T09:30:00.000Z' } },
    { title: 'The first episode, recorded again', standing: { kind: 'soon' as const, until: null } },
    { title: 'Questions from the listeners', standing: { kind: 'ready' as const, until: null } },
    { title: 'The day we almost stopped', standing: { kind: 'stopped' as const, why: 'google.why.not-in-export' as const } },
  ].map((wait, n) => ({ ...wait, jobId: `wait-${n}`, picture: STILL })),
};

/** The automatic way before anyone agreed: a picked video asks for the consent, whose dialog is never opened here. */
function previewGoogle(view = NOTHING_FROM_GOOGLE): ClipsSource['google'] {
  return {
    read: async () => ok(view),
    start: async () => fail('google.why.grant-ended'),
    agree: async () => fail('pub.err.notSetUp'),
    stop: async () => ok({ ...view, grants: [] }),
  };
}

const FIELD_FILE = 'a-whole-year-of-the-podcast.mp4';
const FIELD_SIZE = 1_840_000_000;
/** The video the field's states are about, as YouTube names it. */
const FIELD_VIDEO: ChosenVideo = { videoId: 'previewVid1', accountId: FIXTURE_YOUTUBE_ACCOUNT, title: 'A whole year of the podcast', picture: STILL, seconds: 2776 };
/** The same as the channel's list holds it, which Google may hand over. */
const LISTED_VIDEO: PickedVideo = { ...FIELD_VIDEO, rowId: 'preview-row' };
/** The one video that is on another channel. */
const ANOTHERS_VIDEO = 'anotherVid1';
const ANOTHERS_LINK = `https://www.youtube.com/watch?v=${ANOTHERS_VIDEO}`;

function previewSource(writerReady = true): ClipsSource {
  let reads = 0;
  const soon = <T,>(value: T): Promise<T> => new Promise((resolve) => setTimeout(() => resolve(value), SEND_MS));
  const burned = new Set<string>();
  // a run cancelled here stops a read later, as a server does between two of its steps
  const cancelled = new Map<string, number>();
  return {
    automation: previewAutomation(),
    clipsAutomation: previewClipsAutomation(),
    channel: previewChannel(),
    google: previewGoogle(),
    editor: previewEditor(writerReady),
    hooks: previewHooks((runId) => burned.add(runId)),
    ready: async () => true,
    read: async (runId) => {
      reads += 1;
      const answer = answerFor(runId, reads);
      const asks = cancelled.get(runId);
      if (asks !== undefined && answer.ok) {
        cancelled.set(runId, asks + 1);
        return ok(asks === 0 ? { ...answer.value, stopping: true as const } : { ...answer.value, status: 'cancelled' as const, progress: null });
      }
      if (!burned.has(runId) || !answer.ok) return answer;
      return ok({ ...answer.value, hooks: { status: 'succeeded' as const, progress: null, error: null, shown: 'b0000000-0000-4000-8000-000000000016' } });
    },
    cancel: async (runId) => {
      cancelled.set(runId, 0);
      return soon(ok({ word: 'stopping' as const }));
    },
    files: (runId, n, version) => ({ ...clipFiles(runId, n, version), poster: STILL, preview: MOVING }),
    publishing: {
      read: async (runId) =>
        ok({
          ...PUBLISHING,
          publications: PUBLISHING.publications.filter((publication) => publication.runId === runId),
          drafts: runId === MADE ? PUBLISHING.drafts : [],
        }),
      setAside: async () => ok({ setAside: true }),
      // each account answers after a moment, as a platform does, so the window's sending is seen as it goes; the
      // fixture's X account refuses the clip, so a line that did not go and its reason can be seen too
      publish: async (request) => {
        await new Promise((resolve) => setTimeout(resolve, SEND_MS));
        return ok({
          outcomes: request.accountIds.map((accountId) =>
            accountId === FIXTURE_X_ACCOUNT && request.when.mode === 'now'
              ? { accountId, status: 'failed' as const, key: 'pub.err.limit' as const }
              : { accountId, status: request.when.mode === 'schedule' ? ('scheduled' as const) : ('processing' as const), key: null },
          ),
        });
      },
      advance: async (runId) => ok({ publications: PUBLISHING.publications.filter((publication) => publication.runId === runId) }),
      cancel: async () => ok({ publications: PUBLISHING.publications.filter((publication) => publication.status !== 'scheduled') }),
      facts: async (accountIds) => ok(fixtureFacts(accountIds)),
      mentions: async () => ok({ suggestions: MENTIONS }),
    },
    start: async () => ok({ runId: QUEUED }),
    takeout: previewTakeout(STILL),
    find: async () =>
      ok({ state: 'found' as const, video: { videoId: 'previewVid1', accountId: FIXTURE_YOUTUBE_ACCOUNT, title: 'A whole year of the podcast', picture: STILL } }),
    // any video's link is theirs but one, and only the field's own file is that video's, so each answer can be tried by hand
    readLink: async (link, fromGoogle) =>
      soon(ok(youtubeVideoId(link) === ANOTHERS_VIDEO ? { state: 'refused' as const, why: 'not-yours' as const } : { state: 'yours' as const, video: fromGoogle ? LISTED_VIDEO : FIELD_VIDEO })),
    checkFile: async (video, { name }) => soon(name === FIELD_FILE ? ok({ title: video.title }) : fail('clips.err.fileMismatch')),
    sample: async () => ok(null),
    destinations: async () => ok({ accounts: PUBLISHING.accounts }),
    picture: () => STILL,
  };
}

/**
 * One source for the page's life: a list follows its runs with it, and a new one would start each run over. The
 * Processing preview hands it in too, so the runs it follows answer there as they do here.
 */
export const PREVIEW_CLIPS_SOURCE = previewSource();

/** The same organisation before it gave the writer a key: the settings show the field a key is pasted into. */
const NO_KEY_SOURCE = previewSource(false);

/**
 * The workflow's settings, where the writer's key is kept (ADR-137): with a key saved, and `?state=empty` before one
 * is; `?role=viewer` reads how the writer stands and who can change it.
 */
export function WriterPreview({ empty }: { empty: boolean }): JSX.Element {
  return (
    <ClipsSourceProvider source={empty ? NO_KEY_SOURCE : PREVIEW_CLIPS_SOURCE}>
      <LongToShortsView openRun={null} autoTour={false} startTab="settings" />
    </ClipsSourceProvider>
  );
}

/** The channel's videos tab, as the page opens on it: the first page of the fixture's channel, with more to load. */
export function ChannelVideosPreview(): JSX.Element {
  return (
    <ClipsSourceProvider source={PREVIEW_CLIPS_SOURCE}>
      <LongToShortsView openRun={null} autoTour={false} startTab="channel" />
    </ClipsSourceProvider>
  );
}

const STORY_ACCOUNT_IDS = PUBLISHING.accounts.filter((account) => account.platform === 'facebook' || account.platform === 'instagram').map((account) => account.id);

/**
 * Both automations on, watching the fixture's first channel, each with the videos it worked on at every step a list
 * can show: one moving, one done, one stopped with our word for why. `?state=empty` is the same page before either
 * was ever turned on.
 */
const AUTOMATION_SOURCE: ClipsSource = {
  ...previewSource(),
  clipsAutomation: previewClipsAutomation({
    automation: {
      enabled: true,
      sourceAccountId: PREVIEW_CHANNELS[0].id,
      settings: { ...defaultClipsSettings(), destinations: PUBLISHING.accounts.map((account) => account.id) },
      rightsAt: '2026-11-29T12:00:00.000Z',
    },
    recent: [
      { title: 'سنة كاملة في البودكاست، وده اللي اتعلمته', step: 'make', why: null, at: '2026-11-29T09:20:00.000Z' },
      { title: 'A whole year of the podcast: what changed', step: 'done', why: null, at: '2026-11-28T20:40:00.000Z' },
      { title: 'The tower card, explained slowly', step: 'failed', why: 'auto.why.engine', at: '2026-11-24T10:30:00.000Z' },
    ],
  }),
  automation: previewAutomation({
    automation: {
      enabled: true,
      sourceAccountId: PREVIEW_CHANNELS[0].id,
      settings: { ...defaultStoriesSettings(), destinations: STORY_ACCOUNT_IDS },
      rightsAt: '2026-11-28T12:00:00.000Z',
    },
    recent: [
      { title: 'أسئلة المتابعين: الحلقة الأولى', step: 'schedule', why: null, at: '2026-11-29T08:00:00.000Z' },
      { title: 'What the moon card asks of you', step: 'done', why: null, at: '2026-11-27T10:00:00.000Z' },
    ],
  }),
};

/** The Automation tab: each automation's panel, its controls beside the videos it worked on. */
export function AutomationPreview({ empty }: { empty: boolean }): JSX.Element {
  return (
    <ClipsSourceProvider source={empty ? PREVIEW_CLIPS_SOURCE : AUTOMATION_SOURCE}>
      <LongToShortsView openRun={null} autoTour={false} startTab="automation" />
    </ClipsSourceProvider>
  );
}

/**
 * Where the fixture's runs sent their clips, as the page reads it (ADR-148): what the publications above add up to.
 * The finished run is up on the Page, YouTube and X, on its way to Instagram, and refused once by TikTok, so its card
 * asks for a review; the stories are up on the Page, one more waiting for its hour there.
 */
const PREVIEW_PUBLISHED: PublishedByRun = {
  [MADE]: { went: ['facebook', 'youtube', 'x'], waiting: ['instagram'], failed: 1 },
  [STORIES]: { went: ['facebook'], waiting: [], failed: 0 },
};

/** A state of the one field, as `?field=` names it. */
export type PreviewField = 'idle' | 'looking' | 'found' | 'already' | 'refused' | 'reading' | 'notyours' | 'chosen' | 'nochannel' | 'sample' | 'picked' | 'waits';

/** The video the install keeps on its server, for `?field=sample`. */
const FIELD_SAMPLE: SampleView = { title: 'A whole year of the podcast', picture: STILL, fileName: FIELD_FILE, sizeBytes: FIELD_SIZE };

/**
 * The sources of the states the page reaches by what the server says: no YouTube channel connected, an install that
 * keeps a sample (the page gives the fixture's install one), and a video that already has a run, which starts another
 * only with the person's word. `waits` holds videos on their way from Google, drawn where that way is open (`&trial=automatic`).
 */
const FIELD_SOURCES: Readonly<Partial<Record<PreviewField, ClipsSource>>> = {
  nochannel: { ...previewSource(), destinations: async () => ok({ accounts: PUBLISHING.accounts.filter((account) => account.platform !== 'youtube') }) },
  sample: { ...previewSource(), sample: async () => ok(FIELD_SAMPLE) },
  waits: { ...previewSource(), google: previewGoogle(WAITING_FOR_GOOGLE) },
  already: { ...previewSource(), start: async (_installId, _video, choices) => (choices.evenIfRunning ? ok({ runId: QUEUED }) : fail('clips.err.alreadyRunning')) },
};

/** The states of a pull from an archive that are not its way there, as `?pull=` names them. */
const PULL_SOURCES: Readonly<Record<PreviewPull, ClipsSource>> = {
  sending: PREVIEW_CLIPS_SOURCE,
  paused: { ...previewSource(), takeout: previewTakeout(STILL, 'paused') },
  over: { ...previewSource(), takeout: previewTakeout(STILL, 'over') },
};

/** What the field holds as the page opens; none where the server's answers say it (`FIELD_SOURCES`). */
function fieldStateOf(field: PreviewField | null): FieldState | undefined {
  switch (field) {
    case 'idle':
      return { kind: 'idle' };
    case 'looking':
      return { kind: 'looking', name: FIELD_FILE };
    case 'found':
    case 'already':
      return {
        kind: 'found',
        file: new File([], FIELD_FILE),
        facts: { name: FIELD_FILE, sizeBytes: FIELD_SIZE, durationMs: 2_776_000 },
        video: { videoId: 'previewVid1', accountId: FIXTURE_YOUTUBE_ACCOUNT, title: 'A whole year of the podcast', picture: STILL },
      };
    case 'picked':
      return whenNamed(LISTED_VIDEO);
    case 'reading':
      return { kind: 'reading', link: `https://www.youtube.com/watch?v=${FIELD_VIDEO.videoId}` };
    case 'chosen':
      return whenNamed(FIELD_VIDEO);
    case 'notyours':
      return { kind: 'refused', failure: fail('lts.link.notYours'), link: ANOTHERS_LINK };
    case 'refused':
      return { kind: 'refused', failure: fail('lts.refuse.none') };
    default:
      return undefined;
  }
}

/** The workflow's page as Workflows opens it, at rest: the tour is taken by hand here, so every check sees the page itself, unless `firstVisit` asks for the one that opens alone. */
export function ClipsPreview({ inside, field, trial, pull, firstVisit }: { inside: boolean; field: PreviewField | null; trial: readonly DoorId[]; pull: PreviewPull | null; firstVisit: boolean }): JSX.Element {
  const [initial] = useState(() => fieldStateOf(field));
  return (
    <ClipsSourceProvider source={(pull && PULL_SOURCES[pull]) || (field && FIELD_SOURCES[field]) || PREVIEW_CLIPS_SOURCE}>
      <OpenDoors trial={trial}>
        <LongToShortsView openRun={null} autoTour={firstVisit} published={PREVIEW_PUBLISHED} inside={inside} fieldInitial={initial} />
      </OpenDoors>
    </ClipsSourceProvider>
  );
}

/** History, as the page opens on it: every video as a card, its edge and its word saying how it stands (ADR-148). */
export function HistoryPreview(): JSX.Element {
  return (
    <ClipsSourceProvider source={PREVIEW_CLIPS_SOURCE}>
      <LongToShortsView openRun={null} autoTour={false} startTab="history" published={PREVIEW_PUBLISHED} />
    </ClipsSourceProvider>
  );
}

/** Insights: the fixture's last thirty days as a chart, and where its clips went (ADR-148). */
export function InsightsPreview(): JSX.Element {
  return (
    <ClipsSourceProvider source={PREVIEW_CLIPS_SOURCE}>
      <LongToShortsView openRun={null} autoTour={false} startTab="insights" published={PREVIEW_PUBLISHED} />
    </ClipsSourceProvider>
  );
}
