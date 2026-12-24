import type { ActionResult, Failure } from '@/lib/action-result';
import type { Translator } from '@/lib/i18n';
import type { MessageKey } from '@/lib/messages';
import { holdsClip } from '@/lib/publishing/reclaim';
import { keepProgress, STAGE_STATES, type ProgressReport, type RunProgress, type Stage, type StageState } from '@/lib/progress/model';
import { stageName } from '@/lib/progress/words';
import type { TemplateId } from '@/lib/templates/catalog';
import { CLIPS_STAGES, isClipsProgress } from '@/lib/templates/content-repost/stages';
import type { RunFormat } from '@/lib/templates/content-repost/stories';
import { isolate } from '@/lib/text';
import type { RunStatus, WorkflowInstall, WorkflowRun } from '@/lib/workspace/types';
import type { PublicationStatus } from '@/types/db';

import type { ClipsRunView } from './clips-actions';

/**
 * ── Clips from a YouTube video, as the Workflows page sees them ────────────
 *
 * The content-repost template tried by hand: an install on an n8n connection,
 * its recent runs, and what the media service says of one run while it is
 * open (`readClips`). Pure and free of zod, so the page can import it: the
 * one thing it reads from outside, a run's progress, is checked here by hand
 * against the same rules as `progressReportSchema` (`clips-model.test.ts`
 * holds the two together).
 */

/** The template whose runs make clips (`lib/templates/catalog.ts`). */
export const CLIPS_TEMPLATE = 'content-repost' satisfies TemplateId;

/** How many videos the module lists: the workspace holds the newest runs, and a list past this is not read. */
const LIBRARY_MAX = 50;

/** How often an open run is read while it has not ended: under the media service's five-second beat (`runs.py`). */
export const CLIPS_POLL_MS = 4_000;

/** What `readClips` answers: the run's view, or why it could not be read. */
export type ClipsAnswer = ActionResult<ClipsRunView>;

export type Clip = ClipsRunView['clips'][number];
export type DroppedClip = ClipsRunView['dropped'][number];

/** A run that has ended says nothing new: reading it again would show the same clips. */
export function isEnded(status: string): boolean {
  return status === 'succeeded' || status === 'failed';
}

/**
 * The refusals a run's read meets again and again until the person acts: clips set up again, the engine connected
 * again, a connection that is not one clips are made on (ADR-169). Every other failure passes and is read again
 * after a growing wait (`followClipsRun`), even two that look final: a sign-in that could not be checked reads as
 * signed out (`session`), and an engine whose workflows are being turned on again answers 404 at the run's door.
 */
const LASTING_READ_FAILURES: ReadonlySet<string> = new Set([
  'clips.err.notSetUp',
  'clips.err.reconnect',
  'clips.err.notN8n',
  'clips.err.notInstalled',
  'err.invalid',
  'err.notFound',
  'engine.err.unsupported',
]);

/** Whether a read refused with this key would be refused the same way until the person acts. */
export function isLastingReadFailure(key: string): boolean {
  return LASTING_READ_FAILURES.has(key);
}

/** The statuses a run never leaves. */
const FINAL_STATUSES: ReadonlySet<RunStatus> = new Set<RunStatus>(['succeeded', 'failed', 'cancelled']);

/**
 * The status a page shows for a run it follows: what the run's server said, which is fresher than the workspace's
 * copy, unless the workspace has already seen the run end. A run that ended never starts again, so an end wins from
 * either side, the server's first: a page whose own reads have stopped still sees its run finish (ISSUES `BUG-58`).
 */
export function shownStatus(heard: RunStatus | null | undefined, stored: RunStatus | null | undefined): RunStatus | null {
  if (heard && FINAL_STATUSES.has(heard)) return heard;
  if (stored && FINAL_STATUSES.has(stored)) return stored;
  return heard ?? stored ?? null;
}

/** The clips install on a connection, unless it was removed. */
export function clipsInstallOf(installs: readonly WorkflowInstall[], connectionId: string): WorkflowInstall | null {
  return installs.find((i) => i.connectionId === connectionId && i.templateId === CLIPS_TEMPLATE && i.status !== 'removed') ?? null;
}

/** An install clips can be made through: an active one, as `startFromVideo` asks. Any other is set up again first. */
export function isSetUp(install: WorkflowInstall | null): install is WorkflowInstall {
  return install?.status === 'active';
}

/** Whether a refusal is one that setting clips up again cures: the engine no longer takes this connection's run key. */
export function curedBySetUp(failure: Failure | null): boolean {
  return failure?.key === 'clips.err.notSetUp';
}

/**
 * What the server said of clips on a connection (`checkClipsReady`): a yes or a no in so many words, or null
 * when it could not be asked. A failure, or an answer of any other shape, is never a no: the answer crossed
 * the network, and only the engine's own word takes a card away.
 */
export function readinessOf(answer: unknown): boolean | null {
  if (typeof answer !== 'object' || answer === null || Reflect.get(answer, 'ok') !== true) return null;
  const value: unknown = Reflect.get(answer, 'value');
  const ready: unknown = typeof value === 'object' && value !== null ? Reflect.get(value, 'ready') : null;
  return typeof ready === 'boolean' ? ready : null;
}

/**
 * Ask whether clips can be made on a connection, and once more after a pause when it could not be asked: one
 * slow answer or one dropped request must not hide the card until the page is opened again. `pause` answers
 * whether the answer is still wanted once it is over.
 */
export async function askTwice(ask: () => Promise<boolean | null>, pause: () => Promise<boolean>): Promise<boolean | null> {
  const first = await ask();
  if (first !== null) return first;
  return (await pause()) ? ask() : null;
}

/**
 * The connections whose engines are asked: the n8n ones the last test did not find broken. One in error would
 * answer after its whole time limit or not at all, and the page's other requests would wait behind it.
 */
export function askableConnections<C extends { readonly engine: string; readonly status: string }>(connections: readonly C[]): C[] {
  return connections.filter((c) => c.engine === 'n8n' && c.status !== 'error');
}

/**
 * The connections the card is shown for, in the page's order: the n8n ones whose engines said they hold the
 * clips workflow, and the ones clips were set up on before, until their engine says it holds it no longer
 * (their runs and clips do not leave the page because one question went unanswered). One never set up that
 * said no, has not answered yet, or could not be asked is not offered (ADR-058).
 */
export function readyConnections<C extends { readonly id: string; readonly engine: string }>(
  connections: readonly C[],
  said: ReadonlyMap<string, boolean>,
  installs: readonly WorkflowInstall[],
): C[] {
  return connections.filter((c) => {
    if (c.engine !== 'n8n') return false;
    const answer = said.get(c.id);
    return answer === true || (answer === undefined && clipsInstallOf(installs, c.id) !== null);
  });
}

const startOf = (run: WorkflowRun): number => Date.parse(run.startedAt ?? run.syncedAt) || 0;

/** The ids of the template's installs that were not removed, on every connection: the module lists their runs together. */
export function clipsInstallIds(installs: readonly WorkflowInstall[]): ReadonlySet<string> {
  return new Set(installs.filter((i) => i.templateId === CLIPS_TEMPLATE && i.status !== 'removed').map((i) => i.id));
}

/**
 * The module's videos: the clips runs of its installs, newest first, a run not yet started placed by when it was
 * written, fifty at most. A server check goes through the same engine workflow and is linked to the same
 * install; its stages tell it apart (`isClipsProgress`), and it is left out. So is a burn of a stories run's hook
 * lines, by its request from the moment it is kept, before its first report could tell it apart.
 */
export function clipsLibrary(runs: readonly WorkflowRun[], installIds: ReadonlySet<string>): WorkflowRun[] {
  return runs
    .filter((run) => run.installId !== null && installIds.has(run.installId) && !run.hooksOf && isClipsProgress(run.progress))
    .sort((a, b) => startOf(b) - startOf(a))
    .slice(0, LIBRARY_MAX);
}

/** Where a video is listed: the queue while it waits or works, the processed videos once it has ended. */
export type LibraryTab = 'processed' | 'queue';

export function libraryTabOf(status: WorkflowRun['status']): LibraryTab {
  return status === 'queued' || status === 'running' ? 'queue' : 'processed';
}

/** The figures at the top of the module: videos made into clips, the ones in progress, and how many finished ones worked. */
export type LibraryCounts = { readonly made: number; readonly working: number; readonly successRate: number | null };

export function libraryCounts(runs: readonly WorkflowRun[]): LibraryCounts {
  const made = runs.filter((run) => run.status === 'succeeded').length;
  const failed = runs.filter((run) => run.status === 'failed').length;
  return {
    made,
    working: runs.filter((run) => libraryTabOf(run.status) === 'queue').length,
    successRate: made + failed === 0 ? null : made / (made + failed),
  };
}

/* ── a run's progress, read without zod ─────────────────────────────────── */

/** The bounds of `progressReportSchema` (`lib/progress/schema.ts`), which a page cannot import without shipping zod. */
const STAGE_ID = /^[a-z][a-z0-9-]{0,31}$/;
const MOST_STAGES = 40;
const MOST_SEQ = 1_000_000_000;
const DAY_SECONDS = 86_400;
const MOST_ITEMS = 99;
const STATES: ReadonlySet<string> = new Set(STAGE_STATES);

const isStageState = (value: unknown): value is StageState => typeof value === 'string' && STATES.has(value);
const isNumberIn = (value: unknown, low: number, high: number): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= low && value <= high;
const isWholeIn = (value: unknown, low: number, high: number): value is number => isNumberIn(value, low, high) && Number.isInteger(value);

/** An optional member: absent is fine, present must pass. */
function optional(value: object, name: string, passes: (member: unknown) => member is number): { ok: boolean; value?: number } {
  const member: unknown = Reflect.get(value, name);
  if (member === undefined) return { ok: true };
  return passes(member) ? { ok: true, value: member } : { ok: false };
}

/** One stage, rebuilt member by member so nothing else it carried reaches the page. */
function readStage(value: unknown): Stage | null {
  if (typeof value !== 'object' || value === null) return null;
  const id: unknown = Reflect.get(value, 'id');
  const expected: unknown = Reflect.get(value, 'expected');
  const state: unknown = Reflect.get(value, 'state');
  if (typeof id !== 'string' || !STAGE_ID.test(id) || !isNumberIn(expected, 0, DAY_SECONDS) || !isStageState(state)) return null;
  const fraction = optional(value, 'fraction', (m): m is number => isNumberIn(m, 0, 1));
  const elapsed = optional(value, 'elapsed', (m): m is number => isNumberIn(m, 0, 2 * DAY_SECONDS));
  const n = optional(value, 'n', (m): m is number => isWholeIn(m, 1, MOST_ITEMS));
  const of = optional(value, 'of', (m): m is number => isWholeIn(m, 1, MOST_ITEMS));
  if (!fraction.ok || !elapsed.ok || !n.ok || !of.ok) return null;
  return {
    id,
    expected,
    state,
    ...(fraction.value === undefined ? {} : { fraction: fraction.value }),
    ...(elapsed.value === undefined ? {} : { elapsed: elapsed.value }),
    ...(n.value === undefined ? {} : { n: n.value }),
    ...(of.value === undefined ? {} : { of: of.value }),
  };
}

/** A report as a producer sends it, or null for anything `progressReportSchema` would refuse. */
export function readReport(value: unknown): ProgressReport | null {
  if (typeof value !== 'object' || value === null) return null;
  const seq: unknown = Reflect.get(value, 'seq');
  const listed: unknown = Reflect.get(value, 'stages');
  if (!isWholeIn(seq, 0, MOST_SEQ) || !Array.isArray(listed) || listed.length < 1 || listed.length > MOST_STAGES) return null;
  const stages: Stage[] = [];
  for (const item of listed) {
    const stage = readStage(item);
    if (!stage) return null;
    stages.push(stage);
  }
  // one stage runs at a time, and no two share a name: the media service's own rules
  const running = stages.filter((stage) => stage.state === 'running').length;
  if (running > 1 || new Set(stages.map((stage) => stage.id)).size !== stages.length) return null;
  return { seq, stages };
}

/**
 * A run's progress as `readClips` hands it: the report, and, when they are there and can be read, when the
 * control plane received it and the highest share the run has reached (a `RunProgress`). A bare report is
 * taken as heard at `heardAt`, the control plane's clock as the page heard it (`runningNow`).
 */
export function readProgress(value: unknown, heardAt: string): RunProgress | null {
  const report = readReport(value);
  if (!report || typeof value !== 'object' || value === null) return null;
  const fresh = keepProgress(null, report, heardAt);
  const receivedAt: unknown = Reflect.get(value, 'receivedAt');
  const floor: unknown = Reflect.get(value, 'floor');
  return {
    ...fresh,
    receivedAt: typeof receivedAt === 'string' && Number.isFinite(Date.parse(receivedAt)) ? receivedAt : heardAt,
    floor: isNumberIn(floor, 0, 1) ? Math.max(fresh.floor, floor) : fresh.floor,
  };
}

/**
 * The newer of two pictures of one run, by their number, never below the higher floor of the two. A run's
 * progress reaches the page twice: in the workspace (each event the media service sends, kept by the control
 * plane) and in each read of the open run. Both are numbered by the same producer.
 */
export function newerProgress(a: RunProgress | null, b: RunProgress | null): RunProgress | null {
  if (!a) return b;
  if (!b) return a;
  const newer = b.seq > a.seq ? b : a;
  const floor = Math.max(a.floor, b.floor);
  return floor === newer.floor ? newer : { ...newer, floor };
}

/* ── what the page knows of an open run ─────────────────────────────────── */

export type ClipsRead = {
  /** the last view the run's server gave; null until the first */
  readonly view: ClipsRunView | null;
  /** its progress, kept across reads so the bar never goes back */
  readonly progress: RunProgress | null;
  /** why the last read failed; null once one succeeds */
  readonly failure: Failure | null;
};

export const UNREAD: ClipsRead = { view: null, progress: null, failure: null };

/**
 * Fold an answer into what is known. A failed read keeps the last view on screen and says why beside it; a
 * view replaces the last, and its progress is kept only when it is newer (`newerProgress`), so the bar never
 * goes back. A progress that cannot be read changes nothing.
 */
export function hear(known: ClipsRead, answer: ClipsAnswer, heardAt: string): ClipsRead {
  if (!answer.ok) return { ...known, failure: answer };
  return {
    view: answer.value,
    progress: newerProgress(known.progress, readProgress(answer.value.progress, heardAt)),
    failure: null,
  };
}

/* ── the media service's plain words, in the reader's language ──────────── */

/**
 * The words a clip is dropped for, a run ends with, or a kept clip carries for the owner to judge
 * (`addons/media/uwu_media`: each `Failed(...)` and `inspect.verdict`). A Map, never an object: a word from
 * outside must not reach a prototype (ISSUES `BUG-6`).
 */
const PLAIN_WORDS: ReadonlyMap<string, MessageKey> = new Map<string, MessageKey>([
  ['bad-link', 'clips.why.bad-link'],
  ['bad-format', 'clips.why.bad-format'],
  // a clip length outside what the service makes (`kinds/clips.py`, ADR-165)
  ['bad-length', 'clips.why.bad-length'],
  ['video-unavailable', 'clips.why.video-unavailable'],
  // YouTube's own check of a server, which passes by itself: the workflow has asked again as often as it is set to
  ['youtube-asked-sign-in', 'clips.why.youtube-not-answering'],
  ['live-video', 'clips.why.live-video'],
  ['too-short', 'clips.why.too-short'],
  ['no-captions', 'clips.why.no-captions'],
  ['no-egress', 'clips.why.no-egress'],
  // a YouTube video asked of the link path (ADR-173): its file comes from its owner, never through yt-dlp
  ['youtube-official-only', 'clips.why.youtube-official-only'],
  // the owner's file held to what YouTube said of it (`clips/verify.py`): neither its size nor its length
  ['file-does-not-match', 'clips.why.file-does-not-match'],
  ['bad-owner-record', 'clips.why.bad-owner-record'],
  // a chunk of the owner's file the recogniser did not hear, or heard as no words (`clips/hear.py`)
  ['no-transcript', 'clips.why.no-transcript'],
  ['no-file', 'clips.why.no-file'],
  // a file Google hands over (`handover.py`, `far_archive.py`)
  ['no-address', 'clips.why.google-gone'],
  ['bad-address', 'clips.why.google-gone'],
  ['address-refused', 'clips.why.google-gone'],
  ['redirected', 'clips.why.google-gone'],
  ['not-a-range', 'clips.why.google-gone'],
  ['line-broke', 'clips.why.google-line'],
  ['fetch-slow', 'clips.why.google-slow'],
  ['bad-entry', 'clips.why.google-damaged'],
  ['bad-data', 'clips.why.google-damaged'],
  ['wrong-size', 'clips.why.google-damaged'],
  ['wrong-crc', 'clips.why.google-damaged'],
  ['no-room', 'clips.why.no-room'],
  ['disk-failed', 'clips.why.disk-failed'],
  // its run was over first, so nobody is told it
  ['ended', 'clips.why.abandoned'],
  ['file-late', 'clips.why.file-late'],
  ['download-failed', 'clips.why.download-failed'],
  ['yt-dlp-timeout', 'clips.why.download-slow'],
  ['yt-dlp-missing', 'clips.why.tool-missing'],
  ['ffmpeg-missing', 'clips.why.tool-missing'],
  ['opencv-missing', 'clips.why.tool-missing'],
  ['no-face-model', 'clips.why.tool-missing'],
  ['no-moments', 'clips.why.no-moments'],
  ['no-words', 'clips.why.no-words'],
  ['no-clock', 'clips.why.no-clock'],
  ['no-picture', 'clips.why.no-picture'],
  ['no-frame-rate', 'clips.why.no-picture'],
  ['proxy-unreadable', 'clips.why.no-picture'],
  ['no-presenter', 'clips.why.no-presenter'],
  ['nothing-kept', 'clips.why.nothing-kept'],
  ['ffmpeg-timeout', 'clips.why.render-slow'],
  ['ffmpeg-stopped', 'clips.why.render-stopped'],
  ['no-sound', 'clips.why.no-sound'],
  ['black-picture', 'clips.why.black-picture'],
  ['frozen-picture', 'clips.why.frozen-picture'],
  ['loudness-off', 'clips.why.loudness-off'],
  ['voice-not-cleaned', 'clips.why.voice-not-cleaned'],
  ['voice-off', 'clips.why.voice-off'],
  ['interrupted', 'clips.why.interrupted'],
  // a stepped run (ADR-163) whose workflow failed, or never asked for its next stage
  ['abandoned', 'clips.why.abandoned'],
  ['no-clips', 'clips.why.no-clips'],
  // a burn of a run's hook lines (`kinds/hooks.py`, ADR-141 #3, ADR-152); `not-stories` is a service older than
  // 0.7.0 asked to burn a clips run's lines
  ['not-stories', 'clips.why.not-stories'],
  ['unknown-format', 'clips.why.unknown-format'],
  ['source-gone', 'clips.why.source-gone'],
  ['bad-lines', 'clips.why.bad-lines'],
  ['unexpected', 'clips.why.unexpected'],
  ['unknown-layout', 'clips.why.unexpected'],
]);

/** A plain word in a sentence; one this build does not know is shown as it came, set apart from the sentence. */
export function plainWords(t: Translator, word: string): string {
  const key = PLAIN_WORDS.get(word);
  // isolated: a word from outside never runs into the sentence's direction, nor reads as a message key
  return key ? t(key) : t('clips.why.other', { word: isolate(word) });
}

/** A stage's name by its id, or null for one this build cannot name (`lib/progress/words.ts`). */
export function stageNamed(t: Translator, id: string): string | null {
  return stageName(t, { id, expected: 0, state: 'failed' });
}

/** "<stage>: <word>", as the media service ends a failed run (`runs.py`); either part may be missing. */
export function failureOf(error: string | null): { readonly stage: string | null; readonly word: string | null } {
  const text = error ?? '';
  const at = text.indexOf(': ');
  const stage = at < 0 ? '' : text.slice(0, at).trim();
  const word = (at < 0 ? text : text.slice(at + 2)).trim();
  return { stage: stage || null, word: word || null };
}

/* ── a run's stages, as its details draw them ───────────────────────────── */

export type RunStep = { readonly id: string; readonly state: StageState };

/**
 * The stages of one run and how each stands: as its report says when it kept one; otherwise from how it ended.
 * A run that succeeded went through all of them; one that failed stopped at the stage its error names, after
 * every stage before it, since they run in order. Nothing else is inferred: a run that waits, works or failed
 * without naming a known stage shows none begun.
 */
export function runSteps(status: WorkflowRun['status'], progress: RunProgress | null, error: string | null): RunStep[] {
  if (progress && progress.stages.length > 0) return progress.stages.map((stage) => ({ id: stage.id, state: stage.state }));
  if (status === 'succeeded') return CLIPS_STAGES.map((id) => ({ id, state: 'done' }));
  const stopped = status === 'failed' ? failureOf(error).stage : null;
  const at = stopped === null ? -1 : CLIPS_STAGES.findIndex((id) => id === stopped);
  return CLIPS_STAGES.map((id, i) => ({ id, state: at < 0 || i > at ? 'pending' : i < at ? 'done' : 'failed' }));
}

/* ── a run that waits for its video's file ──────────────────────────────── */

/**
 * Whether a run may still need its video's file, from what the page holds of it: one that waits or works, was asked
 * for on a file or on an owner's video (`owner` beside `file`: the older window kept no file), and whose server holds
 * it neither already (`ready`) nor since (`fileWhole`). One that works, only while its first stage, receiving the file,
 * has not begun. A waiting run is not told apart by its stages alone.
 */
export function mayNeedFile(run: WorkflowRun): boolean {
  if (run.status !== 'queued' && run.status !== 'running') return false;
  const request = run.request;
  if (!request || !(request.file || request.owner) || request.ready === true || request.fromGoogle === true || request.fileWhole === true) return false;
  return run.status === 'queued' || isBeforeItsFile(run);
}

/** Whether a run at work has yet to be let at its file. */
function isBeforeItsFile(run: WorkflowRun): boolean {
  const first = run.progress?.stages[0];
  return first?.id === 'receive' && first.state === 'pending';
}

/**
 * The word for how a run stands, wherever its status is printed. While a run waits or works, this tab's upload says
 * more than the run does: a file on its way is uploading, and once it is in the run is never said to wait for it.
 */
export function statusKey(run: WorkflowRun, upload?: 'sending' | 'stopped' | 'done'): MessageKey {
  if (run.status !== 'queued' && run.status !== 'running') return `runs.status.${run.status}`;
  if (upload === 'sending') return 'runs.status.uploading';
  if (upload === 'done') return `runs.status.${run.status}`;
  if (run.status !== 'running') return `runs.status.${run.status}`;
  if (run.request?.fromGoogle && isBeforeItsFile(run)) return 'runs.status.fromGoogle';
  return mayNeedFile(run) ? 'runs.status.waitingFile' : 'runs.status.running';
}

/** Whether a run works on nothing yet because its file is not in, as its status says. */
export function waitsForFile(run: Parameters<typeof statusKey>[0], upload?: Parameters<typeof statusKey>[1]): boolean {
  const key = statusKey(run, upload);
  return key === 'runs.status.uploading' || key === 'runs.status.waitingFile';
}

/**
 * Whether nothing can be made of a run yet because its file is not in: it is on its way from this tab, or the run may
 * still need it. Wider than `waitsForFile`, which is about the run's own line, where one that waits its turn says that:
 * a count of what is at work takes neither.
 */
export function lacksItsFile(run: WorkflowRun, upload?: 'sending' | 'stopped' | 'done'): boolean {
  return upload !== 'done' && (upload === 'sending' || mayNeedFile(run));
}

/* ── where the browser finds a finished clip ────────────────────────────── */

/** The numbers the clips route serves (`clip-1` to `clip-9`). */
export function isClipNumber(n: number): boolean {
  return Number.isInteger(n) && n >= 1 && n <= 9;
}

export type ClipFiles = { readonly poster: string; readonly watch: string; readonly download: string; readonly preview: string };

/**
 * What a run's gallery calls what it made, by what the server made and not only by what was asked: a stories run's
 * stories are stories, published as stories; what a server older than stories made of a stories run is clips, named
 * so, with a note that says why, and none of them is offered to publish, since a stories run publishes stories alone
 * (ADR-141, `BUG-43`: eight stories asked, two clips of a minute and more made, and both were named stories).
 */
export function galleryOf(format: RunFormat, madeAsAsked: boolean): { readonly stories: boolean; readonly publishable: boolean; readonly cameAsClips: boolean } {
  const asked = format === 'stories';
  return { stories: asked && madeAsAsked, publishable: !asked || madeAsAsked, cameAsClips: asked && !madeAsAsked };
}

/**
 * A finished clip's poster, the clip itself, the clip as a download, and its small copy, the one the page plays
 * (`app/api/clips/[run]/[name]`). Only a clip whose run kept a small copy has one to ask for (`Clip.preview`).
 * `version` names the burn of hook lines whose files the route now serves under the same names (ADR-141 #3, ADR-152): it
 * changes every address, so a browser never shows a copy it kept from before; the route reads nothing of it.
 */
export function clipFiles(runId: string, n: number, version: string | null = null): ClipFiles {
  const base = `/api/clips/${encodeURIComponent(runId)}/clip-${n}`;
  const at = (suffix: string, ...more: string[]): string => {
    const query = [version ? `v=${encodeURIComponent(version)}` : '', ...more].filter(Boolean).join('&');
    return `${base}${suffix}${query ? `?${query}` : ''}`;
  };
  return { poster: at('.jpg'), watch: at('.mp4'), download: at('.mp4', 'download=1'), preview: at('-preview.mp4') };
}

/**
 * The accounts ticked when a clip's publish window opens: the ones the run's clips were meant for (chosen in
 * the run's choices, ADR-114 #9) among the accounts that can take this clip; every account that can, for a run
 * that named none. Ticked is only a start: the person publishes, and unticks what they do not want.
 */
export function tickedAtOpen(usable: readonly string[], meant: readonly string[]): string[] {
  return meant.length === 0 ? [...usable] : usable.filter((id) => meant.includes(id));
}

/**
 * The accounts that do not hold this clip yet. One that holds it would answer "already", so it is not ticked again:
 * a draft the timeline sent in part opens on what still waits for its owner (BUG-49).
 */
export function notHolding(usable: readonly string[], publications: readonly { readonly accountId: string; readonly status: PublicationStatus }[]): string[] {
  const holding = new Set(publications.filter((publication) => holdsClip(publication.status)).map((publication) => publication.accountId));
  return usable.filter((id) => !holding.has(id));
}

/**
 * Where the browser finds the picture of a run's video (`app/api/clips/[run]/picture`): asked of the control
 * plane by the run, which reads the video's public picture itself, so a page never talks to the video's
 * platform and never names a video of its own choosing.
 */
export function videoPicture(runId: string): string {
  return `/api/clips/${encodeURIComponent(runId)}/picture`;
}
