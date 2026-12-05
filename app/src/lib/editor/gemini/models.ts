import type { EditorRole } from '../port';

/**
 * ── Which Gemini model answers which ask: the one register of names (ADR-137) ──
 *
 * Google renames, reprices and retires models several times a year (the names this project wrote down in July are
 * all deprecated now), so no name is written anywhere but here. Read from Google's own pages on 2026-11-25
 * (`docs/research/full-automation-sources.md` §1) and, for the painter, on 2026-12-05.
 *
 * Each role names its models in the order they are tried: the next one is asked only when the key may not use the one
 * before it (a model its project has no access to). The writer is the model Google's own page says "cuts fabricated
 * claims by more than 5x" by flagging what it does not know; the second reader is a different, cheaper model, so the
 * check does not share the writer's blind spots. The platform's key is on the paid tier (ADR-150), where all of them
 * answer.
 */
export const GEMINI_MODELS: { readonly [R in EditorRole]: readonly string[] } = {
  write: ['gemini-4-hydrogen', 'gemini-3.5-flash-lite'],
  review: ['gemini-3.5-flash-lite', 'gemini-4-hydrogen'],
};

/** How long each role thinks before it answers: a level both of its models take. */
export const GEMINI_THINKING: { readonly [R in EditorRole]: string } = { write: 'medium', review: 'low' };

/**
 * The model that paints a cover (ADR-151), offered on the paid tier only, and the size it paints at: 1K, because the
 * frame it paints from is a still of the clip's small copy (540×960) and a larger picture is detail the painter would
 * invent in a face, and because it is the cheapest size ($0.0336 a picture, read 2026-12-05). The second reader that
 * compares the face is the review role's model: never the painter itself.
 */
export const GEMINI_IMAGE_MODEL = 'gemini-nano-banana-2.1';
export const GEMINI_IMAGE_SIZE = '1K';

/** The dated revision of the Interactions API the adapter was written against. */
export const GEMINI_API_REVISION = '2026-05-20';
