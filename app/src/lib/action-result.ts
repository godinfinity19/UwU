import type { MessageKey, Params } from '@/lib/messages';
import { oneLine } from '@/lib/text';

/**
 * What a Server Action answers with.
 *
 * A key, not a sentence: the action runs on the server and does not know which
 * language the person reading the result has chosen, so it names the message
 * and the client renders it (ADR-057). `params` carries the facts — a count, a
 * label, the engine's own one-line reason — never a translated string.
 */
export type ActionResult =
  | { readonly ok: true; readonly key: MessageKey; readonly params?: Params }
  | { readonly ok: false; readonly key: MessageKey; readonly params?: Params };

/** The initial `useActionState` value — nothing has happened yet. */
export type ActionState = ActionResult | null;

export function succeed(key: MessageKey, params?: Params): ActionResult {
  return params ? { ok: true, key, params } : { ok: true, key };
}

export function fail(key: MessageKey, params?: Params): ActionResult {
  return params ? { ok: false, key, params } : { ok: false, key };
}

/** A failed write, answered with the first line of what the database said. */
export function saveFailed(error: { readonly message: string }): ActionResult {
  return fail('err.saveFailed', { detail: oneLine(error.message) });
}
