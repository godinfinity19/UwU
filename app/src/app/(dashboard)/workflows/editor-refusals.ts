import 'server-only';

import { fail, type Failure } from '@/lib/action-result';
import type { EditorError } from '@/lib/editor/port';
import { tellWriterRefused } from '@/lib/editor/telling';
import type { MessageKey } from '@/lib/messages';

/**
 * ── What a person reads when the seat could not answer (ADR-137, ADR-150) ────
 *
 * The seat's key is the platform's: a refused key, a spent account or a model the key may not use is ours to fix, so
 * the person reads that the writer is not available right now while the server's log keeps the provider's own line.
 * A module of its own because the writer's actions and the cover's both read it, and a server action file exports
 * nothing but its actions.
 */

const REFUSALS = {
  unauthorized: 'editor.err.notReady',
  billing: 'editor.err.notReady',
  forbidden: 'editor.err.notReady',
  limit: 'editor.err.limit',
  blocked: 'editor.err.blocked',
  unavailable: 'editor.err.unavailable',
  malformed: 'editor.err.failed',
  rejected: 'editor.err.failed',
} as const satisfies Record<EditorError['kind'], MessageKey>;

/** The refusal a page shows for `error`, told first with what was being done and the provider's line. */
export function editorFailure(doing: string, error: EditorError): Failure {
  tellWriterRefused(`[editor] ${doing} failed`, error);
  return fail(REFUSALS[error.kind]);
}
