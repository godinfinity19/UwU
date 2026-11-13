'use client';

import { createContext, useContext, type ReactNode } from 'react';

import { readClips } from './clips-actions';
import { clipFiles, type ClipFiles, type ClipsAnswer } from './clips-model';

/**
 * Where the clips panel reads an open run and finds its files. The page uses
 * the real ones: `readClips` asks the run's server, the clips route serves the
 * files. The design preview hands in its own, so a run can be shown in every
 * state with no session, no database and no server (`design-preview/[page]/clips-preview.tsx`).
 */
export type ClipsSource = {
  readonly read: (runId: string) => Promise<ClipsAnswer>;
  readonly files: (runId: string, n: number) => ClipFiles;
};

const LIVE: ClipsSource = { read: readClips, files: clipFiles };

const SourceCtx = createContext<ClipsSource>(LIVE);

export function ClipsSourceProvider({ source, children }: { source: ClipsSource; children: ReactNode }) {
  return <SourceCtx.Provider value={source}>{children}</SourceCtx.Provider>;
}

export function useClipsSource(): ClipsSource {
  return useContext(SourceCtx);
}
