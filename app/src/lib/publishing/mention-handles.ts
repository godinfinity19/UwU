/**
 * ── The accounts a caption may mention (the owner's word of 2026-11-18, ADR-124) ──
 *
 * Typing "@" in a caption suggests the accounts this workspace mentioned before and its own connected accounts. This
 * is the part that reads handles out of text and ranks them; it is pure and client-safe. A handle is what Instagram,
 * TikTok and X accept: letters, digits, underscores and inner dots, up to thirty, never part of an email address.
 * What is inserted is text: each platform turns "@name" into a mention where its own API does.
 */

/** The longest handle the three platforms accept. */
export const HANDLE_MAX = 30;

/** A handle where it stands in text: after the start or a space or punctuation, never after a letter (an email). */
const HANDLE_IN_TEXT = /(?:^|[^\p{L}\p{N}_@.])@([A-Za-z0-9_](?:[A-Za-z0-9_.]{0,28}[A-Za-z0-9_])?)(?![A-Za-z0-9_@])/gu;

/** The handles written in a text, as written, in order, without the "@". */
export function handlesIn(text: string): string[] {
  return [...text.matchAll(HANDLE_IN_TEXT)].map((match) => match[1] ?? '').filter((handle) => handle.length > 0 && handle.length <= HANDLE_MAX);
}

export type MentionSuggestion = {
  readonly handle: string;
  /** how many of this workspace's publications mentioned it */
  readonly uses: number;
  /** one of the workspace's own connected accounts */
  readonly own: boolean;
};

/**
 * One list from the texts published before and the workspace's own accounts' handles: one row per handle (letters'
 * case aside, as the platforms treat them), the workspace's own accounts first, then the most used, then by name.
 */
export function rankHandles(texts: readonly string[], ownHandles: readonly string[], most = 20): MentionSuggestion[] {
  const rows = new Map<string, { handle: string; uses: number; own: boolean }>();
  for (const handle of ownHandles) {
    const clean = handle.replace(/^@/, '');
    if (!clean || clean.length > HANDLE_MAX) continue;
    rows.set(clean.toLowerCase(), { handle: clean, uses: 0, own: true });
  }
  for (const text of texts) {
    // a text that names a handle twice counts it once
    for (const handle of new Set(handlesIn(text).map((name) => name.toLowerCase()))) {
      const held = rows.get(handle);
      if (held) held.uses += 1;
      else rows.set(handle, { handle: handlesIn(text).find((name) => name.toLowerCase() === handle) ?? handle, uses: 1, own: false });
    }
  }
  return [...rows.values()]
    .sort((a, b) => Number(b.own) - Number(a.own) || b.uses - a.uses || a.handle.localeCompare(b.handle))
    .slice(0, most);
}

/** The "@" being typed where the caret is, and where it starts, or null when the caret is not in one. */
export function mentionAt(text: string, caret: number): { readonly query: string; readonly start: number } | null {
  const before = text.slice(0, caret);
  const match = /(?:^|[^\p{L}\p{N}_@.])@([A-Za-z0-9_.]{0,30})$/u.exec(before);
  if (!match) return null;
  const query = match[1] ?? '';
  return { query, start: caret - query.length - 1 };
}

/** The suggestions a query keeps: those whose handle starts with it, letters' case aside. */
export function matching(suggestions: readonly MentionSuggestion[], query: string): MentionSuggestion[] {
  const wanted = query.toLowerCase();
  return suggestions.filter((suggestion) => suggestion.handle.toLowerCase().startsWith(wanted));
}

/** The text with the "@query" at `start` replaced by the chosen handle and a space, and where the caret goes. */
export function insertMention(text: string, start: number, caret: number, handle: string): { readonly text: string; readonly caret: number } {
  const inserted = `@${handle} `;
  const after = text.slice(caret).replace(/^ /, '');
  return { text: `${text.slice(0, start)}${inserted}${after}`, caret: start + inserted.length };
}
