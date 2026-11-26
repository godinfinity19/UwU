'use server';

import { fail, isFailure, ok, type ActionResult, type Failure } from '@/lib/action-result';
import { editorLogLine, type EditorError } from '@/lib/editor/port';
import { editorFor, editorSeat, removeEditorKey, saveEditorKey } from '@/lib/editor/router';
import type { ClipWords, HeldWords, SensitiveTopic } from '@/lib/editor/words';
import { writeClipWords } from '@/lib/editor/write-words';
import type { MessageKey } from '@/lib/messages';
import { readCappedBytes } from '@/lib/net/capped-body';
import { askAboutRun, askForClip } from '@/lib/templates/content-repost/engine';
import type { PublishingPlatform } from '@/types/db';

import { paced, session } from '../engines/access';

import { doorFailure, findClipsRun, openDoor } from './clips-access';

/**
 * ── The editor, from the pages (ADR-137) ─────────────────────────────────────
 *
 * The workflow's settings keep an organisation's Gemini key, and the publish window asks the editor for a clip's
 * words. A key is saved only once Google has taken it, kept sealed, and never read back to a page. A clip's words
 * are asked for one clip at a time: its small copy is fetched from the organisation's own engine, heard once, and
 * kept nowhere; what the editor wrote goes back to the window for the person to read, change and send. The clip is
 * all that leaves for the model (ADR-138), which is what the privacy policy and the settings card say.
 *
 * Saving and removing a key change what the organisation spends and sends: `settings.write`. Asking for words is
 * part of publishing: `publishing.post`. Anyone in the organisation may see whether an editor is there.
 */

/** What a page may know of the editor: that it is there, and since when. Never anything of its key. */
export type EditorView = { readonly connected: boolean; readonly savedAt: string | null };

/** What the editor wrote for a clip, as the publish window takes it. */
export type WordsView = {
  readonly words: ClipWords;
  readonly held: HeldWords;
  readonly sensitive: readonly SensitiveTopic[];
  readonly language: string;
};

/** The largest small copy heard: about five minutes of one. A longer clip is not heard today. */
const HEARD_MAX_BYTES = 48 * 1024 * 1024;
const PLATFORMS: readonly PublishingPlatform[] = ['facebook', 'instagram', 'youtube', 'tiktok', 'snapchat', 'x', 'pinterest', 'vimeo'];
const smallCopyOf = (clip: number): string => `clip-${clip}-preview.mp4`;

const REFUSALS = {
  unauthorized: 'editor.err.key',
  billing: 'editor.err.billing',
  forbidden: 'editor.err.forbidden',
  limit: 'editor.err.limit',
  blocked: 'editor.err.blocked',
  unavailable: 'editor.err.unavailable',
  malformed: 'editor.err.failed',
  rejected: 'editor.err.failed',
} as const satisfies Record<EditorError['kind'], MessageKey>;

/** What a person reads when the editor could not answer; the provider's own line goes to the server's log. */
function editorFailure(doing: string, error: EditorError): Failure {
  console.error(`[editor] ${doing} failed: ${editorLogLine(error)}`);
  return fail(REFUSALS[error.kind]);
}

/** The vault throws when the database refuses it: the person reads that nothing changed, the log keeps why. */
async function fromVault<T>(doing: string, work: () => Promise<T>): Promise<T | Failure> {
  try {
    return await work();
  } catch (error) {
    console.error(`[editor] ${doing} failed:`, error instanceof Error ? error.message : 'unknown');
    return fail('err.unexpected');
  }
}

async function viewOf(orgId: string): Promise<EditorView | Failure> {
  const seat = await fromVault('reading the editor', () => editorSeat(orgId));
  if (seat !== null && isFailure(seat)) return seat;
  return { connected: seat !== null, savedAt: seat?.savedAt ?? null };
}

/** Whether this organisation has an editor. */
export async function readEditor(): Promise<ActionResult<EditorView>> {
  const s = await session();
  if (isFailure(s)) return s;
  const view = await viewOf(s.orgId);
  return isFailure(view) ? view : ok(view);
}

/** A Gemini key saved for this organisation, once Google has taken it. A key Google refuses replaces nothing. */
export async function saveKey(typed: unknown): Promise<ActionResult<EditorView>> {
  const s = await session('settings.write');
  if (isFailure(s)) return s;
  // each try asks Google about a key: paced like every call that leaves for a customer's own account
  const tooMany = await paced(s);
  if (tooMany) return tooMany;
  const refusal = await fromVault('saving a key', () => saveEditorKey(s.orgId, s.userId, typed, Date.now()));
  if (refusal !== null && isFailure(refusal)) return refusal;
  if (refusal?.kind === 'shape') return fail('editor.err.keyShape');
  if (refusal?.kind === 'refused') return editorFailure('checking a key', refusal.error);
  const view = await viewOf(s.orgId);
  return isFailure(view) ? view : ok(view);
}

/** This organisation's key removed. */
export async function removeKey(): Promise<ActionResult<EditorView>> {
  const s = await session('settings.write');
  if (isFailure(s)) return s;
  const removed = await fromVault('removing a key', async () => {
    await removeEditorKey(s.orgId);
    return true as const;
  });
  if (removed !== true) return removed;
  return ok({ connected: false, savedAt: null });
}

function readPlatforms(named: unknown): PublishingPlatform[] {
  if (!Array.isArray(named)) return [];
  return PLATFORMS.filter((platform) => named.includes(platform));
}

/**
 * One clip's words for the platforms named, written by this organisation's editor from the clip's own small copy.
 * Nothing is published and nothing is kept: the words go back to the window.
 */
export async function writeWords(runId: unknown, clip: unknown, named: unknown): Promise<ActionResult<WordsView>> {
  const s = await session('publishing.post');
  if (isFailure(s)) return s;
  const platforms = readPlatforms(named);
  if (platforms.length === 0) return fail('editor.err.noPlatform');
  if (typeof clip !== 'number' || !Number.isInteger(clip) || clip < 1 || clip > 9) return fail('clips.err.notFound');

  const run = await findClipsRun(s, runId);
  if (isFailure(run)) return run;
  const model = await fromVault('reading the editor', () => editorFor(s.orgId));
  if (model === null) return fail('editor.err.noKey');
  if (isFailure(model)) return model;

  const opened = await openDoor(s, run.connection_id);
  if (isFailure(opened)) return opened;
  const view = await askAboutRun(opened.door, run.engine_run_id);
  if (!view.ok) return doorFailure(view.error, 'view');
  const made = view.value.clips.find((candidate) => candidate.n === clip);
  if (!made) return fail('clips.err.notFound');
  // a run of an older engine kept no small copy, and the clip itself is far too large to hear
  if (!made.preview) return fail('editor.err.noSmallCopy');

  const file = await askForClip(opened.door, run.engine_run_id, smallCopyOf(clip));
  if (!file.ok) return doorFailure(file.error, 'view');
  const bytes = await readCappedBytes({ headers: new Headers(), body: file.value.body }, HEARD_MAX_BYTES);
  if (bytes === null || bytes.byteLength === 0) return fail('editor.err.tooLong');

  // the clip alone goes: what the run knows of the long video (its title, its channel) stays here (ADR-138)
  const written = await writeClipWords(model, { platforms, clip: { bytes } });
  if (!written.ok) return editorFailure('writing a clip\'s words', written.error);
  const { words, held, sensitive, language } = written.value;
  return ok({ words, held, sensitive, language });
}
