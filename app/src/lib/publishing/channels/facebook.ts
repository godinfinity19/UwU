import 'server-only';

import type { MessageKey } from '@/lib/messages';
import { createAbTest, readAbTest } from '@/lib/meta/ab-tests';
import { setReelCover } from '@/lib/meta/covers';
import type { MetaAuth } from '@/lib/meta/graph';
import { deleteReel, PAGE_REEL_SECONDS, pageReelProgress, publishPageReel, reelPermalink, type ReelState } from '@/lib/meta/reels';

import { withHashtags } from '../options/compose';
import type { FacebookOptions } from '../options/types';
import { platformLogLine } from '../platform-error';
import { settlePublication } from '../publications';

import { iso, metaAuthFor, notTakenDown, openClip, refused, unread } from './shared';
import type { AdvanceStep, Covers, Prepared, PublishingChannel, PublishOutcome, SendStep } from './types';

/**
 * ── A clip as a Facebook Page Reel (ADR-108, ADR-117) ────────────────────────
 *
 * A Page Reel's title, audience, AI label, draft or time go as Meta names them (`lib/meta/reels.ts`); its cover
 * through the thumbnails edge; an A/B test of its versions through Meta's tests. A Reel scheduled for later is sent
 * now and held by Meta until its time, so one waiting is taken down at Meta. A Page Reel is 3 to 90 seconds.
 */

/** Whether a clip's length is one a Page Reel takes; a clip whose length the run did not report is not sent. */
const fitsPageReel = (seconds: number | null): boolean => seconds !== null && seconds >= PAGE_REEL_SECONDS.min && seconds <= PAGE_REEL_SECONDS.max;

/**
 * A cover laid on a Page Reel. Its failure never undoes the Reel: the Reel is up, and the page is told why its
 * cover is not. A Page connected before covers were asked for refuses with a permission (ADR-117): connected
 * again, it takes covers.
 */
async function applyCover(videoId: string, image: Uint8Array | null, auth: MetaAuth): Promise<MessageKey | null> {
  if (!image) return null;
  const set = await setReelCover(videoId, image, auth);
  if (set.ok) return null;
  console.error(`[publishing] Reel ${videoId} did not take its cover: ${platformLogLine(set.error)}`);
  return set.error.kind === 'permission' ? 'pub.note.coverReconnect' : 'pub.note.cover';
}

/** A Page Reel now, as a draft, or held by Meta until its time; then its cover. */
async function sendToPage(step: SendStep, options: FacebookOptions, words: string, at: number | null, cover: Uint8Array | null): Promise<PublishOutcome> {
  const { orgId, account, clip, settle } = step;
  const auth = metaAuthFor(account);
  if (!auth) return settle('failed', 'pub.err.notSetUp');
  const bytes = await openClip(clip);
  if (!bytes) return settle('failed', 'pub.err.clip');
  const state: ReelState = options.draft ? 'DRAFT' : at !== null ? 'SCHEDULED' : 'PUBLISHED';
  const sent = await publishPageReel({
    pageId: account.externalId,
    auth,
    clip: bytes,
    description: words,
    state,
    title: options.title || undefined,
    scheduledAt: at ?? undefined,
    audience: { countries: options.countries, minAge: options.minAge },
    aiLabel: options.aiLabel,
  });
  if (!sent.ok) return refused(orgId, account, sent.error, settle);
  const note = await applyCover(sent.value.videoId, cover, auth);
  return settle(state === 'SCHEDULED' ? 'scheduled' : 'processing', note, { external_id: sent.value.videoId });
}

/**
 * A Page Reel tested against its other versions: every version uploaded as a draft with its own words and cover,
 * then the test, which starts now or at the time chosen. The Reel's own version is the control, the winner on a tie.
 */
async function testOnPage(step: SendStep, options: FacebookOptions, words: string, at: number | null, covers: Covers): Promise<PublishOutcome> {
  const { orgId, account, clip, settle } = step;
  const test = options.abTest;
  if (!test) return settle('failed', 'pub.err.noOptions');
  const auth = metaAuthFor(account);
  if (!auth) return settle('failed', 'pub.err.notSetUp');
  const versions = [
    { title: options.title, description: words, cover: covers.main },
    ...test.versions.map((version, i) => ({
      title: version.title,
      description: withHashtags(version.description, options.hashtags),
      cover: covers.versions[i] ?? null,
    })),
  ];
  const ids: string[] = [];
  let note: MessageKey | null = null;
  for (const version of versions) {
    const bytes = await openClip(clip);
    if (!bytes) return settle('failed', 'pub.err.clip');
    const sent = await publishPageReel({
      pageId: account.externalId,
      auth,
      clip: bytes,
      description: version.description,
      state: 'DRAFT',
      title: version.title || undefined,
      audience: { countries: options.countries, minAge: options.minAge },
      aiLabel: options.aiLabel,
    });
    if (!sent.ok) {
      // the versions already up stay on the Page as drafts: a person may publish or remove them there
      if (ids.length > 0) console.error(`[publishing] an A/B test stopped after ${ids.length} draft versions were uploaded to Page ${account.externalId}`);
      return refused(orgId, account, sent.error, settle);
    }
    ids.push(sent.value.videoId);
    note = (await applyCover(sent.value.videoId, version.cover, auth)) ?? note;
  }
  const [controlId] = ids;
  if (!controlId) return settle('failed', 'pub.err.noOptions');
  const created = await createAbTest(
    {
      pageId: account.externalId,
      name: `Clip ${clip.n}`,
      description: `${ids.length} versions`,
      goal: test.goal,
      videoIds: ids,
      controlId,
      minutes: test.minutes,
      startsAt: at ?? undefined,
    },
    auth,
  );
  if (!created.ok) return refused(orgId, account, created.error, settle);
  return settle('testing', note, { external_id: controlId, ab_test_id: created.value.id });
}

function prepare(options: FacebookOptions, covers: Covers): Prepared {
  const words = withHashtags(options.description, options.hashtags);
  return {
    words,
    keep: { facebook: options },
    send: (step, at) => (options.abTest ? testOnPage(step, options, words, at, covers) : sendToPage(step, options, words, at, covers.main)),
  };
}

/**
 * A Page Reel Meta holds: written up once Meta has published it, kept waiting while Meta holds it for its time,
 * and failed with Meta's reason in the server's log.
 */
async function advancePageReel({ orgId, account, item, now }: AdvanceStep, auth: MetaAuth): Promise<void> {
  if (!item.external_id) return;
  const progress = await pageReelProgress(item.external_id, auth);
  if (!progress.ok) return unread(orgId, account, progress.error, `Reel ${item.external_id} could not be read from Meta`);
  const { state, permalink, reason } = progress.value;
  if (state === 'published') {
    await settlePublication(orgId, item.id, { status: 'published', permalink, published_at: iso(now) });
  } else if (state === 'draft') {
    await settlePublication(orgId, item.id, { status: 'draft', error: null });
  } else if (state === 'failed') {
    // Meta's own words go to the server's log; the page reads ours (ADR-108)
    console.error(`[publishing] Meta did not publish Reel ${item.external_id} on its Page: ${reason ?? 'it gave no reason'}`);
    await settlePublication(orgId, item.id, { status: 'failed', error: 'pub.err.rejected' });
  }
}

/** An A/B test: once Meta has declared the winner it publishes it, and the publication keeps the winner's link. */
async function advanceTest({ orgId, account, item, now }: AdvanceStep, auth: MetaAuth): Promise<void> {
  if (!item.ab_test_id) return;
  const test = await readAbTest(item.ab_test_id, auth);
  if (!test.ok) return unread(orgId, account, test.error, `A/B test ${item.ab_test_id} could not be read from Meta`);
  if (!test.value.winner) return;
  const link = await reelPermalink(test.value.winner, auth);
  await settlePublication(orgId, item.id, {
    status: 'published',
    external_id: test.value.winner,
    permalink: link.ok ? link.value : null,
    published_at: iso(now),
  });
}

export const facebookChannel: PublishingChannel = {
  holds: 'platform',
  prepare: (delivery, clip) => {
    if (!delivery.facebook) return 'pub.err.noOptions';
    if (!fitsPageReel(clip.seconds)) return 'pub.err.length';
    return prepare(delivery.facebook, delivery.covers);
  },
  // a Page Reel is asked about on every call: Meta sets no pace for it
  readyToAsk: () => true,
  advance: async (step) => {
    const auth = metaAuthFor(step.account);
    if (!auth) return;
    if (step.item.status === 'testing') await advanceTest(step, auth);
    else await advancePageReel(step, auth);
  },
  takeDown: async (account, externalId) => {
    const auth = metaAuthFor(account);
    if (!auth) return 'pub.err.notSetUp';
    const taken = await deleteReel(externalId, auth);
    return taken.ok ? null : notTakenDown(account, externalId, taken.error);
  },
};
