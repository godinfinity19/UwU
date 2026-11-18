import 'server-only';

import { z } from 'zod';

import { partsFailure, partsOf, release, type ClipBytes } from '@/lib/publishing/clip-bytes';
import { platformFail, platformOk, type PlatformResult } from '@/lib/publishing/platform-error';
import { platformAnswer } from '@/lib/publishing/platform-http';
import { oneLine } from '@/lib/text';

import { bearer, profileUrl, snapCall, snapErrorOf, snapPath } from './api';

/**
 * ── A clip posted to a Snapchat public profile (ADR-119) ─────────────────────
 *
 * The Public Profile API's asset management page (developers.snap.com, read 2026-11-18):
 *   · the file is encrypted whole with AES-256-CBC, no salt, a 32-byte key and a 16-byte IV, both sent base64 with the
 *     media's creation (`POST /v1/public_profiles/{id}/media`, which answers `media_id`, `add_path`, `finalize_path`);
 *   · the encrypted file goes in parts of up to 32 MB (`part_number` 1 to 35), each a form with `action=ADD` to the
 *     add path, then `action=FINALIZE`; a media object is used within 24 hours;
 *   · a Spotlight (`…/spotlights`: `media_id`, `locale`, `description` of up to 160 characters, `link`) answers its
 *     `spotlight_id`, whose `status` reads `SUBMITTED`, `LIVE` or `REJECTED`; a Story (`…/stories`) answers no id.
 * The clip is encrypted a part at a time and never held whole; Snap's API schedules nothing.
 */

/** A part's plain bytes: 16 MiB, a whole number of cipher blocks, so a part joins the next with no padding between. */
const PART_PLAIN = 16 * 1024 * 1024;
const MAX_PARTS = 35;
/** How long one part may take: sixteen megabytes at a slow link, never an hour. */
const PART_TIMEOUT_MS = 5 * 60_000;
const BLOCK = 16;

/** A Spotlight's id, as Snap hands it out. */
const SPOTLIGHT_ID = /^[A-Za-z0-9_-]{1,128}$/;
/** What an address built from an id that is not one would have been: never sent. */
const NOT_AN_ID = { kind: 'malformed', detail: 'A Snapchat id was not one.' } as const;

/** A clip's length once encrypted: PKCS#7 always pads, a whole block when the length is already a multiple of 16. */
export const encryptedLength = (plain: number): number => plain - (plain % BLOCK) + BLOCK;

/** The plain sizes the clip is read in: 16 MiB parts and the rest. Exported for its tests. */
export function snapPartSizes(length: number, partPlain = PART_PLAIN): readonly number[] | null {
  if (!Number.isInteger(length) || length <= 0 || partPlain % BLOCK !== 0) return null;
  const count = Math.ceil(length / partPlain);
  if (count > MAX_PARTS) return null;
  return Array.from({ length: count }, (_, i) => (i < count - 1 ? partPlain : length - partPlain * (count - 1)));
}

/**
 * The clip encrypted with AES-256-CBC as one file, a part at a time: every part but the last is a whole number of
 * blocks, encrypted with the previous part's last cipher block as its IV and its padding block dropped (WebCrypto
 * always pads), so the parts joined are byte for byte the whole file encrypted at once. Exported for its tests.
 */
export async function* encryptedParts(clip: ClipBytes, key: CryptoKey, iv: Uint8Array, sizes: readonly number[]): AsyncGenerator<Uint8Array> {
  let chain: Uint8Array = iv;
  let index = 0;
  for await (const chunk of partsOf(clip, sizes)) {
    const last = index === sizes.length - 1;
    index += 1;
    const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-CBC', iv: chain }, key, chunk));
    if (last) {
      yield sealed;
      return;
    }
    const part = sealed.subarray(0, chunk.byteLength);
    chain = part.slice(part.byteLength - BLOCK);
    yield part;
  }
}

const toBase64 = (bytes: Uint8Array): string => btoa(String.fromCharCode(...bytes));

const statusEnvelope = z.object({ request_status: z.string().max(40).optional() });

/** One form posted to an address on Snap's business host (a part, the finish), its status read as Snap answers. */
async function snapForm(url: string, token: string, form: FormData): Promise<PlatformResult<void>> {
  let res: Response;
  try {
    res = await fetch(url, { method: 'POST', headers: bearer(token), body: form, redirect: 'manual', signal: AbortSignal.timeout(PART_TIMEOUT_MS) });
  } catch (error) {
    return platformFail({ kind: 'unreachable', detail: error instanceof Error ? oneLine(error.message) : 'upload failed' });
  }
  const answer = await platformAnswer(res, statusEnvelope, snapErrorOf);
  if (!answer.ok) return answer;
  const status = answer.value.request_status;
  return status === undefined || status === 'SUCCESS' ? platformOk(undefined) : platformFail(snapErrorOf(200, JSON.stringify(answer.value)));
}

const mediaAnswer = z.object({ media_id: z.string().min(1).max(256), add_path: z.string().max(1024), finalize_path: z.string().max(1024) });

/** The encrypted clip's parts sent to the add path in order, then the finish. */
async function sendParts(input: { readonly token: string; readonly add: string; readonly finalize: string; readonly parts: AsyncGenerator<Uint8Array> }): Promise<PlatformResult<void>> {
  let number = 0;
  try {
    for await (const part of input.parts) {
      number += 1;
      const form = new FormData();
      form.set('action', 'ADD');
      form.set('part_number', String(number));
      form.set('file', new Blob([part], { type: 'application/octet-stream' }), `clip.enc.${number}`);
      const sent = await snapForm(input.add, input.token, form);
      if (!sent.ok) return sent;
    }
  } catch (error) {
    return platformFail(partsFailure(error));
  } finally {
    await input.parts.return(undefined);
  }
  const finish = new FormData();
  finish.set('action', 'FINALIZE');
  return snapForm(input.finalize, input.token, finish);
}

/** A clip uploaded to a public profile as encrypted media; its media id, for one post within 24 hours. */
export async function uploadSnapMedia(input: { readonly token: string; readonly profileId: string; readonly clip: ClipBytes; readonly name: string }): Promise<PlatformResult<{ readonly mediaId: string }>> {
  const sizes = snapPartSizes(input.clip.length);
  const url = profileUrl(input.profileId, 'media');
  if (!url || !sizes) {
    await release(input.clip);
    return platformFail({ kind: 'malformed', detail: 'The clip or the profile is not one Snap can take.' });
  }
  const raw = crypto.getRandomValues(new Uint8Array(32));
  const iv = crypto.getRandomValues(new Uint8Array(BLOCK));
  const key = await crypto.subtle.importKey('raw', raw, { name: 'AES-CBC' }, false, ['encrypt']);
  const created = await snapCall(
    {
      url,
      method: 'POST',
      headers: bearer(input.token),
      json: { type: 'VIDEO', name: input.name, key: toBase64(raw), iv: toBase64(iv) },
    },
    mediaAnswer,
  );
  if (!created.ok) {
    await release(input.clip);
    return created;
  }
  const add = snapPath(created.value.add_path);
  const finalize = snapPath(created.value.finalize_path);
  if (!add || !finalize) {
    await release(input.clip);
    return platformFail({ kind: 'malformed', detail: 'Snap gave an upload address that is not its own.' });
  }
  const sent = await sendParts({ token: input.token, add, finalize, parts: encryptedParts(input.clip, key, iv, sizes) });
  return sent.ok ? platformOk({ mediaId: created.value.media_id }) : sent;
}

/** How long a Story stays up, as Snap names it. */
export const STORY_TTLS = { 1: 'ONE_DAY', 2: 'TWO_DAYS', 3: 'THREE_DAYS', 7: 'ONE_WEEK' } as const;
export type StoryDays = keyof typeof STORY_TTLS;

/** A Spotlight posted with its words, the language they are in and a link; its id, to follow Snap's review by. */
export async function postSpotlight(input: {
  readonly token: string;
  readonly profileId: string;
  readonly mediaId: string;
  readonly description: string;
  readonly locale: string;
  readonly link: string | null;
}): Promise<PlatformResult<{ readonly spotlightId: string }>> {
  const url = profileUrl(input.profileId, 'spotlights');
  if (!url) return platformFail(NOT_AN_ID);
  const answer = await snapCall(
    {
      url,
      method: 'POST',
      headers: bearer(input.token),
      json: { media_id: input.mediaId, description: input.description, locale: input.locale, ...(input.link ? { link: input.link } : {}) },
    },
    z.object({ spotlight_id: z.string().regex(SPOTLIGHT_ID) }),
  );
  return answer.ok ? platformOk({ spotlightId: answer.value.spotlight_id }) : answer;
}

/** A Story posted for as many days as chosen, with a link; Snap answers it with no id to follow. */
export async function postStory(input: { readonly token: string; readonly profileId: string; readonly mediaId: string; readonly days: StoryDays; readonly link: string | null }): Promise<PlatformResult<void>> {
  const url = profileUrl(input.profileId, 'stories');
  if (!url) return platformFail(NOT_AN_ID);
  const answer = await snapCall(
    {
      url,
      method: 'POST',
      headers: bearer(input.token),
      json: { media_id: input.mediaId, customized_ttl: { ttl: STORY_TTLS[input.days] }, ...(input.link ? { link: input.link } : {}) },
    },
    z.unknown(),
  );
  return answer.ok ? platformOk(undefined) : answer;
}

const spotlightAnswer = z.object({
  spotlights: z.array(z.object({ spotlight: z.object({ id: z.string().max(256).optional(), status: z.string().max(40) }) })).max(5),
});

export type SpotlightState = 'submitted' | 'live' | 'rejected';

/** Where a Spotlight stands in Snap's review: submitted, live, or rejected. */
export async function spotlightState(input: { readonly token: string; readonly profileId: string; readonly spotlightId: string }): Promise<PlatformResult<SpotlightState>> {
  const url = SPOTLIGHT_ID.test(input.spotlightId) ? profileUrl(input.profileId, `spotlights/${input.spotlightId}`) : null;
  if (!url) return platformFail(NOT_AN_ID);
  const answer = await snapCall({ url, method: 'GET', headers: bearer(input.token) }, spotlightAnswer);
  if (!answer.ok) return answer;
  const status = answer.value.spotlights[0]?.spotlight.status;
  if (status === 'LIVE') return platformOk('live');
  if (status === 'REJECTED') return platformOk('rejected');
  return platformOk('submitted');
}
