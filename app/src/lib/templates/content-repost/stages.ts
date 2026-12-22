/**
 * ── The stages of a clips run ───────────────────────────────────────────────
 *
 * The media service runs a clips run through these stages, in this order
 * (`addons/media/uwu_media/kinds/clips.py`, `STAGES`; `stages.test.ts` holds the
 * two lists together). The pages draw them before a run has said a word: the
 * module's "How it works", and the steps of a run that kept no report. A server
 * check goes through the same engine workflow but begins with another stage,
 * which is how a page tells the two apart.
 *
 * Client-safe: no zod, no server import.
 */

export const CLIPS_STAGES = ['fetch-info', 'pick', 'fetch', 'words', 'frame', 'render', 'inspect', 'store'] as const;
export type ClipsStageId = (typeof CLIPS_STAGES)[number];

/**
 * A run made from its owner's own file (ADR-173) reads no YouTube page: its file is received and matched, then heard,
 * and the rest is the same (`addons/media/uwu_media/kinds/owner_file.py`, `STAGES`).
 */
export const OWNER_FILE_STAGES = ['receive', 'hear', 'pick', 'fetch', 'words', 'frame', 'render', 'inspect', 'store'] as const;
const CLIPS_FIRST: readonly string[] = [CLIPS_STAGES[0], OWNER_FILE_STAGES[0]];

/**
 * Whether a run's progress is a clips run's: its first stage is one of the clips kind's lanes, or it has sent none yet. A
 * server check is linked to the same install; its stages tell it apart, and it is neither listed nor opened as
 * clips.
 */
export function isClipsProgress(progress: { readonly stages: readonly { readonly id: string }[] } | null): boolean {
  const first = progress?.stages[0]?.id;
  return progress === null || (first !== undefined && CLIPS_FIRST.includes(first));
}
