import 'server-only';

import { z } from 'zod';

import { errorDetail, requestEngine } from '@/lib/engines/http';
import { MAX_LIST_ITEMS } from '@/lib/engines/limits';
import { engineFail, engineOk, type EngineCredentials, type EngineError, type EngineResult } from '@/lib/engines/port';
import { readCappedText } from '@/lib/net/capped-body';
import { resilientFetch } from '@/lib/net/resilient-fetch';
import type { ProgressReport } from '@/lib/progress/model';
import { progressReportSchema } from '@/lib/progress/schema';
import { oneLine } from '@/lib/text';

import { youtubeVideoId } from './link';
import { mintRunToken } from './run-key';

/**
 * ── What the control plane asks the engine for this template ────────────────
 *
 * Four calls, and nothing else of the engine is touched:
 *   · `setRunKey` writes the run key into the engine's credential, through n8n's
 *     public API with the connection's API key — the one call that carries a key;
 *   · `askToStart`, `askAboutRun` and `askForClip` knock on the template's three
 *     doors (webhooks of the two workflows in this folder) with a token that
 *     expires in a minute (`run-key.ts`). The engine keeps a webhook's request
 *     headers in its database, so no key ever goes to a door, the API key least.
 *
 * The media service beside the engine publishes no port: these doors are the
 * only way to it. Every remote condition is a value (`EngineResult`), never a
 * throw, and an answer stays `unknown` until a schema with a ceiling on each of
 * its lists accepts it (`lib/engines/limits.ts`). A clip is never held here: its
 * bytes go from the engine's answer to the person's as a stream.
 */

/** The engine credential that checks every door's token: both workflow documents name it. */
export const RUN_KEY_CREDENTIAL_ID = 'uwuRunKey0000001';
/** The run workflow as `addons/media/install/install.sh` imports it: its id on the engine, and its name. */
export const RUN_WORKFLOW_ID = 'uwuContentRepost';
export const RUN_WORKFLOW_NAME = 'Content repost';

const START_PATH = '/webhook/uwu/content-repost';
const RUN_PATH = '/webhook/uwu/content-repost/run';
const CLIP_PATH = '/webhook/uwu/content-repost/clip';

/** What each door's token says it is for. The engine checks the signature and the time; this is for its log's reader. */
const PURPOSE = { start: 'run', view: 'view', clip: 'clip' } as const;

/** The address a run is started for: built here from the video's id, never from the text someone pasted. */
const WATCH_LINK = 'https://www.youtube.com/watch?v=';

/** A run id as the media service takes one (`addons/media/uwu_media/runs.py`, `RUN_ID`): the engine's execution id. */
const RUN_ID = /^[A-Za-z0-9_-]{1,64}$/;

/** What a run may hand out, and what each is (`runs.py` `OUT_FILE`, `api.py` `FILE_TYPES`). */
const CLIP_FILE = /^clip-[1-9]\.(mp4|jpg)$/;
const CLIP_TYPES = { mp4: 'video/mp4', jpg: 'image/jpeg' } as const;
export type ClipType = (typeof CLIP_TYPES)[keyof typeof CLIP_TYPES];

/** The largest clip passed on. A finished clip is tens of megabytes; an answer past this is not a clip. */
export const MAX_CLIP_BYTES = 200 * 1024 * 1024;
/** How long the engine may take to begin its answer with a clip; the bytes that follow stream for as long as they take. */
const CLIP_ANSWER_TIMEOUT_MS = 60_000;
/** How much of a refusal's body is read for its one line. */
const REFUSAL_BODY_BYTES = 64 * 1024;

/** A word the media service says of a clip: a stage, a check, a reason it was dropped. */
const WORD_MAX = 64;
const ERROR_MAX = 2000;

export const CLIPS_STATUSES = ['queued', 'running', 'succeeded', 'failed'] as const;
export type ClipsStatus = (typeof CLIPS_STATUSES)[number];

/** Where the template's doors are, and the key a token for them is signed with. The key itself is never sent. */
export type Door = { readonly baseUrl: string; readonly runKey: string };

/** A finished clip as the run reports it: never its file's name, its path, or a word of the video. */
export type ClipFacts = { readonly n: number; readonly seconds: number | null; readonly bytes: number; readonly checks: readonly string[] };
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
};

/** A clip's bytes as the engine streams them, and their length when it said it. */
export type ClipFile = { readonly body: ReadableStream<Uint8Array>; readonly length: number | null };

export function isRunId(value: unknown): value is string {
  return typeof value === 'string' && RUN_ID.test(value);
}

/** What a clip's file name is, or null for any name a run does not hand out. */
export function clipTypeOf(name: string): ClipType | null {
  const found = CLIP_FILE.exec(name);
  return found ? CLIP_TYPES[found[1] === 'mp4' ? 'mp4' : 'jpg'] : null;
}

const startAnswer = z.object({
  runId: z
    .union([z.string(), z.number()])
    .transform((id) => String(id))
    .pipe(z.string().regex(RUN_ID)),
});

const word = z.string().max(WORD_MAX);
const clipFacts = z.object({
  n: z.number().int().min(1).max(9),
  seconds: z.number().min(0).nullable(),
  bytes: z.number().int().min(0),
  checks: z.array(word).max(MAX_LIST_ITEMS),
});
const droppedClip = z.object({ n: z.number().int().min(1).max(9), stage: word.nullable(), why: word.nullable() });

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
    result: z
      .object({ clips: z.array(clipFacts).max(MAX_LIST_ITEMS).optional(), dropped: z.array(droppedClip).max(MAX_LIST_ITEMS).optional() })
      .nullish(),
  })
  .transform(
    (view): RunView => ({
      status: view.status,
      finishedAt: view.finishedAt ?? null,
      error: view.error ?? null,
      progress: view.progress ?? null,
      clips: view.result?.clips ?? [],
      dropped: view.result?.dropped ?? [],
    }),
  );

const NOT_HTTP: EngineError = { kind: 'malformed', detail: 'The engine address is not an http(s) origin.' };

/** `path` on the engine's own address, kept with the path n8n may be served under (as the adapter builds its API URLs). */
function engineUrl(baseUrl: string, path: string): string | null {
  let origin: URL;
  try {
    origin = new URL(baseUrl);
  } catch {
    return null;
  }
  if (origin.protocol !== 'https:' && origin.protocol !== 'http:') return null;
  return `${origin.href.replace(/\/+$/, '')}${path}`;
}

async function bearer(door: Door, purpose: string): Promise<Record<string, string>> {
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
    },
    z.unknown(),
  );
  return res.ok ? engineOk(undefined) : res;
}

/** Start a clips run of one YouTube video. The engine is sent the video's own address, never what was pasted. */
export async function askToStart(door: Door, videoId: string): Promise<EngineResult<{ runId: string }>> {
  const link = `${WATCH_LINK}${videoId}`;
  // the id read back out of the address it makes: an id that is not one cannot be sent
  if (youtubeVideoId(link) !== videoId) return engineFail({ kind: 'malformed', detail: 'Not a YouTube video id.' });
  const url = engineUrl(door.baseUrl, START_PATH);
  if (!url) return engineFail(NOT_HTTP);
  return requestEngine({ url, method: 'POST', headers: await bearer(door, PURPOSE.start), body: { kind: 'clips', input: { link } } }, startAnswer);
}

/** Where a run is now, and once it has ended, its clips. */
export async function askAboutRun(door: Door, runId: string): Promise<EngineResult<RunView>> {
  if (!isRunId(runId)) return engineFail({ kind: 'malformed', detail: 'Not a run id the engine gives.' });
  const url = engineUrl(door.baseUrl, RUN_PATH);
  if (!url) return engineFail(NOT_HTTP);
  return requestEngine({ url, method: 'POST', headers: await bearer(door, PURPOSE.view), body: { runId } }, runView);
}

/**
 * One file an ended run made, streamed: `clip-<n>.mp4` or its poster `clip-<n>.jpg`. Refused when the engine
 * names another kind of file, or a length past `MAX_CLIP_BYTES`; when it names no length, the stream itself
 * stops past it. No redirect is followed, and the engine has a minute to begin its answer.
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
    return engineFail({ kind: 'unreachable', detail: error instanceof Error ? oneLine(error.message) : 'fetch failed' });
  } finally {
    clearTimeout(timer);
  }
}

/** A refusal as `requestEngine` reports one: 401 and 403 by name, any other status (a redirect too) with its line. */
async function refusalOf(res: Response): Promise<EngineError> {
  const read = await readCappedText(res, REFUSAL_BODY_BYTES);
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
  // a declared length is held by the transport; without one, the stream is counted on its way through
  return engineOk({ body: length === null ? capped(res.body, MAX_CLIP_BYTES) : res.body, length });
}

/** `body`, stopped with an error the moment more than `maxBytes` has passed through it. */
function capped(body: ReadableStream<Uint8Array>, maxBytes: number): ReadableStream<Uint8Array> {
  let seen = 0;
  return body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        seen += chunk.byteLength;
        if (seen > maxBytes) controller.error(new Error(`The engine sent more than ${maxBytes} bytes for one clip.`));
        else controller.enqueue(chunk);
      },
    }),
  );
}
