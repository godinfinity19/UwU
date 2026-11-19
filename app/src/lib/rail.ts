'use client';

import { useSyncExternalStore } from 'react';

/**
 * ── Whether the dashboard's rail is folded (the owner's word of 2026-11-18, ADR-124) ──
 *
 * The state is an attribute on `<html>` (`data-rail="folded"`), so the stylesheet folds the rail before the first
 * paint: the root layout's first script copies it there from this browser's storage, and nothing has to unfold and
 * fold again once React arrives. It is one viewer's convenience, kept in this browser only, never a cookie and never
 * sent anywhere. React reads it for the toggle's state; the server renders the rail open, and the client takes the
 * stored answer right after hydrating, which `useSyncExternalStore` does without a mismatch.
 */

/** the key in this browser's storage, also read by the root layout's first script */
export const RAIL_KEY = 'uwu-rail';
const FOLDED = 'folded';

const listeners = new Set<() => void>();

function readFolded(): boolean {
  return document.documentElement.dataset.rail === FOLDED;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Folds or opens the rail, remembers it in this browser, and tells every reader. */
export function setRailFolded(folded: boolean): void {
  if (folded) document.documentElement.dataset.rail = FOLDED;
  else delete document.documentElement.dataset.rail;
  try {
    localStorage.setItem(RAIL_KEY, folded ? FOLDED : 'open');
  } catch {
    // storage refused (a private window): the rail still folds, for this visit
  }
  for (const listener of listeners) listener();
}

/** Whether the rail is folded; open on the server and while hydrating. */
export function useRailFolded(): boolean {
  return useSyncExternalStore(subscribe, readFolded, () => false);
}
