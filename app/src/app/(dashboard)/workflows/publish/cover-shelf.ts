import { useCallback, useSyncExternalStore } from 'react';

import { NO_COVERS, type Covers } from './cover-model';

/**
 * ── A clip's cover stays with the clip (the owner's word of 2026-11-18, ADR-122) ──
 *
 * A cover is chosen for a clip, never for one opening of a window: it shows on the clip's card, and the publish
 * window finds it again however often it, or the video's details around it, are closed and opened. It is kept in
 * the page's memory by the run and the clip's number, until the page is left; keeping it longer needs a place of its
 * own on the customer's server, which is not built. Bounded: a long sitting over many clips drops the cover of the
 * clip touched longest ago, and that clip goes back to each platform choosing its own.
 */

/** How many clips' covers are kept: each may hold a picture of up to 390 KB. */
export const SHELF_CLIPS = 60;

export type CoverShelf = {
  /** a clip's covers; `NO_COVERS` itself for a clip that has none, so two reads are the same answer */
  readonly get: (runId: string, clip: number) => Covers;
  readonly set: (runId: string, clip: number, covers: Covers) => void;
  /** hears of every change; returns the way to stop hearing */
  readonly subscribe: (listener: () => void) => () => void;
};

export function coverShelf(limit: number = SHELF_CLIPS): CoverShelf {
  const kept = new Map<string, Covers>();
  const listeners = new Set<() => void>();
  const keyOf = (runId: string, clip: number): string => `${runId}#${clip}`;
  return {
    get: (runId, clip) => kept.get(keyOf(runId, clip)) ?? NO_COVERS,
    set: (runId, clip, covers) => {
      const key = keyOf(runId, clip);
      // set again, a clip goes to the end: a Map keeps the order its keys were set in, so the first is the oldest
      kept.delete(key);
      kept.set(key, covers);
      const oldest = kept.size > limit ? kept.keys().next().value : undefined;
      if (oldest !== undefined) kept.delete(oldest);
      for (const listener of listeners) listener();
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

/** The page's one shelf. */
const SHELF = coverShelf();

/** A clip's covers and the way to change them, for the clip's card and its publish window alike. */
export function useClipCovers(runId: string, clip: number): readonly [Covers, (next: Covers) => void] {
  const covers = useSyncExternalStore(
    SHELF.subscribe,
    () => SHELF.get(runId, clip),
    () => NO_COVERS,
  );
  const set = useCallback((next: Covers) => SHELF.set(runId, clip, next), [runId, clip]);
  return [covers, set];
}
