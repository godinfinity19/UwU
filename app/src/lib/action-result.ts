import type { MessageKey, Params } from '@/lib/messages';
import { isolate, oneLine } from '@/lib/text';

/**
 * What a Server Action answers with.
 *
 * A key, not a sentence: the action runs on the server and does not know which
 * language the person reading the result has chosen, so it names the message
 * and the client renders it (ADR-057). `params` carries the facts — a count, a
 * label, the engine's own one-line reason — never a translated string.
 *
 * An action that hands something back to the page — an id it made, what it
 * read — answers `ActionResult<T>`: that value on success (`ok(value)`), the
 * same failure as every other action otherwise. `ActionResult` with no type is
 * the plain answer, a message either way.
 */
export type Success = { readonly ok: true; readonly key: MessageKey; readonly params?: Params };
export type Failure = { readonly ok: false; readonly key: MessageKey; readonly params?: Params };
export type Found<T> = { readonly ok: true; readonly value: T };
export type ActionResult<T = never> = [T] extends [never] ? Success | Failure : Found<T> | Failure;

/** The initial `useActionState` value — nothing has happened yet. */
export type ActionState = ActionResult | null;

export function succeed(key: MessageKey, params?: Params): Success {
  return params ? { ok: true, key, params } : { ok: true, key };
}

/** A success that carries what the action found or made, for the page to use. */
export function ok<T>(value: T): Found<T> {
  return { ok: true, value };
}

export function fail(key: MessageKey, params?: Params): Failure {
  return params ? { ok: false, key, params } : { ok: false, key };
}

/** Every step answers with what it found or why it stopped; this tells them apart. */
export function isFailure(value: object): value is Failure {
  return 'ok' in value && value.ok === false;
}

/** A failed write, answered with the first line of what the database said — isolated, since it is English inside either language. */
export function saveFailed(error: { readonly message: string }): Failure {
  return fail('err.saveFailed', { detail: isolate(oneLine(error.message)) });
}

/**
 * A read that a write stands on failed, so nothing is written (ADR-102 decision 5): the person reads that nothing
 * changed, and the server log keeps which action, which table and why. A table name is never shown on a screen
 * (CLAUDE.md, `/platform`).
 */
export function readFailed(action: string, table: string, error: { readonly code?: string; readonly message: string }): Failure {
  console.error(`[${action}] wrote nothing: reading ${table} failed:`, error.code ?? '', error.message);
  return fail('err.unexpected');
}
