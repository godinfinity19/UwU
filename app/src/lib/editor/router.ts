import 'server-only';

import { deleteSecret, getSecret, getSecretWithMeta, SECRET_KEYS, setSecret } from '@/lib/secrets';

import { checkGeminiKey, geminiEditor, geminiKeyShape } from './gemini/model';
import type { EditorError, EditorModel, EditorProvider } from './port';

/**
 * ── Who sits in the editor's seat for an organisation (ADR-137) ──────────────
 *
 * The one place that knows a provider by name. Today an organisation's editor is Gemini with the key it saved
 * itself, kept in the vault as an AES-256-GCM envelope and decrypted for the one job that needs it. When the
 * product's own model is served, it is named here, ahead of a customer's key or in its place, and nothing else in
 * the room changes.
 *
 * A key is saved only once Google has taken it, and never read back to a page: a page learns that an editor is
 * there, and when its key was saved.
 */

export type EditorSeat = { readonly provider: EditorProvider; readonly savedAt: string | null };

/** The model that writes for an organisation, or null when it has none. */
export async function editorFor(orgId: string): Promise<EditorModel | null> {
  const key = await getSecret(orgId, SECRET_KEYS.editorGeminiKey);
  return key ? geminiEditor(key) : null;
}

/** Whether an organisation has an editor, and since when: never anything of its key. */
export async function editorSeat(orgId: string): Promise<EditorSeat | null> {
  const kept = await getSecretWithMeta(orgId, SECRET_KEYS.editorGeminiKey);
  if (!kept) return null;
  const savedAt = typeof kept.meta.savedAt === 'string' ? kept.meta.savedAt : null;
  return { provider: 'gemini', savedAt };
}

export type KeyRefusal = { readonly kind: 'shape' } | { readonly kind: 'refused'; readonly error: EditorError };

/**
 * An organisation's Gemini key, saved once Google has taken it: one that Google refuses, or cannot be asked about,
 * replaces nothing. Null when it was saved.
 */
export async function saveEditorKey(orgId: string, userId: string, typed: unknown, nowMs: number): Promise<KeyRefusal | null> {
  const key = geminiKeyShape.safeParse(typed);
  if (!key.success) return { kind: 'shape' };
  const refused = await checkGeminiKey(key.data);
  if (refused) return { kind: 'refused', error: refused };
  await setSecret(orgId, SECRET_KEYS.editorGeminiKey, key.data, { savedAt: new Date(nowMs).toISOString(), savedBy: userId });
  return null;
}

/** An organisation's editor key, gone. Words already written stay where they are. */
export async function removeEditorKey(orgId: string): Promise<void> {
  await deleteSecret(orgId, SECRET_KEYS.editorGeminiKey);
}
