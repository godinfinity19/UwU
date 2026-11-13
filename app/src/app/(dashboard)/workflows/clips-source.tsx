'use client';

import { createContext, useContext, type ReactNode } from 'react';

import type { ActionResult } from '@/lib/action-result';
import type { Publication } from '@/lib/publishing/publications';

import { checkClipsReady, readClips } from './clips-actions';
import { clipFiles, readinessOf, type ClipFiles, type ClipsAnswer } from './clips-model';
import { advancePublications, publishClip, readPublishing, type PublishOutcome, type RunPublishing } from './publish-actions';

/** Where a run's publishing is read, a clip is published, and what Meta is processing is moved on (ADR-107). */
export type PublishingSource = {
  readonly read: (runId: string) => Promise<ActionResult<RunPublishing>>;
  readonly publish: (input: {
    runId: string;
    clip: number;
    accountIds: string[];
    caption: string;
  }) => Promise<ActionResult<{ outcomes: readonly PublishOutcome[] }>>;
  readonly advance: (runId: string) => Promise<ActionResult<{ publications: readonly Publication[] }>>;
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
  readonly files: (runId: string, n: number) => ClipFiles;
  readonly publishing: PublishingSource;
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
  publishing: { read: readPublishing, publish: publishClip, advance: advancePublications },
};

const SourceCtx = createContext<ClipsSource>(LIVE);

export function ClipsSourceProvider({ source, children }: { source: ClipsSource; children: ReactNode }) {
  return <SourceCtx.Provider value={source}>{children}</SourceCtx.Provider>;
}

export function useClipsSource(): ClipsSource {
  return useContext(SourceCtx);
}
