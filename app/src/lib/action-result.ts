import type { MessageKey, Params } from '@/lib/messages';
import { isolate, oneLine } from '@/lib/text';

/**
 * What a Server Action answers with.
 *
 * A key, not a sentence: the action runs on the server and does not know which
 * language the person reading the result has chosen, so it names the message
 * and the client renders it (ADR-057). `params` carries the facts — a count, a
 * label, the engine's own one-line reason — never a translated string.
 */
export type Success = { readonly ok: true; readonly key: MessageKey; readonly params?: Params };
export type Failure = { readonly ok: false; readonly key: MessageKey; readonly params?: Params };
export type ActionResult = Success | Failure;

/** The initial `useActionState` value — nothing has happened yet. */
export type ActionState = ActionResult | null;

export function succeed(key: MessageKey, params?: Params): Success {
  return params ? { ok: true, key, params } : { ok: true, key };
}

export function fail(key: MessageKey, params?: Params): Failure {
  return params ? { ok: false, key, params } : { ok: false, key };
}

/** A failed write, answered with the first line of what the database said — isolated, since it is English inside either language. */
export function saveFailed(error: { readonly message: string }): Failure {
  return fail('err.saveFailed', { detail: isolate(oneLine(error.message)) });
}
