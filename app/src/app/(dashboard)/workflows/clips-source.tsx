'use client';

import { createContext, useContext, type ReactNode } from 'react';

import type { ActionResult } from '@/lib/action-result';
import { answered, answeredRead } from '@/lib/answered';
import type { ClipsAutomationView, StoryAutomationView } from '@/lib/automation/automations';
import type { ChannelAsk, ChannelPage } from '@/lib/automation/channel-page';
import type { GoogleView } from '@/lib/google-way/view';
import { within } from '@/lib/net/within';
import { reportTrouble } from '@/lib/observability/client';
import type { AccountFactsById } from '@/lib/publishing/account-facts';
import type { MentionSuggestion } from '@/lib/publishing/mention-handles';
import type { PublishRequest } from '@/lib/publishing/options/types';
import type { Publication } from '@/lib/publishing/publications';
import type { StartVideo, VideoChoices, WalkAnswer, WalkCursor } from '@/lib/templates/content-repost/find';

import { readChannelOverHttp } from './channel-read';
import { startFromChannel, startFromVideo } from './clips-actions';
import { cancelRun, type CancelAnswer } from './clips-cancel-actions';
import { clipFiles, readinessOf, videoPicture, type ClipFiles, type ClipsAnswer } from './clips-model';
import { readRunOverHttp } from './clips-read';
import { readEditor, type EditorView } from './editor-actions';
import { editorOverHttp, type EditorOverHttp } from './editor-over-http';
import { READ_LIMIT_MS } from './follow-reads';
import { agreeWithGoogle, stopGoogle } from './google-actions';
import { readGoogleWayOverHttp } from './google-read';
import { burnHooks } from './hooks-actions';
import type { HookLine } from './hooks-model';
import type { FactsReader } from './publish/account-reads';
import { readFullClips, readFullStoryX, saveFullClips, saveFullStoryX } from './long-to-shorts/automation-actions';
import type { CheckFile, ReadLink } from './long-to-shorts/named-video';
import type { Find } from './long-to-shorts/source-field-model';
import { checkOverHttp, findOverHttp, linkOverHttp, walkOverHttp } from './own-videos-read';
import { cancelPublication, publishClip, readDestinations, readMentions, setAsideDraft, type PublishOutcome, type RunPublishing } from './publish-actions';
import { advanceOverHttp, askReadyOverHttp, readFactsOverHttp, readPublishingOverHttp } from './publishing-read';
import { readSample, type SampleView } from './sample-actions';
import { startFromArchive } from './takeout-actions';
import { neededFrom } from '@/lib/uploads/upload-model';
import { wayTo } from '@/lib/uploads/way';

/**
 * Where a run's publishing is read, a clip is published with each platform's own fields (its covers as image files
 * beside it), what a platform holds is moved on, a publication waiting for its time is called off, and what a window
 * reads of its accounts as it opens is asked for in one request (ADR-108, ADR-117, ADR-155). The page's writes are
 * server actions, which go one at a time; what it reads or asks again goes over HTTP beside them (ADR-169).
 */
export type PublishingSource = {
  /** one read; it throws when no answer came back, and gives up when its signal is aborted */
  readonly read: (runId: string, signal: AbortSignal) => Promise<ActionResult<RunPublishing>>;
  /** a request the window opened from a clip's draft names it, and the draft is sent once an account takes the clip */
  readonly publish: (request: PublishRequest, covers?: FormData, draftId?: string) => Promise<ActionResult<{ outcomes: readonly PublishOutcome[] }>>;
  /** a clip's draft set aside, its words dropped with it (ADR-143) */
  readonly setAside: (draftId: string) => Promise<ActionResult<{ readonly setAside: boolean }>>;
  readonly advance: (runId: string) => Promise<ActionResult<{ publications: readonly Publication[] }>>;
  readonly cancel: (publicationId: string) => Promise<ActionResult<{ publications: readonly Publication[] }>>;
  /**
   * what a window reads of its accounts as it opens, all of them in one request: a TikTok account's settings, a
   * Pinterest account's boards, the views a Vimeo account's plan allows, and what YouTube offers a channel (ADR-155)
   */
  readonly facts: FactsReader;
  /** the accounts a caption may mention, read as the window opens (`readMentions`, ADR-124); none where it is left out */
  readonly mentions?: () => Promise<ActionResult<{ suggestions: readonly MentionSuggestion[] }>>;
};

/**
 * Where a page learns whether the writer is there today and asks it for one clip's words and its cinematic cover
 * (ADR-137, ADR-150, ADR-151). The writer is the platform's: nothing here keeps a key. The words and the cover come
 * back to the page; nothing is published by asking.
 */
export type EditorSource = {
  readonly read: () => Promise<ActionResult<EditorView>>;
} & Pick<EditorOverHttp, 'write' | 'pick' | 'paint'>;

/**
 * Where the clips panel learns which connections can make clips, reads an open
 * run, and finds its files. The page uses the real ones: a connection's route
 * asks its engine (`checkClipsReady`), the run's asks the run's server
 * (`readClips`), both over HTTP and never as an action (ADR-169), and the clips
 * route serves the files.
 * The design preview hands in its own, so the card can be shown in every state
 * with no session, no database and no server
 * (`design-preview/[page]/clips-preview.tsx`).
 */
export type ClipsSource = {
  /** whether clips can be made on a connection: a yes, a no, or null when it could not be asked. It never fails */
  readonly ready: (connectionId: string) => Promise<boolean | null>;
  /** one read of a run; it throws when no answer came back, and gives up when its signal is aborted */
  readonly read: (runId: string, signal: AbortSignal) => Promise<ClipsAnswer>;
  /** asks the run's server to stop it (PRD-71) */
  readonly cancel: (runId: string) => Promise<ActionResult<CancelAnswer>>;
  /** a clip's files; `version` names the burn of hook lines whose stories are shown (ADR-141 #3) */
  readonly files: (runId: string, n: number, version?: string | null) => ClipFiles;
  readonly publishing: PublishingSource;
  /** starts a run through an install on the video a file was found to be, or on the sample (`startFromVideo`) */
  readonly start: (installId: string, video: StartVideo, choices: VideoChoices) => Promise<ActionResult<{ runId: string }>>;
  /** which video of a connected channel a file is, a request at a time (`findOverHttp`) */
  readonly find: Find;
  /** whose video a pasted link names, and whether Google may hand its file over (`linkOverHttp`); nothing is read from the link itself */
  readonly readLink: (link: string, fromGoogle: boolean) => ReturnType<ReadLink>;
  /** whether a file is the one video already chosen (`checkOverHttp`) */
  readonly checkFile: CheckFile;
  /** what the Google Takeout way asks of the server */
  readonly takeout: TakeoutSource;
  /** the video a first run of an install can start on with no file; null where it keeps none (`readSample`) */
  readonly sample: (installId: string) => Promise<ActionResult<SampleView | null>>;
  /** the accounts a run's clips can be meant for, read before the run exists (`readDestinations`) */
  readonly destinations: () => Promise<ActionResult<{ accounts: RunPublishing['accounts'] }>>;
  /** where a run's video picture is read: the run's own video, through the control plane */
  readonly picture: (runId: string) => string;
  /** the writer of a clip's words; a page shows nothing of it where this is left out */
  readonly editor?: EditorSource;
  /** a stories run's hook lines, written and burned (ADR-141 #3); a page shows nothing of them where this is left out */
  readonly hooks?: HooksSource;
  /** Full StoryX's automation, read and saved (ADR-139, ADR-141) */
  readonly automation: AutomationSource;
  /** a channel's videos for their tab, and where each one's picture is read */
  readonly channel: ChannelSource;
  /** full automation of clips, read and saved (ADR-143) */
  readonly clipsAutomation: ClipsAutomationSource;
  /** the automatic way: a picked video's file handed over by Google (ADR-215) */
  readonly google: GoogleSource;
};

/** Where the automatic way is read, started, agreed to and ended (`startFromChannel`, `google-actions.ts`). */
export type GoogleSource = {
  /** read over its own route, never a server action (ADR-169): a read given up through its signal holds nothing */
  readonly read: (signal?: AbortSignal) => Promise<ActionResult<GoogleView>>;
  readonly start: (installId: string, videoRowId: string, choices: VideoChoices) => Promise<ActionResult<{ jobId: string }>>;
  readonly agree: (videoRowId: string) => Promise<ActionResult<{ url: string }>>;
  readonly stop: (channelId: string) => Promise<ActionResult<GoogleView>>;
};

/**
 * The Google Takeout way (`takeout/`): the connected channels' videos a page at a time, whether a run still waits for
 * its file, and a start for a video of the archive (`startFromArchive`). The walk goes over its own route (ADR-169).
 */
export type TakeoutSource = {
  readonly walk: (cursor: WalkCursor | null) => Promise<ActionResult<WalkAnswer>>;
  readonly needs: (runId: string) => Promise<'yes' | 'no' | 'unreachable'>;
  readonly start: (installId: string, video: StartVideo, choices: VideoChoices, again: boolean) => Promise<ActionResult<{ runId: string }>>;
};

/** Where full automation of clips is read and saved for an install (`readFullClips`, `saveFullClips`). */
export type ClipsAutomationSource = {
  readonly read: (installId: string) => Promise<ActionResult<ClipsAutomationView>>;
  readonly save: (input: unknown) => Promise<ActionResult<ClipsAutomationView>>;
};

/**
 * Where the channel's videos tab reads a page of a channel's list (`readChannelOverHttp`) and finds a video's picture:
 * through the control plane by the video's row, so the browser never talks to the video's platform.
 */
export type ChannelSource = {
  readonly read: (ask: ChannelAsk) => Promise<ActionResult<ChannelPage>>;
  readonly picture: (videoRowId: string) => string;
};

/** Where Full StoryX's controls read the automation of an install and save it (`automation-actions.ts`). */
export type AutomationSource = {
  readonly read: (installId: string) => Promise<ActionResult<StoryAutomationView>>;
  readonly save: (input: unknown) => Promise<ActionResult<StoryAutomationView>>;
};

/** Where a page asks the writer for a story's hook line (`writeHook`) and asks the server to burn the lines (`burnHooks`). */
export type HooksSource = {
  readonly write: EditorOverHttp['hook'];
  readonly burn: (runId: string, lines: readonly HookLine[]) => Promise<ActionResult<{ hooksRunId: string }>>;
};

/** What an engine says of a connection, as the card takes it: its yes or its no, and null for what could not be asked. */
async function askReady(connectionId: string): Promise<boolean | null> {
  try {
    return readinessOf(await within(READ_LIMIT_MS, (signal) => askReadyOverHttp(fetch, connectionId, signal)));
  } catch {
    // the request never got an answer (the network, a deploy in between): nothing was said either way
    return null;
  }
}

/**
 * How long a publish window waits for what it reads of its accounts: the server asks three at a time (`LANE_WIDTH`),
 * and one whose platform does not answer takes fifteen seconds of it.
 */
const FACTS_LIMIT_MS = 60_000;

/** A window's accounts, read over HTTP. One that got no answer is told: the window can offer none of those accounts' own settings. */
async function readFacts(accountIds: readonly string[]): Promise<ActionResult<AccountFactsById>> {
  try {
    return await within(FACTS_LIMIT_MS, () => readFactsOverHttp(fetch, accountIds));
  } catch (error) {
    reportTrouble('publish.facts', error, { accounts: accountIds.length, online: navigator.onLine });
    throw error;
  }
}

/** The browser's `fetch`, looked up when an ask is made. */
const pageFetch: typeof fetch = (address, init) => fetch(address, init);

/** A page of a channel's videos. One that got no answer is told: the person reads that it went wrong, and may ask again. */
const readChannel = (ask: ChannelAsk): Promise<ActionResult<ChannelPage>> =>
  readChannelOverHttp(pageFetch, ask, (error) => reportTrouble('channel.videos', error, { more: ask.after !== null, online: navigator.onLine }));

/** The page's asks of the editor. One that got no answer is told: a model may have worked for it, and its work was lost. */
const EDITOR = editorOverHttp(pageFetch, (ask, error) => reportTrouble('editor.ask', error, { ask, online: navigator.onLine }));

const LIVE: ClipsSource = {
  ready: askReady,
  read: (runId, signal) => readRunOverHttp(fetch, runId, signal),
  cancel: answered('runs.cancel', cancelRun),
  files: clipFiles,
  publishing: {
    read: (runId, signal) => readPublishingOverHttp(fetch, runId, signal),
    publish: publishClip,
    setAside: answered('publishing.setAside', setAsideDraft),
    advance: (runId) => advanceOverHttp(fetch, runId),
    cancel: answered('publishing.cancel', cancelPublication),
    facts: readFacts,
    mentions: readMentions,
  },
  start: startFromVideo,
  find: findOverHttp(pageFetch),
  readLink: linkOverHttp(pageFetch),
  checkFile: checkOverHttp(pageFetch),
  takeout: {
    walk: walkOverHttp(pageFetch),
    needs: (runId) => wayTo(runId).ask().then(neededFrom, () => 'unreachable' as const),
    start: startFromArchive,
  },
  sample: readSample,
  destinations: readDestinations,
  picture: videoPicture,
  editor: { read: answeredRead('editor.read', readEditor), write: EDITOR.write, pick: EDITOR.pick, paint: EDITOR.paint },
  hooks: { write: EDITOR.hook, burn: answered('hooks.burn', burnHooks) },
  automation: { read: answeredRead('storyx.read', readFullStoryX), save: answered('storyx.save', saveFullStoryX) },
  clipsAutomation: { read: answeredRead('clips-automation.read', readFullClips), save: answered('clips-automation.save', saveFullClips) },
  google: { read: (signal) => readGoogleWayOverHttp(fetch, signal), start: startFromChannel, agree: agreeWithGoogle, stop: stopGoogle },
  channel: { read: readChannel, picture: (videoRowId) => `/api/channel-videos/${encodeURIComponent(videoRowId)}/picture` },
};

const SourceCtx = createContext<ClipsSource>(LIVE);

export function ClipsSourceProvider({ source, children }: { source: ClipsSource; children: ReactNode }) {
  return <SourceCtx.Provider value={source}>{children}</SourceCtx.Provider>;
}

export function useClipsSource(): ClipsSource {
  return useContext(SourceCtx);
}
