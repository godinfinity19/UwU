import { useEffect, useState } from 'react';

import type { VideoChoices } from '@/lib/templates/content-repost/find';
import { secondsToAsk } from '@/lib/templates/content-repost/options';
import type { RunFormat } from '@/lib/templates/content-repost/stories';

import { EMPTY_DRAFT, openedAs, readDraft, takesFormat, type SetupDraft } from './setup-model';
import type { AccountsState, Change } from './setup-parts';

/**
 * ── The Customise window's choices, as a model ──────────────────────────────
 *
 * How clips, or stories, are made and where they are meant to go, remembered in
 * this browser for each install and format. What is kept is the stored text; the
 * draft a page shows is read from it each time, so a choice the page cannot show
 * today (the accounts were not read, an account needs a new sign-in) stays kept.
 * The text changes only where the person changed something.
 */

/** The choices kept as the person makes them; the destinations are merged, and `format` is always written. */
const KEPT = ['style', 'quality', 'count', 'seconds'] as const;

export function storageKey(installId: string, format: RunFormat): string {
  return `uwu.long-to-shorts.customise.v1.${installId}.${format}`;
}

function storedObject(stored: string | null): object | null {
  if (!stored) return null;
  try {
    const value: unknown = JSON.parse(stored);
    return typeof value === 'object' && value !== null && !Array.isArray(value) ? value : null;
  } catch {
    return null;
  }
}

/** The destinations exactly as they were saved, or null when nothing about them was. */
export function savedDestinations(stored: string | null): string[] | null {
  const value = storedObject(stored);
  const destinations: unknown = value ? Reflect.get(value, 'destinations') : null;
  return Array.isArray(destinations) ? destinations.filter((id): id is string => typeof id === 'string') : null;
}

/** The accounts that can be ticked today: connected, and taking this format. None while the accounts are not read. */
function knownAccounts(format: RunFormat, accounts: AccountsState): ReadonlySet<string> {
  if (accounts.state !== 'read') return new Set();
  return new Set(accounts.accounts.filter((account) => account.status === 'connected' && takesFormat(format, account.platform)).map((account) => account.id));
}

/**
 * The destinations to show and to start with. Once the accounts are read: the saved ones that can be ticked, or
 * every one of those for a person who has not chosen yet. Until then the saved ones as they are: the server drops
 * an id that is not the organization's.
 */
function shownDestinations(saved: string[] | null, format: RunFormat, accounts: AccountsState): string[] {
  if (accounts.state !== 'read') return saved ?? [];
  const known = knownAccounts(format, accounts);
  return saved === null ? [...known] : saved.filter((id) => known.has(id));
}

export function choicesFrom(stored: string | null, format: RunFormat, accounts: AccountsState): SetupDraft {
  const saved = savedDestinations(stored);
  // the saved ids are handed over as known, so that reading the other members drops none of them
  const base = readDraft(stored, new Set(saved ?? [])) ?? EMPTY_DRAFT;
  return openedAs(format, { ...base, destinations: shownDestinations(saved, format, accounts) });
}

/**
 * The text to keep after a change: what was kept, with the changed members over it. A change of destinations is
 * a change among the accounts that can be ticked, so a saved account outside those keeps its pick.
 */
export function mergeChoices(stored: string | null, patch: Partial<SetupDraft>, format: RunFormat, accounts: AccountsState): string {
  const next: Record<string, unknown> = { ...storedObject(stored), format };
  for (const member of KEPT) {
    if (patch[member] !== undefined) next[member] = patch[member];
  }
  if (patch.destinations !== undefined) {
    const known = knownAccounts(format, accounts);
    const hidden = (savedDestinations(stored) ?? []).filter((id) => !known.has(id));
    next.destinations = [...new Set([...patch.destinations, ...hidden])];
  }
  return JSON.stringify(next);
}

/** What a start is told of these choices: a stories run its format and style, a clips run its own length if it has one. */
export function videoChoices(draft: SetupDraft): VideoChoices {
  const chosen = { quality: draft.quality, count: draft.count, destinations: [...new Set(draft.destinations)] };
  if (draft.format === 'stories') return { ...chosen, format: 'stories', style: draft.style };
  const seconds = secondsToAsk(draft.seconds);
  return seconds === undefined ? chosen : { ...chosen, seconds };
}

function readKept(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function keep(key: string, text: string): void {
  try {
    window.localStorage.setItem(key, text);
  } catch {
    // a browser that keeps nothing: the choices live as long as the page does
  }
}

/**
 * The choices of one install and format, and how to change them. With no install nothing is read or written and a
 * change lives in memory. The browser's storage is read after the first painting, never while rendering.
 */
export function useChoices(installId: string | null, format: RunFormat, accounts: AccountsState): readonly [SetupDraft, Change] {
  const [text, setText] = useState<string | null>(null);
  const key = installId === null ? null : storageKey(installId, format);

  // `format` is listed beside the key: with no install the key stays null, and one format's choices are not the other's
  useEffect(() => {
    setText(key === null ? null : readKept(key));
  }, [key, format]);

  const change: Change = (patch) => {
    const next = mergeChoices(text, patch, format, accounts);
    setText(next);
    if (key !== null) keep(key, next);
  };

  return [choicesFrom(text, format, accounts), change];
}
