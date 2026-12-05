import 'server-only';

import { editorModelKey } from '@/lib/env';

import { geminiEditor } from './gemini/model';
import type { EditorModel } from './port';

/**
 * ── Who sits in the editor's seat (ADR-137, ADR-150) ─────────────────────────
 *
 * The one place that knows a provider by name. The seat is the platform's: one model answers for every organisation,
 * on the platform's own account, and no customer is ever asked for a key or a provider's bill (the owner's word of
 * 2026-12-05). Today that model is Gemini with the platform's key (`names.ts`); the day the product's own model is
 * served, it is named here in Gemini's place, and nothing else in the room changes.
 *
 * Every call still names whose work it is: what an organisation may ask of the seat (its plan, its allowance) is
 * decided here once plans exist, without touching a caller.
 */

/** The model that writes for an organisation, or null while the platform's seat is empty (its key not set). */
export async function editorFor(orgId: string): Promise<EditorModel | null> {
  // work that names no organisation is nobody's, and the seat answers nobody's work
  const key = orgId ? editorModelKey() : null;
  return key ? geminiEditor(key) : null;
}

/** Whether the seat has a model in it today: all a page may know of the writer. */
export function editorReady(): boolean {
  return editorModelKey() !== null;
}
