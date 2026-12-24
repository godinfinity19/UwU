'use client';

import { createContext, useContext, type ReactNode } from 'react';

import type { ActionResult } from '@/lib/action-result';
import type { ClipsAutomationView, StoryAutomationView } from '@/lib/automation/automations';
import type { ChannelAsk, ChannelPage } from '@/lib/automation/channel-page';
import type { GoogleView } from '@/lib/google-way/view';
import type { MentionSuggestion } from '@/lib/publishing/mention-handles';
import type { PublishRequest } from '@/lib/publishing/options/types';
import type { Publication } from '@/lib/publishing/publications';
import type { StartVideo, VideoChoices, WalkAnswer, WalkCursor } from '@/lib/templates/content-repost/find';

import type { PublishingPlatform } from '@/types/db';

import { checkClipsReady, startFromChannel, startFromVideo } from './clips-actions';
import { clipFiles, readinessOf, videoPicture, type ClipFiles, type ClipsAnswer } from './clips-model';
import { readRunOverHttp } from './clips-read';
import {
  paintCover,
  pickCoverMoment,
  readEditor,
  writeHook,
  writeWords,
  type CoverMomentView,
  type CoverView,
  type EditorView,
  type HookView,
  type WordsView,
} from './editor-actions';
import { findOwnVideo } from './find-actions';
import { agreeWithGoogle, stopGoogle } from './google-actions';
import { readGoogleWayOverHttp } from './google-read';
import { burnHooks } from './hooks-actions';
import type { HookLine } from './hooks-model';
import type { FactsReader } from './publish/account-reads';
import { readChannelVideos, readFullClips, readFullStoryX, saveFullClips, saveFullStoryX } from './long-to-shorts/automation-actions';
import type { Find } from './long-to-shorts/source-field-model';
import { readSample, type SampleView } from './sample-actions';
import { startFromArchive, walkChannels } from './takeout-actions';
import { neededFrom } from './upload/upload-model';
import { wayTo } from './upload/way';
import {
  advancePublications,
  cancelPublication,
  publishClip,
  readDestinations,
  readMentions,
  readPublishing,
  readWindowFacts,
  setAsideDraft,
  type PublishOutcome,
  type RunPublishing,
} from './publish-actions';

/**
 * Where a run's publishing is read, a clip is published with each platform's own fields (its covers as image files
 * beside it), what a platform holds is moved on, a publication waiting for its time is called off, and what a window
 * reads of its accounts as it opens is asked for in one request (ADR-108, ADR-117, ADR-155).
 */
export type PublishingSource = {
  readonly read: (runId: string) => Promise<ActionResult<RunPublishing>>;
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
  /** the clip's words for the platforms named, in the speaker's language or in the language asked (a YouTube video's words in another) */
  readonly write: (runId: string, clip: number, platforms: readonly PublishingPlatform[], language?: string) => Promise<ActionResult<WordsView>>;
  /** the moment the clip's cover is painted from: where the speaker smiles */
  readonly pick: (runId: string, clip: number) => Promise<ActionResult<CoverMomentView>>;
  /** the cinematic cover painted from the frame the page drew at that moment (`run`, `frame`) */
  readonly paint: (form: FormData) => Promise<ActionResult<CoverView>>;
};

/**
 * Where the clips panel learns which connections can make clips, reads an open
 * run, and finds its files. The page uses the real ones: `checkClipsReady`
 * asks each engine, the run's route asks the run's server (`readClips`, read
 * over HTTP and never as an action, ADR-169), the clips route serves the files.
 * The design preview hands in its own, so the card can be shown in every state
 * with no session, no database and no server
 * (`design-preview/[page]/clips-preview.tsx`).
 */
export type ClipsSource = {
  /** whether clips can be made on a connection: a yes, a no, or null when it could not be asked. It never fails */
  readonly ready: (connectionId: string) => Promise<boolean | null>;
  /** one read of a run; it throws when no answer came back, and gives up when its signal is aborted */
  readonly read: (runId: string, signal: AbortSignal) => Promise<ClipsAnswer>;
  /** a clip's files; `version` names the burn of hook lines whose stories are shown (ADR-141 #3) */
  readonly files: (runId: string, n: number, version?: string | null) => ClipFiles;
  readonly publishing: PublishingSource;
  /** starts a run through an install on the video a file was found to be, or on the sample (`startFromVideo`) */
  readonly start: (installId: string, video: StartVideo, choices: VideoChoices) => Promise<ActionResult<{ runId: string }>>;
  /** which video of a connected channel a file is, a request at a time (`findOwnVideo`) */
  readonly find: Find;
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
 * its file, and a start for a video of the archive (`startFromArchive`).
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
 * Where the channel's videos tab reads a page of a channel's list (`readChannelVideos`) and finds a video's picture:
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
  readonly write: (runId: string, story: number) => Promise<ActionResult<HookView>>;
  readonly burn: (runId: string, lines: readonly HookLine[]) => Promise<ActionResult<{ hooksRunId: string }>>;
};

/** What an engine says of a connection, as the card takes it: its yes or its no, and null for what could not be asked. */
async function askReady(connectionId: string): Promise<boolean | null> {
  try {
    return readinessOf(await checkClipsReady(connectionId));
  } catch {
    // the request never got an answer (the network, a deploy in between): nothing was said either way
    return null;
  }
}

const LIVE: ClipsSource = {
  ready: askReady,
  read: (runId, signal) => readRunOverHttp(fetch, runId, signal),
  files: clipFiles,
  publishing: {
    read: readPublishing,
    publish: publishClip,
    setAside: setAsideDraft,
    advance: advancePublications,
    cancel: cancelPublication,
    facts: readWindowFacts,
    mentions: readMentions,
  },
  start: startFromVideo,
  find: findOwnVideo,
  takeout: {
    walk: walkChannels,
    needs: (runId) => wayTo(runId).ask().then(neededFrom, () => 'unreachable' as const),
    start: startFromArchive,
  },
  sample: readSample,
  destinations: readDestinations,
  picture: videoPicture,
  editor: {
    read: readEditor,
    write: (runId, clip, platforms, language) => writeWords(runId, clip, platforms, language),
    pick: (runId, clip) => pickCoverMoment(runId, clip),
    paint: (form) => paintCover(form),
  },
  hooks: { write: (runId, story) => writeHook(runId, story), burn: (runId, lines) => burnHooks(runId, lines) },
  automation: { read: readFullStoryX, save: saveFullStoryX },
  clipsAutomation: { read: readFullClips, save: saveFullClips },
  google: { read: (signal) => readGoogleWayOverHttp(fetch, signal), start: startFromChannel, agree: agreeWithGoogle, stop: stopGoogle },
  channel: { read: readChannelVideos, picture: (videoRowId) => `/api/channel-videos/${encodeURIComponent(videoRowId)}/picture` },
};

const SourceCtx = createContext<ClipsSource>(LIVE);

export function ClipsSourceProvider({ source, children }: { source: ClipsSource; children: ReactNode }) {
  return <SourceCtx.Provider value={source}>{children}</SourceCtx.Provider>;
}

export function useClipsSource(): ClipsSource {
  return useContext(SourceCtx);
}
