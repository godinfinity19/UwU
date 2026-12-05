/**
 * ── One window at a time (ADR-149) ───────────────────────────────────────────
 *
 * The owner's word of 2026-12-04: a window opened from another never stands over it. It takes the first one's place
 * with a way back: Escape and Back return one window, and a click outside them closes them all. Every open `Modal`
 * is kept here in the order it opened; the one on top is shown, the ones under it wait hidden, kept as they were, so
 * going back finds a window exactly as it was left. Pure: the page holds one stack, `Modal` reads it.
 */

export type WindowEntry = {
  /** the window's own identity, kept for as long as it is mounted */
  readonly key: object;
  /** its title as it reads now: the next window's way back says where it leads */
  readonly title: () => string;
  /** closes this window alone */
  readonly close: () => void;
};

export type WindowStack = {
  push(entry: WindowEntry): void;
  remove(key: object): void;
  /** the open windows, the first opened first; the same array until one opens or closes */
  entries(): readonly WindowEntry[];
  subscribe(listener: () => void): () => void;
  /** closes every open window, the top one first */
  closeAll(): void;
};

export function createWindowStack(): WindowStack {
  let open: readonly WindowEntry[] = [];
  const listeners = new Set<() => void>();
  const tell = (): void => {
    for (const listener of listeners) listener();
  };
  return {
    push(entry) {
      open = [...open.filter((shown) => shown.key !== entry.key), entry];
      tell();
    },
    remove(key) {
      const next = open.filter((shown) => shown.key !== key);
      if (next.length === open.length) return;
      open = next;
      tell();
    },
    entries: () => open,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    closeAll() {
      for (const entry of [...open].reverse()) entry.close();
    },
  };
}

export type WindowPlace = {
  /** the window this one returns to; null for the first window */
  readonly below: WindowEntry | null;
  /** a window stands on this one: it waits hidden until that one goes */
  readonly covered: boolean;
};

/**
 * Where a window stands among the open ones. A window about to open is not in the stack yet: it opens over the one
 * on top, which is how its first render already knows it has a way back.
 */
export function placeOf(entries: readonly WindowEntry[], key: object): WindowPlace {
  const at = entries.findIndex((entry) => entry.key === key);
  if (at < 0) return { below: entries[entries.length - 1] ?? null, covered: false };
  return { below: entries[at - 1] ?? null, covered: at < entries.length - 1 };
}
