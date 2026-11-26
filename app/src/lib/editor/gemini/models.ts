import type { EditorRole } from '../port';

/**
 * ── Which Gemini model answers which ask: the one register of names (ADR-137) ──
 *
 * Google renames, reprices and retires models several times a year (the names this project wrote down in July are
 * all deprecated now), so no name is written anywhere but here. Read from Google's own pages on 2026-11-25
 * (`docs/research/full-automation-sources.md` §1).
 *
 * Each role names its models in the order they are tried: the next one is asked only when a key may not use the one
 * before it (a model its account has no access to). The writer is the model Google's own page says "cuts fabricated
 * claims by more than 5x" by flagging what it does not know; the second reader is a different, cheaper model, so the
 * check does not share the writer's blind spots. Both are on the free and the paid tier.
 */
export const GEMINI_MODELS: { readonly [R in EditorRole]: readonly string[] } = {
  write: ['gemini-4-hydrogen', 'gemini-3.5-flash-lite'],
  review: ['gemini-3.5-flash-lite', 'gemini-4-hydrogen'],
};

/** How long each role thinks before it answers: a level both of its models take. */
export const GEMINI_THINKING: { readonly [R in EditorRole]: string } = { write: 'medium', review: 'low' };

/** The model a key is tried on when it is saved: the cheapest, on every tier. */
export const GEMINI_KEY_CHECK_MODEL = 'gemini-3.5-flash-lite';

/** The dated revision of the Interactions API the adapter was written against. */
export const GEMINI_API_REVISION = '2026-05-20';
