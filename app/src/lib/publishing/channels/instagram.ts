import 'server-only';

import type { MetaAuth } from '@/lib/meta/graph';
import { instagramContainerStatus, instagramPermalink, publishInstagramContainer, startInstagramReel, type InstagramStart } from '@/lib/meta/reels';

import { imageTypeOf } from '../images';
import { dropKeptCover, keptCoverAddress } from '../kept-covers';
import { withHashtags } from '../options/compose';
import { instagramOptionsSchema } from '../options/schema';
import type { InstagramOptions } from '../options/types';
import { platformErrorKey, platformLogLine } from '../platform-error';
import { settlePublication } from '../publications';

import { iso, keptUnder, metaAuthFor, ONCE_A_MINUTE_MS, openClip, optionalCover, refused, restedFor, unread } from './shared';
import type { AdvanceStep, Delivery, Prepared, PublishingChannel, PublishOutcome, SendStep } from './types';

/**
 * ── A clip as an Instagram Reel (ADR-108, ADR-117, ADR-151) ──────────────────
 *
 * The Reel's caption, collaborators, people, cover, audio, trial and AI label go as Meta names them. A cover that is
 * a picture (one the person chose, or the cinematic cover the editor painted) waits under the publication and goes as
 * `cover_url`, a short address Meta fetches while it processes the Reel; a frame of the clip goes as its moment
 * (`thumb_offset`). Nothing is ever put into the clip itself. Instagram's API schedules nothing, so a Reel for later is
 * held by the control plane and sent at its time by the scheduler; Meta asks for a container's status at most once a
 * minute.
 */

/**
 * Meta's refusals of an Instagram container's file, for the server's log; the container stays and its own status
 * decides (BUG-32). A Reel's container and a story's (`stories.ts`) alike.
 */
export function logRefusals({ containerId, refused: refusals, delivered }: InstagramStart): void {
  for (const error of refusals) console.error(`[publishing] Instagram container ${containerId} refused a send of its file: ${platformLogLine(error)}`);
  if (!delivered) console.error(`[publishing] Instagram container ${containerId} took no file; its own status decides`);
}

/** A publication that ended lets go of the cover it kept, then is written up (ADR-151). */
async function ended(orgId: string, publicationId: string, settled: Promise<PublishOutcome>): Promise<PublishOutcome> {
  const outcome = await settled;
  await dropKeptCover(orgId, publicationId);
  return outcome;
}

/** An Instagram Reel's container, made and sent; publishing it follows once Meta has processed it. */
async function sendToInstagram({ orgId, account, clip, publicationId, settle }: SendStep, options: InstagramOptions, words: string): Promise<PublishOutcome> {
  const auth = metaAuthFor(account);
  if (!auth) return ended(orgId, publicationId, settle('failed', 'pub.err.notSetUp'));
  const bytes = await openClip(clip);
  if (!bytes) return ended(orgId, publicationId, settle('failed', 'pub.err.clip'));
  // a picture chosen or painted for the cover waits under the publication: Meta fetches it from a short address
  const coverUrl = await keptCoverAddress(orgId, publicationId);
  const sent = await startInstagramReel({
    instagramId: account.externalId,
    auth,
    clip: bytes,
    reopen: () => openClip(clip),
    caption: words,
    shareToFeed: options.shareToFeed,
    collaborators: options.collaborators,
    peopleTags: options.peopleTags,
    coverAtMs: options.coverAtMs,
    coverUrl,
    audioName: options.audioName,
    trial: options.trial,
    aiLabel: options.aiLabel,
  });
  if (!sent.ok) return ended(orgId, publicationId, refused(orgId, account, sent.error, settle));
  logRefusals(sent.value);
  return settle('processing', null, { container_id: sent.value.containerId });
}

/** The cover Instagram is handed, when it is a picture: a JPEG only, the one kind `cover_url` takes. */
function instagramCover(delivery: Delivery): Uint8Array | null {
  const cover = delivery.covers.instagram ?? null;
  if (cover && imageTypeOf(cover) !== 'image/jpeg') {
    console.error('[publishing] an Instagram cover that is not a JPEG was left out: Instagram takes a JPEG alone');
    return null;
  }
  return cover;
}

const prepared = (options: InstagramOptions, words: string, cover: Uint8Array | null = null): Prepared => ({
  words,
  keep: { instagram: options },
  cover: optionalCover(cover),
  send: (step) => sendToInstagram(step, options, words),
});

/** A processed Instagram container, published, with its link. */
async function publishFinished({ orgId, account, item, now }: AdvanceStep, containerId: string, auth: MetaAuth): Promise<void> {
  const published = await publishInstagramContainer(account.externalId, containerId, auth);
  if (!published.ok) {
    console.error(`[publishing] Instagram container ${containerId} was not published by Meta: ${platformLogLine(published.error)}`);
    await settlePublication(orgId, item.id, { status: 'failed', error: platformErrorKey(published.error) });
    await dropKeptCover(orgId, item.id);
    return;
  }
  const link = await instagramPermalink(published.value.mediaId, auth);
  await settlePublication(orgId, item.id, {
    status: 'published',
    external_id: published.value.mediaId,
    permalink: link.ok ? link.value : null,
    published_at: iso(now),
  });
  // Meta took the cover while it processed the Reel: nothing reads it again
  await dropKeptCover(orgId, item.id);
}

/** An Instagram container: published once Meta has processed it, failed when Meta could not process it. */
async function advanceContainer(step: AdvanceStep): Promise<void> {
  const containerId = step.item.container_id;
  const auth = metaAuthFor(step.account);
  if (!containerId || !auth) return;
  const status = await instagramContainerStatus(containerId, auth);
  if (!status.ok) return unread(step.orgId, step.account, status.error, `Instagram container ${containerId} could not be read from Meta`);
  const { code, detail } = status.value;
  if (code === 'ERROR' || code === 'EXPIRED') {
    // Meta's own words go to the server's log; the page reads ours (ADR-108)
    console.error(`[publishing] Meta did not process Instagram container ${containerId}: ${code}${detail ? `, ${detail}` : ''}`);
    await settlePublication(step.orgId, step.item.id, { status: 'failed', error: 'pub.err.rejected' });
    await dropKeptCover(step.orgId, step.item.id);
  } else if (code === 'FINISHED' || code === 'PUBLISHED') {
    await publishFinished(step, containerId, auth);
  }
}

export const instagramChannel: PublishingChannel = {
  holds: 'control-plane',
  prepare: (delivery) => {
    const options = delivery.instagram;
    if (!options) return 'pub.err.noOptions';
    return prepared(options, withHashtags(options.caption, options.hashtags), instagramCover(delivery));
  },
  restore: (kept, words) => {
    const options = keptUnder(kept, 'instagram', instagramOptionsSchema);
    return options ? prepared(options, words) : null;
  },
  // Meta asks for a container's status once a minute; the row's last touch says when it was asked
  readyToAsk: (item, now) => item.container_id !== null && restedFor(item.updated_at, ONCE_A_MINUTE_MS, now),
  advance: advanceContainer,
};
