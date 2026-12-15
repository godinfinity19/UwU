/**
 * ── The editor's seat: what any model that writes for the product must do (ADR-137, ADR-150, ADR-151) ──
 *
 * The editor is the model that reads or hears a clip and writes its words, and paints a clip's cover when asked. The
 * room it works in (its principles, each platform's rules, the checks on what it wrote: this folder) knows nothing of
 * who sits in the seat. A provider is an adapter of this port: Gemini today, on the platform's own key (`gemini/`), the
 * product's own model when it is served (`REMASTER-PLAN/MODEL-PROGRAM.ar.md`). Putting another model in the seat is one
 * adapter and one line of the router (`router.ts`); nothing in the room changes.
 *
 * The seat has two moves: read what is put in front of it and answer in the shape asked for, and, where it can, paint
 * a picture from one. It never throws: an answer or a reason. Types only, no import: every side of the room reads it.
 */

/** Who can sit in the seat. `own` joins this list on the day the product's own model answers. */
export const EDITOR_PROVIDERS = ['gemini'] as const;
export type EditorProvider = (typeof EDITOR_PROVIDERS)[number];

/**
 * Which of a provider's models answers: the one that writes, or a second one that checks what was written. Two
 * models, so the check does not share the writer's blind spots.
 */
export type EditorRole = 'write' | 'review';

/** The pictures the seat looks at and paints: what a browser draws and every platform takes. */
export type PictureType = 'image/jpeg' | 'image/png';

/** The sound the seat hears without a picture: a clip's own sound as the media service lends it, Ogg Opus (ADR-166). */
export type SoundType = 'audio/ogg';

/**
 * One thing put in front of the model: words, a clip it watches and hears (an MP4, held whole), a picture it looks
 * at, or a clip's sound alone, which is far smaller than the clip and is all a hook needs to be heard (ADR-166).
 */
export type EditorPart =
  | { readonly kind: 'text'; readonly text: string }
  | { readonly kind: 'clip'; readonly bytes: Uint8Array }
  | { readonly kind: 'picture'; readonly bytes: Uint8Array; readonly type: PictureType }
  | { readonly kind: 'sound'; readonly bytes: Uint8Array; readonly type: SoundType };

/** The shape an answer must have, as JSON Schema. Lengths are never left to it: the room checks them itself. */
export type JsonSchema = Readonly<Record<string, unknown>>;

export type EditorAsk = {
  readonly role: EditorRole;
  /** the editor's principles and the task, the same whoever sits in the seat */
  readonly instructions: string;
  readonly parts: readonly EditorPart[];
  readonly schema: JsonSchema;
  readonly maxOutputTokens: number;
};

export type EditorUsage = { readonly input: number; readonly output: number };

/** What came back: the answer as parsed JSON, not yet checked against the room's own schema, and what it cost. */
export type EditorAnswer = { readonly json: unknown; readonly model: string; readonly usage: EditorUsage };

/** Why a model did not answer, in the few kinds the room and the pages tell apart. `detail` is for the server's log. */
export type EditorError =
  /** the key is refused */
  | { readonly kind: 'unauthorized'; readonly detail: string }
  /** the key's account has no credit left, or its billing is not set up */
  | { readonly kind: 'billing'; readonly detail: string }
  /** the key may not use this model */
  | { readonly kind: 'forbidden'; readonly detail: string }
  /** too many requests, or the day's allowance is spent */
  | { readonly kind: 'limit'; readonly detail: string }
  /** the provider's own policy stopped the answer */
  | { readonly kind: 'blocked'; readonly code: string; readonly detail: string }
  /** unreachable, overloaded, or it took too long */
  | { readonly kind: 'unavailable'; readonly detail: string }
  /** an answer that is not JSON, or not the shape asked for */
  | { readonly kind: 'malformed'; readonly detail: string }
  | { readonly kind: 'rejected'; readonly status: number; readonly code: string | null; readonly detail: string };

export type EditorResult<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: EditorError };

export function editorOk<T>(value: T): EditorResult<T> {
  return { ok: true, value };
}

export function editorFail<T>(error: EditorError): EditorResult<T> {
  return { ok: false, error };
}

/**
 * A picture the seat is asked to paint (ADR-151): the instructions, the picture or pictures it paints from, and the
 * picture's shape. Its size is the provider's to choose: the adapter names the one it paints at, and why.
 */
export type PaintAsk = {
  readonly instructions: string;
  readonly parts: readonly EditorPart[];
  readonly aspect: '9:16';
};

/** What the seat painted: the picture, by its first bytes, and which of the provider's models painted it. */
export type Painted = { readonly bytes: Uint8Array; readonly type: PictureType; readonly model: string };

/** A model in the seat. */
export interface EditorModel {
  readonly provider: EditorProvider;
  /** whether it takes a clip to watch and hear; one that does not is given the clip's words instead */
  readonly hears: boolean;
  ask(ask: EditorAsk): Promise<EditorResult<EditorAnswer>>;
  /** a picture painted from the ones put in front of it; a seat that cannot paint has none, and a cover is the person's */
  paint?(ask: PaintAsk): Promise<EditorResult<Painted>>;
}

/**
 * A refusal as the server's log keeps it: the kind, the provider's code when it gave one, and its own line. Never a
 * key and never a word of a clip: an adapter writes neither into `detail`.
 */
export function editorLogLine(error: EditorError): string {
  if (error.kind === 'rejected') return `rejected (HTTP ${error.status}${error.code ? `, ${error.code}` : ''}): ${error.detail}`;
  if (error.kind === 'blocked') return `blocked (${error.code}): ${error.detail}`;
  return `${error.kind}: ${error.detail}`;
}
