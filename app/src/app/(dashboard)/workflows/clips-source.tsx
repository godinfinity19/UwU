'use client';

import { createContext, useContext, type ReactNode } from 'react';

import type { ActionResult } from '@/lib/action-result';
import type { ClipsAutomationView, StoryAutomationView } from '@/lib/automation/automations';
import type { ChannelAsk, ChannelPage } from '@/lib/automation/channel-page';
import type { MentionSuggestion } from '@/lib/publishing/mention-handles';
import type { VimeoPrivacy } from '@/lib/publishing/options/limits';
import type { PinterestBoard, PublishRequest, TikTokCreator, YouTubeCategory } from '@/lib/publishing/options/types';
import type { Publication } from '@/lib/publishing/publications';

import type { PublishingPlatform } from '@/types/db';

import { checkClipsReady, readClips, startClips } from './clips-actions';
import { clipFiles, readinessOf, videoPicture, type ClipFiles, type ClipsAnswer, type StartRequest } from './clips-model';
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
import { burnHooks } from './hooks-actions';
import type { HookLine } from './hooks-model';
import { readChannelVideos, readFullClips, readFullStoryX, saveFullClips, saveFullStoryX } from './long-to-shorts/automation-actions';
import {
  advancePublications,
  cancelPublication,
  publishClip,
  readBoards,
  readCreator,
  readDestinations,
  readMentions,
  readPublishing,
  setAsideDraft,
  readVimeoViews,
  readYouTubeCategories,
  type PublishOutcome,
  type RunPublishing,
} from './publish-actions';

/**
 * Where a run's publishing is read, a clip is published with each platform's own fields (its covers as image files
 * beside it), what a platform holds is moved on, a publication waiting for its time is called off, and a TikTok
 * account's settings, a Pinterest account's boards and the privacy views a Vimeo account's plan allows are read as the
 * window opens (ADR-108, ADR-117, ADR-118, ADR-121, ADR-136).
 */
export type PublishingSource = {
  readonly read: (runId: string) => Promise<ActionResult<RunPublishing>>;
  /** a request the window opened from a clip's draft names it, and the draft is sent once an account takes the clip */
  readonly publish: (request: PublishRequest, covers?: FormData, draftId?: string) => Promise<ActionResult<{ outcomes: readonly PublishOutcome[] }>>;
  /** a clip's draft set aside, its words dropped with it (ADR-143) */
  readonly setAside: (draftId: string) => Promise<ActionResult<{ readonly setAside: boolean }>>;
  readonly advance: (runId: string) => Promise<ActionResult<{ publications: readonly Publication[] }>>;
  readonly cancel: (publicationId: string) => Promise<ActionResult<{ publications: readonly Publication[] }>>;
  readonly creator: (accountId: string) => Promise<ActionResult<TikTokCreator>>;
  readonly boards: (accountId: string) => Promise<ActionResult<readonly PinterestBoard[]>>;
  readonly vimeoViews: (accountId: string) => Promise<ActionResult<readonly VimeoPrivacy[]>>;
  /** the categories a YouTube account can give a video, as YouTube names them in the reader's language (ADR-153) */
  readonly youtubeCategories: (accountId: string) => Promise<ActionResult<readonly YouTubeCategory[]>>;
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
  readonly write: (runId: string, clip: number, platforms: readonly PublishingPlatform[]) => Promise<ActionResult<WordsView>>;
  /** the moment the clip's cover is painted from: where the speaker smiles */
  readonly pick: (runId: string, clip: number) => Promise<ActionResult<CoverMomentView>>;
  /** the cinematic cover painted from the frame the page drew at that moment (`run`, `frame`) */
  readonly paint: (form: FormData) => Promise<ActionResult<CoverView>>;
};

/**
 * Where the clips panel learns which connections can make clips, reads an open
 * run, and finds its files. The page uses the real ones: `checkClipsReady`
 * asks each engine, `readClips` asks the run's server, the clips route serves
 * the files. The design preview hands in its own, so the card can be shown in
 * every state with no session, no database and no server
 * (`design-preview/[page]/clips-preview.tsx`).
 */
export type ClipsSource = {
  /** whether clips can be made on a connection: a yes, a no, or null when it could not be asked. It never fails */
  readonly ready: (connectionId: string) => Promise<boolean | null>;
  readonly read: (runId: string) => Promise<ClipsAnswer>;
  /** a clip's files; `version` names the burn of hook lines whose stories are shown (ADR-141 #3) */
  readonly files: (runId: string, n: number, version?: string | null) => ClipFiles;
  readonly publishing: PublishingSource;
  /** starts a run for one video through an install, with what the setup window chose (`startClips`) */
  readonly start: (installId: string, request: StartRequest) => Promise<ActionResult<{ runId: string }>>;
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
  read: readClips,
  files: clipFiles,
  publishing: {
    read: readPublishing,
    publish: publishClip,
    setAside: setAsideDraft,
    advance: advancePublications,
    cancel: cancelPublication,
    creator: readCreator,
    boards: readBoards,
    vimeoViews: readVimeoViews,
    youtubeCategories: readYouTubeCategories,
    mentions: readMentions,
  },
  start: (installId, request) => startClips(installId, request.link, request),
  destinations: readDestinations,
  picture: videoPicture,
  editor: {
    read: readEditor,
    write: (runId, clip, platforms) => writeWords(runId, clip, platforms),
    pick: (runId, clip) => pickCoverMoment(runId, clip),
    paint: (form) => paintCover(form),
  },
  hooks: { write: (runId, story) => writeHook(runId, story), burn: (runId, lines) => burnHooks(runId, lines) },
  automation: { read: readFullStoryX, save: saveFullStoryX },
  clipsAutomation: { read: readFullClips, save: saveFullClips },
  channel: { read: readChannelVideos, picture: (videoRowId) => `/api/channel-videos/${encodeURIComponent(videoRowId)}/picture` },
};

const SourceCtx = createContext<ClipsSource>(LIVE);

export function ClipsSourceProvider({ source, children }: { source: ClipsSource; children: ReactNode }) {
  return <SourceCtx.Provider value={source}>{children}</SourceCtx.Provider>;
}

export function useClipsSource(): ClipsSource {
  return useContext(SourceCtx);
}
