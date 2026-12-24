'use server';

import { fail, isFailure, ok, type ActionResult, type Failure } from '@/lib/action-result';
import { chooseCoverMoment, COVER_FRAME_MAX_BYTES, paintCinematicCover, type CoverHolding } from '@/lib/editor/cover';
import type { PictureType } from '@/lib/editor/port';
import { editorFor, editorReady } from '@/lib/editor/router';
import { writeStoryHook, type HookHolding, type HookLanguage } from '@/lib/editor/story-hook';
import type { ClipWords, HeldWords, SensitiveTopic } from '@/lib/editor/words';
import { writeClipWords } from '@/lib/editor/write-words';
import { withinAllowance } from '@/lib/guardrails/org-allowance';
import type { RateLimitPolicy } from '@/lib/guardrails/window';
import { readCappedBytes } from '@/lib/net/capped-body';
import { imageTypeOf } from '@/lib/publishing/images';
import { askAboutRun, askForClip, type Door } from '@/lib/templates/content-repost/engine';
import { hookSourceOf, placeOf } from '@/lib/templates/content-repost/hooks';
import { formatOf, readRunRequest } from '@/lib/templates/content-repost/request';
import type { PublishingPlatform, WorkflowRunRow } from '@/types/db';

import { session, type Session } from '../engines/access';

import { doorFailure, findClipsRun, openDoor } from './clips-access';
import { editorFailure } from './editor-refusals';

/**
 * ── The editor, from the pages (ADR-137, ADR-150, ADR-151) ───────────────────
 *
 * The publish window asks the editor for a clip's words and its cinematic cover, and the gallery for a story's hook
 * line. The editor is the platform's own (ADR-150): no organisation keeps a key, and a page learns only whether it is
 * there today. A clip's words are asked for one clip at a time: its small copy is fetched from the organisation's own
 * engine, heard once, and kept nowhere; what the editor wrote goes back to the window for the person to read, change
 * and send. A cover takes two steps with the page between them, because only the page holds the clip's picture: the
 * moment is chosen here from the small copy, the page draws that frame and sends it back, and the cover painted from
 * it goes back to the window like a picture the person chose. The clip is all that leaves for the model (ADR-138),
 * which is what the privacy policy and the settings card say.
 *
 * Asking for words or a cover is part of publishing: `publishing.post`. Anyone in the organisation may see whether the
 * editor is there.
 */

/** What a page may know of the editor: whether it is there today. */
export type EditorView = { readonly ready: boolean };

/** What the editor wrote for a clip, as the publish window takes it. */
export type WordsView = {
  readonly words: ClipWords;
  readonly held: HeldWords;
  readonly sensitive: readonly SensitiveTopic[];
  readonly language: string;
};

/** The moment a clip's cover is painted from, as the publish window takes it to draw that frame. */
export type CoverMomentView = { readonly atMs: number; readonly face: boolean; readonly smiling: boolean };

/** A cinematic cover as a picture the window can show and send, or why the room held it. */
export type CoverView = { readonly image: string } | { readonly held: CoverHolding };

/** The largest small copy heard: about five minutes of one. A longer clip is not heard today. */
const HEARD_MAX_BYTES = 48 * 1024 * 1024;
/**
 * How many covers one organisation may have painted in ten minutes, counted in its room: each costs us, and each is up
 * to two paintings and two readings.
 */
const COVER_ALLOWANCE: RateLimitPolicy = { limit: 10, windowMs: 10 * 60_000 };
/**
 * How many times one organisation's people may ask the writer in ten minutes, for a clip's words, its hook line and its
 * cover's moment together: about $0.03 each on our key. A run holds nine clips at most, so asking all three of two
 * whole runs is fifty-four, and a page asks one thing at a time.
 */
const WRITER_ALLOWANCE: RateLimitPolicy = { limit: 60, windowMs: 10 * 60_000 };
const PLATFORMS: readonly PublishingPlatform[] = ['facebook', 'instagram', 'youtube', 'tiktok', 'snapchat', 'x', 'pinterest', 'vimeo'];
const smallCopyOf = (clip: number): string => `clip-${clip}-preview.mp4`;
const isClipNumber = (clip: unknown): clip is number => typeof clip === 'number' && Number.isInteger(clip) && clip >= 1 && clip <= 9;
/** A language code as YouTube's list writes one (`ar`, `zh-CN`, `es-419`, `sr-Latn`): it is written into the writer's instructions. */
const LANGUAGE_CODE = /^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8}){0,3}$/;
const LANGUAGE_MAX = 20;

/** The language the words are asked in: none for the speaker's own, or a language code; false for anything else. */
function readLanguage(asked: unknown): string | null | false {
  if (asked === undefined || asked === null) return null;
  return typeof asked === 'string' && asked.length <= LANGUAGE_MAX && LANGUAGE_CODE.test(asked) ? asked : false;
}

/** A clip's small copy, read from the engine no further than the editor hears. */
async function readSmallCopy(door: Door, engineRunId: WorkflowRunRow['engine_run_id'], clip: number): Promise<Uint8Array | Failure> {
  const file = await askForClip(door, engineRunId, smallCopyOf(clip));
  if (!file.ok) return doorFailure(file.error, 'view');
  const bytes = await readCappedBytes({ headers: new Headers(), body: file.value.body }, HEARD_MAX_BYTES);
  return bytes === null || bytes.byteLength === 0 ? fail('editor.err.tooLong') : bytes;
}

/** One clip of a run, found on the organisation's own engine, and its small copy with its length. */
async function fetchSmallCopy(s: Session, run: WorkflowRunRow, clip: number): Promise<{ readonly bytes: Uint8Array; readonly seconds: number | null } | Failure> {
  const opened = await openDoor(s, run.connection_id);
  if (isFailure(opened)) return opened;
  const view = await askAboutRun(opened.door, run.engine_run_id);
  if (!view.ok) return doorFailure(view.error, 'view');
  const made = view.value.clips.find((candidate) => candidate.n === clip);
  if (!made) return fail('clips.err.notFound');
  // a run of an older engine kept no small copy, and the clip itself is far too large to hear
  if (!made.preview) return fail('editor.err.noSmallCopy');
  const bytes = await readSmallCopy(opened.door, run.engine_run_id, clip);
  return isFailure(bytes) ? bytes : { bytes, seconds: made.seconds };
}

/** Whether the editor is there today: never anything of its key, which is the platform's. */
export async function readEditor(): Promise<ActionResult<EditorView>> {
  const s = await session();
  if (isFailure(s)) return s;
  return ok({ ready: editorReady() });
}

/** Why the writer may not be asked again yet, or null when it may: counted just before the ask that costs. */
async function writerSpent(s: Session): Promise<Failure | null> {
  return (await withinAllowance(s.orgId, 'writer', WRITER_ALLOWANCE)) ? null : fail('editor.err.limit');
}

function readPlatforms(named: unknown): PublishingPlatform[] {
  if (!Array.isArray(named)) return [];
  return PLATFORMS.filter((platform) => named.includes(platform));
}

/**
 * One clip's words for the platforms named, written by this organisation's editor from the clip's own small copy, in
 * the speaker's language or, for a YouTube video's words in another language, in the one asked (ADR-155). Nothing is
 * published and nothing is kept: the words go back to the window.
 */
export async function writeWords(runId: unknown, clip: unknown, named: unknown, askedLanguage?: unknown): Promise<ActionResult<WordsView>> {
  const s = await session('publishing.post');
  if (isFailure(s)) return s;
  const platforms = readPlatforms(named);
  if (platforms.length === 0) return fail('editor.err.noPlatform');
  if (!isClipNumber(clip)) return fail('clips.err.notFound');
  const inLanguage = readLanguage(askedLanguage);
  if (inLanguage === false) return fail('editor.err.language');

  const run = await findClipsRun(s, runId);
  if (isFailure(run)) return run;
  const model = await editorFor(s.orgId);
  if (model === null) return fail('editor.err.notReady');
  const copy = await fetchSmallCopy(s, run, clip);
  if (isFailure(copy)) return copy;
  const spent = await writerSpent(s);
  if (spent) return spent;

  // the clip alone goes: what the run knows of the long video (its title, its channel) stays here (ADR-138)
  const written = await writeClipWords(model, { platforms, clip: { bytes: copy.bytes }, ...(inLanguage ? { language: inLanguage } : {}) });
  if (!written.ok) return editorFailure('writing a clip\'s words', written.error);
  const { words, held, sensitive, language } = written.value;
  return ok({ words, held, sensitive, language });
}

/** A clip's hook line as the page takes it to the burn (`hooks-actions.ts`): the writer's words, or none for the plain line. */
export type HookView = {
  readonly n: number;
  readonly hook: string | null;
  readonly language: HookLanguage;
  /** why the writer's line was not used, when it wrote one and it was held */
  readonly held: HookHolding | null;
  /** whether the organisation has an editor at all: without one every clip takes the plain line, and the page says so */
  readonly writer: boolean;
};

/**
 * One clip's or story's hook line (ADR-141 #3, ADR-152), written by this organisation's editor from the clip's own
 * small copy, as the run made it and never one a line was burned into. Without an editor the clip takes the plain
 * line: the writer is part of the service, never a condition a customer must meet (ADR-139 #4). A writer that cannot
 * answer is answered with its reason, so the page can wait and ask again before it gives the plain line. Nothing is
 * kept. `workflows.manage`, as the burn it serves asks.
 */
export async function writeHook(runId: unknown, story: unknown): Promise<ActionResult<HookView>> {
  const s = await session('workflows.manage');
  if (isFailure(s)) return s;
  if (!isClipNumber(story)) return fail('clips.err.notFound');

  const run = await findClipsRun(s, runId);
  if (isFailure(run)) return run;
  const asked = readRunRequest(run.request);
  if (!asked) return fail('hooks.err.nothingToBurn');

  const opened = await openDoor(s, run.connection_id);
  if (isFailure(opened)) return opened;
  const view = await askAboutRun(opened.door, run.engine_run_id);
  if (!view.ok) return doorFailure(view.error, 'view');
  // what the server made decides as much as what was asked: a stories run an older server made clips of has no story
  if ((view.value.format ?? 'clips') !== formatOf(asked)) return fail('hooks.err.nothingToBurn');
  const made = view.value.clips.find((candidate) => candidate.n === story);
  if (!made) return fail('clips.err.notFound');
  const place = placeOf(hookSourceOf(asked), story, view.value.clips.map((candidate) => candidate.n));

  const model = await editorFor(s.orgId);
  if (model === null) return ok({ n: story, hook: null, language: 'ar', held: null, writer: false });
  if (!made.preview) return fail('editor.err.noSmallCopy');
  const bytes = await readSmallCopy(opened.door, run.engine_run_id, story);
  if (isFailure(bytes)) return bytes;
  const spent = await writerSpent(s);
  if (spent) return spent;

  // the clip alone goes, and its place among what its run made (ADR-138)
  const written = await writeStoryHook(model, { clip: { bytes }, place });
  if (!written.ok) return editorFailure('writing a hook line', written.error);
  const { hook, language, held } = written.value;
  return ok({ n: story, hook, language, held, writer: true });
}

/**
 * The moment a clip's cover is painted from (ADR-151): the editor watches the clip's small copy and names the moment
 * the speaker smiles. Nothing is kept; the window draws that frame from the clip it plays.
 */
export async function pickCoverMoment(runId: unknown, clip: unknown): Promise<ActionResult<CoverMomentView>> {
  const s = await session('publishing.post');
  if (isFailure(s)) return s;
  if (!isClipNumber(clip)) return fail('clips.err.notFound');

  const run = await findClipsRun(s, runId);
  if (isFailure(run)) return run;
  const model = await editorFor(s.orgId);
  if (model === null) return fail('editor.err.notReady');
  const copy = await fetchSmallCopy(s, run, clip);
  if (isFailure(copy)) return copy;
  const spent = await writerSpent(s);
  if (spent) return spent;

  // a run that reported no length for the clip gives the room nothing to hold a moment inside: it refuses to choose
  const moment = await chooseCoverMoment(model, { clip: copy.bytes, seconds: copy.seconds ?? 0 });
  if (!moment.ok) return editorFailure('choosing a cover\'s moment', moment.error);
  const { atMs, face, smiling } = moment.value;
  return ok({ atMs, face, smiling });
}

/** The frame a cover is painted from, as the window sent it: a JPEG or a PNG by its first bytes, and small. */
function frameOf(frame: Uint8Array | null): { readonly frame: Uint8Array; readonly type: PictureType } | null {
  if (frame === null || frame.byteLength > COVER_FRAME_MAX_BYTES) return null;
  const type = imageTypeOf(frame);
  return type ? { frame, type } : null;
}

/**
 * A cinematic cover painted from the frame the window drew at the moment (ADR-151), compared with that frame before it
 * comes back. Only for a run of this organisation's: the painter is never an image service for anything else. `sent` is
 * null when the page sent more than a frame may hold; nothing is kept.
 */
export async function paintCover(runId: unknown, sent: Uint8Array | null): Promise<ActionResult<CoverView>> {
  const s = await session('publishing.post');
  if (isFailure(s)) return s;
  const run = await findClipsRun(s, runId);
  if (isFailure(run)) return run;
  const frame = frameOf(sent);
  if (frame === null) return fail('pub.cover.err.frame');
  const model = await editorFor(s.orgId);
  if (model === null) return fail('editor.err.notReady');
  if (!(await withinAllowance(s.orgId, 'cover', COVER_ALLOWANCE))) return fail('pub.cover.err.allowance');

  const painted = await paintCinematicCover(model, frame);
  if (!painted.ok) return editorFailure('painting a cover', painted.error);
  const cover = painted.value;
  if (!cover.ok) {
    // what the reader said describes a person in a customer's clip: the log keeps that it was held, not why
    console.warn(`[editor] a cover was held (${cover.held}) after two paintings`);
    return ok({ held: cover.held });
  }
  return ok({ image: `data:${cover.type};base64,${Buffer.from(cover.bytes).toString('base64')}` });
}
