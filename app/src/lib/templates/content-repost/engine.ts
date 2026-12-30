import 'server-only';

import { z } from 'zod';

import { errorDetail, noAnswer, requestEngine } from '@/lib/engines/http';
import { MAX_LIST_ITEMS } from '@/lib/engines/limits';
import type { ModelHandoff } from '@/lib/engine-model/pass';
import { engineFail, engineOk, tookNothing, type EngineCredentials, type EngineError, type EngineResult } from '@/lib/engines/port';
import { readCappedText } from '@/lib/net/capped-body';
import { resilientFetch } from '@/lib/net/resilient-fetch';
import type { ProgressReport } from '@/lib/progress/model';
import { progressReportSchema } from '@/lib/progress/schema';
import type { OwnerRecord } from '@/lib/youtube/ownership';

import { CLIP_NUMBER_PATTERN, CLIPS_PER_RUN_MAX } from './limits';
import { youtubeVideoId } from './link';
import type { ClipsQuality } from './quality';
import { mintRunToken } from './run-key';
import type { StartKey } from './start-key';
import { RUN_FORMATS, type RunFormat, type StoryStyle } from './stories';

/**
 * ── What the control plane asks the engine for this template ────────────────
 *
 * Six calls, and nothing else of the engine is touched:
 *   · `hasRunWorkflow` asks whether the engine holds the run workflow, and
 *     `setRunKey` writes the run key into the engine's credential, both through
 *     n8n's public API with the connection's API key — the only calls that carry a key;
 *   · `askToStart`, `askAboutRun`, `askForClip` and `askToCancel` knock on the template's
 *     doors (webhooks of the one workflow in this folder, ADR-163) with a token that
 *     expires in a minute (`run-key.ts`). The engine keeps a webhook's request
 *     headers in its database, so no key ever goes to a door, the API key least.
 *
 * The media service beside the engine publishes no port: these doors are the
 * only way to it. Every remote condition is a value (`EngineResult`), never a
 * throw, and an answer stays `unknown` until a schema with a ceiling on each of
 * its lists accepts it (`lib/engines/limits.ts`). A clip is never held here: its
 * bytes go from the engine's answer to the person's as a stream, and the engine
 * is timed while it is waited on (`guarded`).
 */

/** The engine credential that checks every door's token: the workflow document names it on each door. */
export const RUN_KEY_CREDENTIAL_ID = 'uwuRunKey0000001';
/**
 * The run workflow as `addons/media/install/install.sh` imports it: its id on the engine, kept from before it held
 * every stage (an engine is checked by this id), and its name, as n8n shows it: the owner's word of 2026-12-15,
 * while the dashboard still calls the template Long to Shorts.
 */
export const RUN_WORKFLOW_ID = 'uwuContentRepost';
export const RUN_WORKFLOW_NAME = 'Long-To-Shorts-Workflow';

const START_PATH = '/webhook/uwu/content-repost';
const RUN_PATH = '/webhook/uwu/content-repost/run';
const CLIP_PATH = '/webhook/uwu/content-repost/clip';
const CANCEL_PATH = '/webhook/uwu/content-repost/cancel';

/** What each door's token says it is for. The engine checks the signature and the time; this is for its log's reader. */
const PURPOSE = { start: 'run', view: 'view', clip: 'clip', cancel: 'cancel' } as const;

/** The address a run is started for: built here from the video's id, never from the text someone pasted. */
const WATCH_LINK = 'https://www.youtube.com/watch?v=';

/** A run id as the media service takes one (`addons/media/uwu_media/runs.py`, `RUN_ID`): the engine's execution id. */
const RUN_ID = /^[A-Za-z0-9_-]{1,64}$/;

/**
 * What a run may hand out, and what each is (`runs.py` `OUT_FILE`, `api.py` `FILE_TYPES`): a clip, its poster,
 * the clip's small copy, the one a page plays (`clip-<n>-preview.mp4`), and its thumbnail, when its workflow
 * made one (`clip-<n>-thumb.jpg`, ADR-167).
 */
const CLIP_FILE = new RegExp(`^clip-${CLIP_NUMBER_PATTERN}(?:\\.(mp4|jpg)|-preview\\.(mp4)|-thumb\\.(jpg))$`);
const CLIP_TYPES = { mp4: 'video/mp4', jpg: 'image/jpeg' } as const;
export type ClipType = (typeof CLIP_TYPES)[keyof typeof CLIP_TYPES];

/** The run workflow on n8n's public API, by the id the add-on imports it under. */
const RUN_WORKFLOW_PATH = `/api/v1/workflows/${RUN_WORKFLOW_ID}`;
const NOT_FOUND = 404;
/** The media service's answer to a start whose key already began a run (`api.py` `REFUSALS`, `already-started`). */
const ALREADY_STARTED = 409;
const ALREADY_ENDED = 409;
const BAD_REQUEST = 400;

/** The largest clip passed on. A finished clip is tens of megabytes; an answer past this is not a clip. */
export const MAX_CLIP_BYTES = 200 * 1024 * 1024;
/** How long the engine may take to begin its answer with a clip; the bytes that follow stream for as long as they take. */
const CLIP_ANSWER_TIMEOUT_MS = 60_000;
/** How long the engine may keep a read of a clip's bytes waiting: a clip may take minutes, but never a minute of silence. */
const CLIP_QUIET_MS = 60_000;
/** How much of a refusal's body is read for its one line, and how long it may take in all. */
const REFUSAL_BODY_BYTES = 64 * 1024;
const REFUSAL_READ_MS = 10_000;

/** A word the media service says of a clip: a stage, a check, a reason it was dropped. */
const WORD_MAX = 64;
const ERROR_MAX = 2000;

export const CLIPS_STATUSES = ['queued', 'running', 'succeeded', 'failed', 'cancelled'] as const;
export type ClipsStatus = (typeof CLIPS_STATUSES)[number];

/** Where the template's doors are, and the key a token for them is signed with. The key itself is never sent. */
export type Door = { readonly baseUrl: string; readonly runKey: string };

/**
 * A finished clip as the run reports it: never its file's name, its path, or a word of the video. `preview`
 * says the run kept a small copy of it to watch; a run of an older media service kept none.
 */
export type ClipFacts = {
  readonly n: number;
  readonly seconds: number | null;
  readonly bytes: number;
  readonly checks: readonly string[];
  readonly preview: boolean;
  /** its hook line was drawn in its own render (ADR-166), so no second line is burned over it */
  readonly hooked?: true;
};
/** A clip that did not make it, the stage it stopped in, and the plain word for why. */
export type DroppedClip = { readonly n: number; readonly stage: string | null; readonly why: string | null };

/** Where a run is, as the media service tells it through the engine. */
export type RunView = {
  readonly status: ClipsStatus;
  readonly finishedAt: string | null;
  /** `<stage>: <plain-word>` when the run failed */
  readonly error: string | null;
  /** the whole state of its stages (ADR-098), or null when it sent none this build can read */
  readonly progress: ProgressReport | null;
  readonly clips: readonly ClipFacts[];
  readonly dropped: readonly DroppedClip[];
  /** what a finished run says it made (`kinds/clips.py` `_result`): absent while it works, and from a service older than stories */
  readonly format?: RunFormat;
  /** a person asked for the run to stop, and its server is stopping it; absent once it has ended */
  readonly stopping?: true;
};

/** A clip's bytes as the engine streams them, and their length when it said it. */
export type ClipFile = { readonly body: ReadableStream<Uint8Array>; readonly length: number | null };

export function isRunId(value: unknown): value is string {
  return typeof value === 'string' && RUN_ID.test(value);
}

/** What a clip's file name is, or null for any name a run does not hand out. */
export function clipTypeOf(name: string): ClipType | null {
  const found = CLIP_FILE.exec(name);
  if (!found) return null;
  return CLIP_TYPES[(found[1] ?? found[2] ?? found[3]) === 'jpg' ? 'jpg' : 'mp4'];
}

/** The name of a clip's small copy, as the media service keeps it beside the clip (`kinds/clips.py`, `_inspect`). */
const previewName = (n: number): string => `clip-${n}-preview.mp4`;

const startAnswer = z.object({
  runId: z
    .union([z.string(), z.number()])
    .transform((id) => String(id))
    .pipe(z.string().regex(RUN_ID)),
});

const word = z.string().max(WORD_MAX);
const clipFacts = z.object({
  n: z.number().int().min(1).max(CLIPS_PER_RUN_MAX),
  seconds: z.number().min(0).nullable(),
  bytes: z.number().int().min(0),
  checks: z.array(word).max(MAX_LIST_ITEMS),
  // the small copy's file name, read only to learn whether the run kept this clip's own
  preview: word.nullish(),
  // true when its render drew the hook line its workflow handed it (media 0.12.0)
  hook: z.boolean().nullish(),
});
const droppedClip = z.object({ n: z.number().int().min(1).max(CLIPS_PER_RUN_MAX), stage: word.nullable(), why: word.nullable() });

/**
 * The run as `addons/media/uwu_media/runs.py` `view()` writes it, its `result` empty until the run ends
 * (`kinds/clips.py` `_result`). Only what the page shows is kept: a clip's file name, poster, and the times
 * it was cut at are dropped as the body is parsed. Progress is decoration: one this build cannot read is no
 * progress, never a failed answer.
 */
const runView = z
  .object({
    status: z.enum(CLIPS_STATUSES),
    finishedAt: z.iso.datetime({ offset: true }).nullish(),
    error: z.string().max(ERROR_MAX).nullish(),
    progress: progressReportSchema.nullish().catch(null),
    stopping: z.literal(true).optional().catch(undefined),
    result: z
      .object({
        // a word this build does not know is no word: the run's clips still read
        format: z.enum(RUN_FORMATS).optional().catch(undefined),
        clips: z.array(clipFacts).max(MAX_LIST_ITEMS).optional(),
        dropped: z.array(droppedClip).max(MAX_LIST_ITEMS).optional(),
      })
      .nullish(),
  })
  .transform(
    (view): RunView => ({
      status: view.status,
      finishedAt: view.finishedAt ?? null,
      error: view.error ?? null,
      progress: view.progress ?? null,
      clips: (view.result?.clips ?? []).map(({ preview, hook, ...clip }) => ({
        ...clip,
        preview: preview === previewName(clip.n),
        ...(hook === true ? { hooked: true as const } : {}),
      })),
      dropped: view.result?.dropped ?? [],
      ...(view.result?.format ? { format: view.result.format } : {}),
      ...(view.stopping ? { stopping: true as const } : {}),
    }),
  );

export const NOT_HTTP: EngineError = { kind: 'malformed', detail: 'The engine address is not an http(s) origin.' };

/** `path` on the engine's own address, kept with the path n8n may be served under (as the adapter builds its API URLs). */
export function engineUrl(baseUrl: string, path: string): string | null {
  let origin: URL;
  try {
    origin = new URL(baseUrl);
  } catch {
    return null;
  }
  if (origin.protocol !== 'https:' && origin.protocol !== 'http:') return null;
  return `${origin.href.replace(/\/+$/, '')}${path}`;
}

export async function bearer(door: Door, purpose: string): Promise<Record<string, string>> {
  return { authorization: `Bearer ${await mintRunToken(door.runKey, purpose)}` };
}

/**
 * Write the run key into the engine's credential, so the doors take the tokens this connection signs. The
 * engine is sent all three fields of a JWT credential (`addons/media/install/install.sh` writes the same).
 */
export async function setRunKey(creds: EngineCredentials, runKey: string): Promise<EngineResult<void>> {
  const url = engineUrl(creds.baseUrl, `/api/v1/credentials/${RUN_KEY_CREDENTIAL_ID}`);
  if (!url) return engineFail(NOT_HTTP);
  const res = await requestEngine(
    {
      url,
      method: 'PATCH',
      headers: { 'X-N8N-API-KEY': creds.apiKey },
      body: { data: { keyType: 'passphrase', secret: runKey, algorithm: 'HS256' } },
      // the same key written twice is written once
      idempotent: true,
    },
    z.unknown(),
  );
  return res.ok ? engineOk(undefined) : res;
}

/**
 * n8n's answer for one workflow, kept no further than its id: the schema drops the rest of the document (its
 * steps and their parameters) as it is read, so none of it is kept or sent on.
 */
const runWorkflowAnswer = z.object({ id: z.literal(RUN_WORKFLOW_ID) });

/**
 * Whether the engine holds the run workflow: the template works only on a server where the media add-on is
 * installed, and its install imports this workflow with the service (`addons/media/install/install.sh`). Asked
 * of n8n's public API with the connection's API key. An engine without it (404) is an answer, never a failure.
 *
 * `excludePinnedData`: sample data someone pinned to a step is the customer's data, and stays on their engine
 * (as `lib/n8n/adapter.ts` `getWorkflow` asks). An n8n older than that parameter refuses a query it does not
 * know with a 400 and is asked once more without it.
 */
export async function hasRunWorkflow(creds: EngineCredentials): Promise<EngineResult<boolean>> {
  const url = engineUrl(creds.baseUrl, RUN_WORKFLOW_PATH);
  if (!url) return engineFail(NOT_HTTP);
  const headers = { 'X-N8N-API-KEY': creds.apiKey };
  let res = await requestEngine({ url: `${url}?excludePinnedData=true`, headers }, runWorkflowAnswer);
  if (!res.ok && res.error.kind === 'rejected' && res.error.status === BAD_REQUEST) {
    res = await requestEngine({ url, headers }, runWorkflowAnswer);
  }
  if (res.ok) return engineOk(true);
  return res.error.kind === 'rejected' && res.error.status === NOT_FOUND ? engineOk(false) : res;
}

/**
 * What a run is told beside its video: which picture to fetch (`quality.ts`), how many clips to make and how long
 * they last at least (`options.ts`; none for the service's own clips), or for a stories run (`stories.ts`) how many
 * stories and in which style.
 */
export type StartChoices =
  | { readonly quality: ClipsQuality; readonly count: number; readonly format?: 'clips'; readonly seconds?: number }
  | { readonly quality: ClipsQuality; readonly count: number; readonly format: 'stories'; readonly style: StoryStyle };

/**
 * What a start hands its run beside the choices: the model's gateway (ADR-166), what YouTube said of the file, and
 * the video whose file the server holds already, so none is sent for it; or that Google hands its file over (`fromGoogle`),
 * which the media service then asks the gateway for with the model's own pass.
 */
export type StartHandoff = { readonly model?: ModelHandoff; readonly owner?: OwnerRecord; readonly ready?: string; readonly fromGoogle?: true };

/**
 * Start a run of one YouTube video. The engine is sent the video's own address, never what was pasted, and the
 * choices in the media service's own words; its workflow hands the whole `input` on, and a service that does
 * not know a word works as it always did. So a clips run is told only what it was told before stories existed,
 * and a stories run that reaches an older service comes back saying it made clips (`RunView.format`).
 *
 * A run handed the model's gateway (ADR-166) carries it beside its input, never inside it: the workflow reads it
 * for its own hook nodes, and the media service is never told of it. A workflow older than its hook nodes ignores it.
 *
 * A run on its owner's file (ADR-173) is told so (`source`), with the two numbers YouTube gave of that file and
 * nothing else of the record: the file that comes in is held to them (`clips/verify.py`). Only such a run is told
 * the video whose file is on the server already (`ready`), or where its media service asks for the file Google hands over
 * (`export`: the gateway and the pass, never the file's own address, since the engine keeps what a start held).
 */
export async function askToStart(
  door: Door,
  key: StartKey,
  videoId: string,
  choices: StartChoices,
  handoff: StartHandoff = {},
): Promise<EngineResult<{ runId: string }>> {
  const link = `${WATCH_LINK}${videoId}`;
  // the id read back out of the address it makes: an id that is not one cannot be sent
  if (youtubeVideoId(link) !== videoId) return engineFail({ kind: 'malformed', detail: 'Not a YouTube video id.' });
  const { quality, count } = choices;
  const chosen =
    choices.format === 'stories'
      ? { link, quality, count, format: 'stories', style: choices.style }
      : { link, quality, count, ...(choices.seconds !== undefined ? { seconds: choices.seconds } : {}) };
  const { model, owner, ready, fromGoogle } = handoff;
  const input = owner
    ? {
        ...chosen,
        source: 'owner-file',
        owner: { fileSizeBytes: owner.fileSizeBytes, durationMs: owner.durationMs },
        ...(ready ? { ready } : {}),
        ...(fromGoogle && model ? { export: { url: model.url, pass: model.pass } } : {}),
      }
    : chosen;
  return sendStart(door, key, { kind: 'clips', input, ...(model ? { model: { url: model.url, pass: model.pass } } : {}) });
}

/**
 * One clip's line as the media service's hooks run takes it (`kinds/hooks.py`): an empty `hook` is the plain line.
 * `seconds`, the clip's length as its run reported it, only sizes the run's plan; a service older than 0.7.0
 * ignores it.
 */
export type BurnLine = { readonly n: number; readonly hook: string; readonly destination: string; readonly seconds?: number | null };

/**
 * Start a hooks run (ADR-141 #3, ADR-152): the clips or stories of the run `ofRunId` again, each with its line
 * burned in. Sent through the start door as the run it burns was: the run workflow hands a request's kind and input
 * on as they came, so no step of it changes for this kind. Its answer is the new run's own id; its clips are asked
 * about and fetched by that id, under the names its source hands out.
 */
export async function askToBurn(door: Door, key: StartKey, ofRunId: string, lines: readonly BurnLine[]): Promise<EngineResult<{ runId: string }>> {
  if (!isRunId(ofRunId) || lines.length === 0) return engineFail({ kind: 'malformed', detail: 'Not a run and its lines to burn.' });
  // a length is sent only when the run reported one: a guess would mislead the plan more than none
  const input = {
    of: ofRunId,
    lines: lines.map(({ n, hook, destination, seconds }) => (typeof seconds === 'number' && seconds > 0 ? { n, hook, destination, seconds } : { n, hook, destination })),
  };
  return sendStart(door, key, { kind: 'hooks', input });
}

/** What the start door takes: a run's kind and its input, and beside them the model's gateway. */
type StartBody = { readonly kind: 'clips' | 'hooks'; readonly input: object; readonly model?: ModelHandoff };

const hasStatus = (error: EngineError, status: number): boolean => error.kind === 'rejected' && error.status === status;

/**
 * Send one start under its key, once (ADR-202). A start with no answer may have begun its run all the same, and one
 * refused as already started has: then the run door is asked for the key's run, and that run is the answer. A service
 * older than keys (before 0.18.0) knows no run by one, so there a start is what its door said of it, as it always was.
 */
async function sendStart(door: Door, key: StartKey, { input, ...rest }: StartBody): Promise<EngineResult<{ runId: string }>> {
  const url = engineUrl(door.baseUrl, START_PATH);
  if (!url) return engineFail(NOT_HTTP);
  const body = { ...rest, input: { ...input, start: key } };
  const sent = await requestEngine({ url, method: 'POST', headers: await bearer(door, PURPOSE.start), body }, startAnswer);
  if (sent.ok) return sent;
  const isBegun = hasStatus(sent.error, ALREADY_STARTED);
  if (tookNothing(sent.error) && !isBegun) return sent;

  const begun = await askByKey(door, key);
  if (begun.ok) return begun;
  // the run is there and could not be asked about: that failure passes, the refusal of a second start never would
  return isBegun && !hasStatus(begun.error, NOT_FOUND) ? begun : sent;
}

/** The run a key began, by the run door: the media service answers for a key as it does for its run's own id. */
async function askByKey(door: Door, key: StartKey): Promise<EngineResult<{ runId: string }>> {
  const url = engineUrl(door.baseUrl, RUN_PATH);
  if (!url) return engineFail(NOT_HTTP);
  return requestEngine({ url, method: 'POST', headers: await bearer(door, PURPOSE.view), body: { runId: key }, idempotent: true }, startAnswer);
}

/** Where a run is now, and once it has ended, its clips. */
export async function askAboutRun(door: Door, runId: string): Promise<EngineResult<RunView>> {
  if (!isRunId(runId)) return engineFail({ kind: 'malformed', detail: 'Not a run id the engine gives.' });
  const url = engineUrl(door.baseUrl, RUN_PATH);
  if (!url) return engineFail(NOT_HTTP);
  return requestEngine({ url, method: 'POST', headers: await bearer(door, PURPOSE.view), body: { runId }, idempotent: true }, runView);
}

/**
 * What the cancel door answered (ADR-248). `stopping`: the media service stops the run at its next step, and the
 * run's own state says when it has. `cancelled`: it had not begun, and is over. `ended`: it had ended by itself, so
 * there was nothing to stop. `unknown`: the engine holds no such run. `no-door`: the workflow on that server is from
 * before the door, and has to be updated first.
 */
export type CancelWord = 'stopping' | 'cancelled' | 'ended' | 'unknown' | 'no-door';

const cancelAnswer = z.object({ status: z.enum(['stopping', ...CLIPS_STATUSES]) });
/** The media service's own word for a run it does not hold; n8n's 404 for a door it does not have never says it. */
const RUN_NOT_FOUND = 'not-found';

/** Ask the engine to stop a run. Asking twice is safe: a run that is stopping answers the same again. */
export async function askToCancel(door: Door, runId: string): Promise<EngineResult<CancelWord>> {
  if (!isRunId(runId)) return engineFail({ kind: 'malformed', detail: 'Not a run id the engine gives.' });
  const url = engineUrl(door.baseUrl, CANCEL_PATH);
  if (!url) return engineFail(NOT_HTTP);
  const asked = await requestEngine({ url, method: 'POST', headers: await bearer(door, PURPOSE.cancel), body: { runId }, idempotent: true }, cancelAnswer);
  if (asked.ok) return engineOk(cancelWord(asked.value.status));
  if (hasStatus(asked.error, ALREADY_ENDED)) return engineOk('ended');
  if (!hasStatus(asked.error, NOT_FOUND)) return asked;
  return engineOk('detail' in asked.error && asked.error.detail?.includes(RUN_NOT_FOUND) ? 'unknown' : 'no-door');
}

const cancelWord = (status: z.infer<typeof cancelAnswer>['status']): CancelWord =>
  status === 'stopping' || status === 'cancelled' ? status : 'ended';

/**
 * One file an ended run made, streamed: `clip-<n>.mp4` or its poster `clip-<n>.jpg`. Refused when the engine
 * names another kind of file, or a length past `MAX_CLIP_BYTES`; the stream itself stops past it too. No redirect
 * is followed; the engine has a minute to begin its answer, ten seconds to say why it refuses, and once a clip
 * flows, a minute at most of silence each time it is waited on.
 */
export async function askForClip(door: Door, runId: string, name: string): Promise<EngineResult<ClipFile>> {
  const type = clipTypeOf(name);
  if (!type || !isRunId(runId)) return engineFail({ kind: 'malformed', detail: 'Not a file a run hands out.' });
  const url = engineUrl(door.baseUrl, CLIP_PATH);
  if (!url) return engineFail(NOT_HTTP);

  const headers = { ...(await bearer(door, PURPOSE.clip)), 'content-type': 'application/json', accept: type };
  const answered = await knock(url, headers, JSON.stringify({ runId, name }));
  if (!answered.ok) return answered;
  const res = answered.value;
  if (!res.ok) return engineFail(await refusalOf(res));
  return clipOf(res, type);
}

/** The engine's answer, once it begins; the time limit covers its beginning and is lifted for the bytes that follow. */
async function knock(url: string, headers: Record<string, string>, body: string): Promise<EngineResult<Response>> {
  const limit = new AbortController();
  const timer = setTimeout(() => limit.abort(), CLIP_ANSWER_TIMEOUT_MS);
  try {
    return engineOk(await resilientFetch(url, { method: 'POST', headers, body, redirect: 'manual', signal: limit.signal }));
  } catch (error) {
    if (limit.signal.aborted) return engineFail({ kind: 'unreachable', detail: `The engine did not answer within ${CLIP_ANSWER_TIMEOUT_MS / 1000} s.` });
    return engineFail(noAnswer(error));
  } finally {
    clearTimeout(timer);
  }
}

/**
 * A refusal as `requestEngine` reports one: 401 and 403 by name, any other status (a redirect too) with its line.
 * Its body has ten seconds in all to say why; one that takes longer is left without its line.
 */
async function refusalOf(res: Response): Promise<EngineError> {
  const body = res.body && guarded(res.body, { maxBytes: REFUSAL_BODY_BYTES, quietMs: REFUSAL_READ_MS, totalMs: REFUSAL_READ_MS });
  const read = await readCappedText({ headers: res.headers, body }, REFUSAL_BODY_BYTES);
  const detail = read.ok ? errorDetail(read.text) : '';
  if (res.status === 401) return { kind: 'unauthorized' };
  if (res.status === 403) return { kind: 'forbidden', detail: detail || 'HTTP 403' };
  return { kind: 'rejected', status: res.status, detail };
}

/** A declared length, or null when there is none to trust. */
function declaredLength(header: string | null): number | null {
  const text = header?.trim() ?? '';
  return /^\d{1,15}$/.test(text) ? Number(text) : null;
}

/** The clip in a 2xx answer, after its type and its length have passed. */
async function clipOf(res: Response, type: ClipType): Promise<EngineResult<ClipFile>> {
  const named = res.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase() ?? '';
  const length = declaredLength(res.headers.get('content-length'));
  let refused: string | null = null;
  if (named !== type) refused = `The engine answered ${named || 'with no type'} for a ${type} file.`;
  else if (length !== null && length > MAX_CLIP_BYTES) refused = `The engine answered with a file larger than ${MAX_CLIP_BYTES / (1024 * 1024)} MB.`;
  if (refused !== null || !res.body) {
    await res.body?.cancel().catch(() => undefined);
    return engineFail({ kind: 'malformed', detail: refused ?? 'The engine answered with no file.' });
  }
  // counted on its way through whether or not it declared a length, and timed while it is waited on
  return engineOk({ body: guarded(res.body, { maxBytes: MAX_CLIP_BYTES, quietMs: CLIP_QUIET_MS }), length });
}

/** What may pass through a body the engine streams (`guarded`). */
type BodyLimits = {
  /** the most it may send in all */
  readonly maxBytes: number;
  /** how long one read may wait on it: the longest it may go quiet */
  readonly quietMs: number;
  /** how long it may take in all, when that has a limit too */
  readonly totalMs?: number;
};

const TIMED_OUT = Symbol('timed out');

/** `work`, or `TIMED_OUT` once `ms` has passed without it settling; the timer never outlives the race. */
async function withinMs<T>(work: Promise<T>, ms: number): Promise<T | typeof TIMED_OUT> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<typeof TIMED_OUT>((resolve) => {
    timer = setTimeout(() => resolve(TIMED_OUT), ms);
  });
  try {
    return await Promise.race([work, late]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * `body`, read only as fast as its own reader reads it, and stopped with an error the moment the engine sends
 * more than `maxBytes`, keeps a read waiting longer than `quietMs`, or takes longer than `totalMs` in all. Only a
 * read that waits on the engine is timed, so a reader that takes its time is never taken for an engine gone
 * quiet. The engine's stream is let go of (cancelled) when it is stopped, and when the reader is done with it.
 */
function guarded(body: ReadableStream<Uint8Array>, limits: BodyLimits): ReadableStream<Uint8Array> {
  const source = body.getReader();
  const deadline = limits.totalMs === undefined ? Number.POSITIVE_INFINITY : Date.now() + limits.totalMs;
  let seen = 0;
  let finished = false;
  const stop = (controller: ReadableStreamDefaultController<Uint8Array>, why: string): void => {
    finished = true;
    controller.error(new Error(why));
    source.cancel(why).catch(() => undefined);
  };
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      const left = deadline - Date.now();
      const next = left > 0 ? await withinMs(source.read(), Math.min(limits.quietMs, left)) : TIMED_OUT;
      // cancelled by the reader while it waited: the engine's stream has already been let go of
      if (finished) return;
      if (next === TIMED_OUT) {
        const quiet = left > limits.quietMs;
        stop(controller, quiet ? `The engine sent nothing for ${limits.quietMs / 1000} s.` : `The engine took more than ${(limits.totalMs ?? 0) / 1000} s.`);
        return;
      }
      if (next.done) {
        finished = true;
        controller.close();
        return;
      }
      seen += next.value.byteLength;
      if (seen > limits.maxBytes) stop(controller, `The engine sent more than ${limits.maxBytes} bytes.`);
      else controller.enqueue(next.value);
    },
    cancel(reason) {
      finished = true;
      return source.cancel(reason);
    },
  });
}
