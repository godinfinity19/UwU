/**
 * ── Where Tab stops in a dialog, and where it turns round (ADR-122) ──────────
 *
 * A dialog holds the keyboard: Tab past its last stop goes to its first, and back. That only works when "last" means
 * the last control Tab really stops on. A list of everything that looks focusable is not that: a row of tabs keeps
 * one stop and takes the others out of the order, a group of radios is one stop, and a part lying under a state
 * that covers the window is inert. Asking "is focus on the last of the list?" then never says yes, and Tab walks
 * out to the page behind. So the trap asks the other way round: does any stop stand after where focus is? If none
 * does, it turns round. Framework-free and DOM-free: `lib/useDialog.ts` reads the page and asks here.
 */

/** A control as the trap sees it: a radio says which group it is in and whether it is the one chosen. */
export type Candidate = { readonly radio: { readonly name: string; readonly checked: boolean } | null };

/**
 * Of the controls in document order, the ones Tab stops on. A group of radios is one stop: the radio that is
 * checked, or the group's first while none is. A radio without a name is in no group.
 */
export function tabStops<C extends Candidate>(candidates: readonly C[]): C[] {
  const checked = new Set(candidates.flatMap((candidate) => (candidate.radio?.checked && candidate.radio.name ? [candidate.radio.name] : [])));
  const opened = new Set<string>();
  return candidates.filter((candidate) => {
    const group = candidate.radio?.name;
    if (!candidate.radio || !group) return true;
    if (checked.has(group)) return candidate.radio.checked;
    if (opened.has(group)) return false;
    opened.add(group);
    return true;
  });
}

/**
 * Where focus goes on Tab, given how many stops stand before and after where it is now: the dialog's first stop when
 * none stands after, its last when none stands before going backwards, and null while the browser's own move stays
 * inside.
 */
export function wrapTo(around: { readonly before: number; readonly after: number }, backwards: boolean): 'first' | 'last' | null {
  if (backwards) return around.before === 0 ? 'last' : null;
  return around.after === 0 ? 'first' : null;
}
