import 'server-only';

import { z } from 'zod';

import { editorFail, editorOk, type EditorResult } from '../port';
import { geminiError, geminiJson, geminiSend, GEMINI_HOST, GEMINI_ORIGIN, type Fetch } from './interactions';

/**
 * ── A clip put where Gemini can hear it, and taken away again (ADR-137) ──────
 *
 * Google's Files API, as its own page gives it (read 2026-11-25): a start request declares the file's length and
 * type and answers with an upload address in a header; the bytes go to that address; the file is ready once its
 * state is `ACTIVE`; Google deletes it by itself after 48 hours. We delete it as soon as the model has answered, so
 * a customer's clip stays with Google for the seconds one answer takes.
 *
 * The upload address comes from Google's answer, so it is checked before a byte goes to it: `https`, on Google's own
 * host. A clip is never sent to a host an answer named without that check.
 */

const UPLOAD_URL = `${GEMINI_ORIGIN}/upload/v1beta/files`;
const FILE_NAME = /^files\/[A-Za-z0-9_-]{1,80}$/;
const START_TIMEOUT_MS = 20_000;
const UPLOAD_TIMEOUT_MS = 120_000;
const STATE_TIMEOUT_MS = 15_000;
/** A short clip is ready in seconds; one that is not ready in this long is given up. */
const READY_WITHIN_MS = 90_000;
const ASK_EVERY_MS = 2_000;

const fileShape = z.object({ name: z.string().regex(FILE_NAME), uri: z.string().max(400), state: z.string().max(40).optional() });
/** The upload answers `{ file }`; asking after a file answers the file itself. */
const fileAnswer = z.union([z.object({ file: fileShape }).transform((body) => body.file), fileShape]);

export type HeardFile = { readonly name: string; readonly uri: string };
export type Wait = (ms: number) => Promise<void>;

/** Whether an address is Google's own API over https: the only place a clip or a key is sent. */
export function isGeminiAddress(address: string): boolean {
  try {
    const url = new URL(address);
    return url.protocol === 'https:' && url.hostname === GEMINI_HOST && url.username === '' && url.password === '';
  } catch {
    return false;
  }
}

/** The clip uploaded and ready to be heard, or why it is not. A file that was made and did not get ready is deleted. */
export async function putClip(fetcher: Fetch, wait: Wait, key: string, bytes: Uint8Array): Promise<EditorResult<HeardFile>> {
  const started = await geminiSend(fetcher, key, {
    url: UPLOAD_URL,
    method: 'POST',
    headers: {
      'x-goog-upload-protocol': 'resumable',
      'x-goog-upload-command': 'start',
      'x-goog-upload-header-content-length': String(bytes.byteLength),
      'x-goog-upload-header-content-type': 'video/mp4',
      'content-type': 'application/json',
    },
    body: JSON.stringify({ file: { display_name: 'clip' } }),
    timeoutMs: START_TIMEOUT_MS,
  });
  if (!started.ok) return started;
  if (!started.value.ok) return editorFail(geminiError(started.value.status, await started.value.text().catch(() => ''), key));
  const address = started.value.headers.get('x-goog-upload-url');
  await started.value.body?.cancel().catch(() => undefined);
  if (!address || !isGeminiAddress(address)) return editorFail({ kind: 'malformed', detail: 'the upload was given no address on Google\'s own host' });

  // the upload address is its own credential: the key is not sent with the bytes
  const uploaded = await geminiJson(
    (url, init) => fetcher(url, { ...init, headers: withoutKey(init.headers) }),
    key,
    { url: address, method: 'POST', headers: { 'x-goog-upload-offset': '0', 'x-goog-upload-command': 'upload, finalize', 'content-type': 'video/mp4' }, body: bytes, timeoutMs: UPLOAD_TIMEOUT_MS },
    fileAnswer,
  );
  if (!uploaded.ok) return uploaded;
  if (!isGeminiAddress(uploaded.value.uri)) return editorFail({ kind: 'malformed', detail: 'the uploaded file\'s address is not on Google\'s own host' });

  const ready = await untilReady(fetcher, wait, key, uploaded.value);
  if (!ready.ok) await dropClip(fetcher, key, uploaded.value.name);
  return ready;
}

function withoutKey(headers: HeadersInit | undefined): Record<string, string> {
  const kept: Record<string, string> = {};
  new Headers(headers).forEach((value, name) => {
    if (name.toLowerCase() !== 'x-goog-api-key') kept[name] = value;
  });
  return kept;
}

/** The file once Google has it ready; a file Google could not process, or one still not ready in time, is refused. */
async function untilReady(fetcher: Fetch, wait: Wait, key: string, file: z.infer<typeof fileShape>): Promise<EditorResult<HeardFile>> {
  let state = file.state ?? 'PROCESSING';
  for (let waited = 0; state !== 'ACTIVE'; waited += ASK_EVERY_MS) {
    if (state === 'FAILED') return editorFail({ kind: 'rejected', status: 200, code: 'file_failed', detail: 'Google could not process the clip' });
    if (waited >= READY_WITHIN_MS) return editorFail({ kind: 'unavailable', detail: 'the clip was not ready in time' });
    await wait(ASK_EVERY_MS);
    const asked = await geminiJson(fetcher, key, { url: `${GEMINI_ORIGIN}/v1beta/${file.name}`, method: 'GET', timeoutMs: STATE_TIMEOUT_MS }, fileAnswer);
    if (!asked.ok) return asked;
    state = asked.value.state ?? 'PROCESSING';
  }
  return editorOk({ name: file.name, uri: file.uri });
}

/** The clip deleted at Google. It goes by itself after 48 hours, so a delete that fails is logged and nothing more. */
export async function dropClip(fetcher: Fetch, key: string, name: string): Promise<void> {
  if (!FILE_NAME.test(name)) return;
  const sent = await geminiSend(fetcher, key, { url: `${GEMINI_ORIGIN}/v1beta/${name}`, method: 'DELETE', timeoutMs: STATE_TIMEOUT_MS });
  if (sent.ok) await sent.value.body?.cancel().catch(() => undefined);
  if (!sent.ok || !sent.value.ok) console.error('[editor] a clip uploaded to Gemini could not be deleted now; Google deletes it after 48 hours');
}
