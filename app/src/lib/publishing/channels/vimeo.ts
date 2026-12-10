import 'server-only';

import type { MessageKey } from '@/lib/messages';
import { createVimeoVideo, quotaRefusal, readVimeoRoom, sendVimeoBytes, setVimeoThumbnail, vimeoProgress, type VimeoVideoFields } from '@/lib/vimeo/videos';

import { markExpired, type ReachableAccount } from '../accounts';
import { release } from '../clip-bytes';
import type { VimeoPrivacy } from '../options/limits';
import { vimeoOptionsSchema } from '../options/schema';
import type { VimeoOptions } from '../options/types';
import { platformErrorKey, platformLogLine } from '../platform-error';
import { settlePublication } from '../publications';

import { iso, keptUnder, ONCE_A_MINUTE_MS, openClip, refused, restedFor, unread } from './shared';
import type { AdvanceStep, Prepared, PublishingChannel, PublishOutcome, SendStep } from './types';

/**
 * ── A clip as a Vimeo video (ADR-136) ────────────────────────────────────────
 *
 * The account's room is read first: a privacy its plan does not offer (Unlisted on a free plan) is refused before the
 * clip is opened, and a clip its quota has no room for before anything is made on Vimeo; then the video is created
 * with what was chosen and its bytes are sent by tus, resumed where Vimeo stopped (`lib/vimeo/videos.ts`). A video whose file did not arrive stays on the account as Vimeo's placeholder: the sign-in
 * asks for no `delete` scope, so the server's log names it. Vimeo's API schedules nothing, so a video for later is held
 * by the control plane and uploaded at its time; its transcoding is asked about once a minute, inside the account's
 * own pace (a free account's 25 calls a minute). Once it is available and written up, the moment chosen as its cover
 * is made its thumbnail (ADR-157); a cover Vimeo refuses never fails the video, which keeps Vimeo's own.
 */

const fieldsOf = (options: VimeoOptions): VimeoVideoFields => ({
  name: options.name,
  description: options.description,
  view: options.view,
  comments: options.comments,
  license: options.license,
});

/** The clip uploaded with what was chosen once the account has room for it; Vimeo transcodes it, then it is up. */
async function upload({ orgId, account, clip, settle }: SendStep, options: VimeoOptions): Promise<PublishOutcome> {
  const room = await readVimeoRoom(account.token);
  if (!room.ok) return refused(orgId, account, room.error, settle);
  if (!room.value.views.includes(options.view)) return settle('failed', 'pub.err.vimeoUnlisted');
  const bytes = await openClip(clip);
  if (!bytes) return settle('failed', 'pub.err.clip');
  if (quotaRefusal(room.value.quota, bytes.length)) {
    await release(bytes);
    return settle('failed', 'pub.err.quota');
  }
  const created = await createVimeoVideo({ token: account.token, fields: fieldsOf(options), size: bytes.length });
  if (!created.ok) {
    await release(bytes);
    return refused(orgId, account, created.error, settle);
  }
  const { videoId, uploadLink, link } = created.value;
  const sent = await sendVimeoBytes({ uploadLink, first: bytes, reopen: () => openClip(clip) });
  if (!sent.ok) {
    console.error(`[publishing] Vimeo video ${videoId} was made, and its file did not arrive: it stays on the account without one`);
    return refused(orgId, account, sent.error, settle, { afterMade: true });
  }
  return settle('processing', null, { external_id: videoId, permalink: link });
}

/** The moment chosen as a video's cover made its thumbnail; Vimeo's refusal goes to the log, and the video keeps its own. */
async function coverVideo(account: ReachableAccount, videoId: string, kept: unknown): Promise<void> {
  const atMs = keptUnder(kept, 'vimeo', vimeoOptionsSchema)?.coverAtMs ?? null;
  if (atMs === null) return;
  const set = await setVimeoThumbnail(account.token, videoId, atMs);
  if (!set.ok) console.error(`[publishing] the cover of Vimeo video ${videoId} was not set: ${platformLogLine(set.error)}`);
}

/** A video on Vimeo: written up once it is available, failed when Vimeo could not take it or the quota ran out. */
async function advanceVideo({ orgId, account, item, now }: AdvanceStep): Promise<void> {
  const videoId = item.external_id;
  if (!videoId) return;
  const progress = await vimeoProgress(account.token, videoId);
  if (!progress.ok) return unread(orgId, account, progress.error, `video ${videoId} could not be read from Vimeo`);
  const { state, link, reason } = progress.value;
  if (state === 'published') {
    const unsaved = await settlePublication(orgId, item.id, { status: 'published', ...(link ? { permalink: link } : {}), published_at: iso(now) });
    // only once the row is written up: a row left as it was is asked about again, and would make a second thumbnail
    if (!unsaved) await coverVideo(account, videoId, item.options);
  } else if (state === 'failed' || state === 'quota') {
    // Vimeo's own words go to the server's log; the page reads ours (ADR-108)
    console.error(`[publishing] Vimeo did not keep video ${videoId}: ${reason ?? 'it gave no reason'}`);
    await settlePublication(orgId, item.id, { status: 'failed', error: state === 'quota' ? 'pub.err.quota' : 'pub.err.rejected' });
  }
}

/** The privacy views this account's plan lets a video have, for the publish window as it opens; our words when unread. */
export async function viewsOf(orgId: string, account: ReachableAccount): Promise<readonly VimeoPrivacy[] | MessageKey> {
  const room = await readVimeoRoom(account.token);
  if (room.ok) return room.value.views;
  if (room.error.kind === 'expired') await markExpired(orgId, account.id, room.error.detail);
  else console.error(`[publishing] a Vimeo account's plan could not be read: ${platformLogLine(room.error)}`);
  return platformErrorKey(room.error);
}

/** What a video is sent with: its description is the words the publication keeps. */
const prepared = (options: VimeoOptions): Prepared => ({
  words: options.description,
  keep: { vimeo: options },
  send: (step) => upload(step, options),
});

export const vimeoChannel: PublishingChannel = {
  holds: 'control-plane',
  prepare: (delivery) => (delivery.vimeo ? prepared(delivery.vimeo) : 'pub.err.noOptions'),
  restore: (kept) => {
    const options = keptUnder(kept, 'vimeo', vimeoOptionsSchema);
    return options ? prepared(options) : null;
  },
  readyToAsk: (item, now) => item.external_id !== null && restedFor(item.updated_at, ONCE_A_MINUTE_MS, now),
  advance: advanceVideo,
};
