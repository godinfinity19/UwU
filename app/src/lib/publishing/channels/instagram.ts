import 'server-only';

import type { MessageKey } from '@/lib/messages';
import type { MetaAuth } from '@/lib/meta/graph';
import { instagramContainerStatus, instagramPermalink, publishInstagramContainer, startInstagramReel, type ContainerCode, type InstagramStart } from '@/lib/meta/reels';

import { imageTypeOf } from '../images';
import { dropKeptCover, keptCoverAddress } from '../kept-covers';
import { withHashtags } from '../options/compose';
import { instagramOptionsSchema } from '../options/schema';
import type { InstagramOptions } from '../options/types';
import { platformLogLine, saidNo } from '../platform-error';
import { settlePublication } from '../publications';

import { ended, iso, keptUnder, metaAuthFor, metaSourceFor, ONCE_A_MINUTE_MS, optionalCover, refused, refusedAtPublishing, refusedInProcessing, restedFor, tellCoverLost, unread } from './shared';
import type { AdvanceStep, ContainerStep, Delivery, Prepared, PublishingChannel, PublishOutcome, SendStep } from './types';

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

/** Each time Meta refused the clip's file, and in which container, in Meta's own words, for the server's log. */
function logRefusals({ refused: refusals }: InstagramStart): void {
  for (const { containerId, error } of refusals) console.warn(`[publishing] Instagram container ${containerId} refused a send of its file: ${platformLogLine(error)}`);
}

/** Whether Meta has the file after all, asked once after it refused one. Silence is not a yes: the refusal stands. */
async function tookFileAfterAll(containerId: string, auth: MetaAuth): Promise<boolean> {
  const status = await instagramContainerStatus(containerId, auth);
  return status.ok && status.value.code === 'FINISHED';
}

/**
 * What an Instagram clip comes to once it was sent, a Reel and a story (`stories.ts`) alike. A file Meta took is being
 * prepared, and one nobody can say Meta has or not is waited for. A file Meta itself refused ends here, so the person
 * reads it now: left to the container, they would wait until Meta ends it a day later (BUG-32). Sent again, the clip
 * cannot go up twice: a container is only ever published by our own asking, and nobody asks for one whose publication
 * has failed.
 */
export async function settleSent({ orgId, account, publicationId, settle }: SendStep, auth: MetaAuth, start: InstagramStart): Promise<PublishOutcome> {
  logRefusals(start);
  const { containerId, delivered } = start;
  const last = delivered ? undefined : start.refused.at(-1)?.error;
  if (last && saidNo(last) && !(await tookFileAfterAll(containerId, auth))) return ended(orgId, publicationId, refused(orgId, account, last, settle));
  return settle('processing', null, { container_id: containerId });
}

/** An Instagram Reel's container, made and sent; publishing it follows once Meta has processed it. */
async function sendToInstagram(step: SendStep, options: InstagramOptions, words: string): Promise<PublishOutcome> {
  const { orgId, account, publicationId, settle } = step;
  const auth = metaAuthFor(account);
  if (!auth) return ended(orgId, publicationId, settle('failed', 'pub.err.notSetUp'));
  // the clip's bytes, or for a clip no request may carry, an address Meta fetches it from (ADR-172)
  const source = await metaSourceFor(step);
  if (!source) return ended(orgId, publicationId, settle('failed', 'pub.err.clip'));
  // a picture chosen or painted for the cover waits under the publication: Meta fetches it from a short address
  const coverUrl = await keptCoverAddress(orgId, publicationId);
  const sent = await startInstagramReel({
    instagramId: account.externalId,
    auth,
    source,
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
  return settleSent(step, auth, sent.value);
}

/** The cover Instagram is handed, when it is a picture: a JPEG only, the one kind `cover_url` takes. */
function instagramCover(delivery: Delivery): Uint8Array | null {
  const cover = delivery.covers.instagram ?? null;
  if (cover && imageTypeOf(cover) !== 'image/jpeg') {
    tellCoverLost({ platform: 'instagram' }, 'not-jpeg', 'an Instagram cover that is not a JPEG was left out: Instagram takes a JPEG alone');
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

/** A Reel or story that is up on Instagram: its id there and its link when Meta's answer to its publishing said which it is. */
async function writeUpPublished({ orgId, item, now }: AdvanceStep, said: { readonly mediaId: string; readonly auth: MetaAuth } | null): Promise<void> {
  const link = said ? await instagramPermalink(said.mediaId, said.auth) : null;
  await settlePublication(orgId, item.id, {
    status: 'published',
    external_id: said?.mediaId ?? null,
    permalink: link?.ok ? link.value : null,
    published_at: iso(now),
  });
  // Meta took the cover while it processed the Reel: nothing reads it again
  await dropKeptCover(orgId, item.id);
}

/**
 * A processed Instagram container, published. When no answer comes Meta may have published it all the same: its row
 * stays, since a failed one may be claimed again and the post go up twice (BUG-71), and the next minute asks the
 * container, which Meta calls `PUBLISHED` once it is up and `EXPIRED` a day after it was made. A refusal is checked
 * with the container too: it may be Meta's word on the second asking of one that went up on the first.
 */
async function publishFinished(step: AdvanceStep, containerId: string, auth: MetaAuth): Promise<void> {
  const { orgId, account, item } = step;
  const published = await publishInstagramContainer(account.externalId, containerId, auth);
  if (published.ok) return writeUpPublished(step, { mediaId: published.value.mediaId, auth });
  if (!saidNo(published.error)) return unread(orgId, account, published.error, `Instagram container ${containerId} was asked to be published and may be up`);
  const container = await instagramContainerStatus(containerId, auth);
  if (container.ok && container.value.code === 'PUBLISHED') return writeUpPublished(step, null);
  if (!container.ok && !saidNo(container.error)) return unread(orgId, account, container.error, `Instagram container ${containerId} was refused, and whether it is up could not be read from Meta`);
  await refusedAtPublishing({ orgId, account, item }, published.error, `Instagram container ${containerId} was not published by Meta`);
  await dropKeptCover(orgId, item.id);
}

/** An Instagram container: published once Meta has processed it, written up when it already is, failed when Meta could not process it. */
async function advanceContainer(step: AdvanceStep): Promise<void> {
  const containerId = step.item.container_id;
  const auth = metaAuthFor(step.account);
  if (!containerId || !auth) return;
  const status = await instagramContainerStatus(containerId, auth);
  if (!status.ok) return unread(step.orgId, step.account, status.error, `Instagram container ${containerId} could not be read from Meta`);
  const { code, detail } = status.value;
  if (code === 'ERROR' || code === 'EXPIRED') {
    await refusedInProcessing(step, `Meta did not process Instagram container ${containerId}: ${code}${detail ? `, ${detail}` : ''}`);
    await dropKeptCover(step.orgId, step.item.id);
  } else if (code === 'PUBLISHED') {
    // an earlier asking published it, and its answer or our row was lost: which post it is, a container does not say
    await writeUpPublished(step, null);
  } else if (code === 'FINISHED') {
    await publishFinished(step, containerId, auth);
  }
}

/** Which of Meta's words settle whether a container's post is up; under `IN_PROGRESS`, or none at all, it may go up yet. */
const IS_UP: Partial<Record<ContainerCode, boolean>> = { PUBLISHED: true, FINISHED: false, ERROR: false, EXPIRED: false };

/** Whether a container's post is already on the account, as Meta says it now; a word that settles nothing sends nothing. */
async function containerIsUp({ orgId, account, containerId }: ContainerStep): Promise<boolean | MessageKey> {
  const auth = metaAuthFor(account);
  if (!auth) return 'pub.err.notSetUp';
  const status = await instagramContainerStatus(containerId, auth);
  if (status.ok) return IS_UP[status.value.code] ?? 'pub.err.notAsked';
  await unread(orgId, account, status.error, `Instagram container ${containerId} could not be read from Meta before its clip was sent again`);
  return 'pub.err.notAsked';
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
  isUp: containerIsUp,
};
