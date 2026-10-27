import type { EngineError } from '@/lib/engines/port';
import type { MessageKey, Params } from '@/lib/messages';
import { urlRefusalKey } from '@/lib/net/url-refusal';
import { isolate } from '@/lib/text';

/**
 * ── What an engine error says, and how one is kept ───────────────────────────
 *
 * The one mapping from an adapter's error to the words a person reads. An
 * action's answer (the toast) and a connection's last test (the card) both come
 * from here, so one failure never has two voices — ISSUES `BUG-11` was the card
 * printing `unauthorized` in both languages while the toast for the same test
 * said it in the reader's.
 *
 * A connection's last error is stored as the error itself — its kind and its
 * facts, JSON in `engine_connections.last_error` — never as a sentence, so it
 * is put into words when it is read, in the reader's language. This module is
 * the wording and stays free of zod so the card's bundle does not carry a
 * parser; the server-side loader decodes with `error-codec.ts`.
 *
 * The engine's own words (`detail`, a feature, zone names) are usually English
 * inside a sentence that may be Arabic, so each is isolated (`isolate()`): it
 * keeps its order and its full stop instead of being reflowed by the sentence.
 */

export type EngineMessage = { readonly key: MessageKey; readonly params?: Params };

export function engineErrorMessage(error: EngineError): EngineMessage {
  switch (error.kind) {
    case 'unreachable':
      return { key: 'engine.err.unreachable', params: { detail: isolate(error.detail) } };
    case 'refused':
      return { key: urlRefusalKey(error.reason) };
    case 'unauthorized':
      return { key: 'engine.err.unauthorized' };
    case 'forbidden':
      return { key: 'engine.err.forbidden', params: { detail: isolate(error.detail) } };
    case 'rejected':
      return { key: 'engine.err.rejected', params: { status: error.status, detail: isolate(error.detail) } };
    case 'malformed':
      return { key: 'engine.err.malformed', params: { detail: isolate(error.detail) } };
    case 'unsupported':
      return { key: 'engine.err.unsupported', params: { feature: isolate(error.feature) } };
    case 'elsewhere':
      return error.zones.length > 0
        ? { key: 'engine.err.elsewhere', params: { zones: isolate(error.zones.join(', ')) } }
        : { key: 'engine.err.noWorkspace' };
  }
}

/**
 * What a connection's last test reported, as the workspace carries it: an
 * error an adapter returned, or — for a row written before errors were stored
 * structured — the sentence it holds, shown as such rather than guessed back
 * into a kind. Decoded on the server by `error-codec.ts`.
 */
export type StoredEngineError = EngineError | { readonly kind: 'text'; readonly text: string };

/** The `last_error` column's value for `error`. */
export function encodeEngineError(error: EngineError): string {
  return JSON.stringify(error);
}

/** The words for a stored error — the same as the action's answer was, for every kind an adapter returns. */
export function storedErrorMessage(error: StoredEngineError): EngineMessage {
  return error.kind === 'text' ? { key: 'engine.err.text', params: { detail: isolate(error.text) } } : engineErrorMessage(error);
}
