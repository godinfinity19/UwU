import 'server-only';

import { z } from 'zod';

import type { MessageKey } from '@/lib/messages';
import { createAbTest, readAbTest } from '@/lib/meta/ab-tests';
import { setReelCover } from '@/lib/meta/covers';
import type { MetaAuth, MetaResult } from '@/lib/meta/graph';
import { pageVideoProgress, publishPageVideo } from '@/lib/meta/page-videos';
import { deleteReel, pageReelProgress, publishPageReel, reelPermalink, type ReelState } from '@/lib/meta/reels';

import { facebookDoor, withHashtags, type FacebookDoor } from '../options/compose';
import type { FacebookOptions } from '../options/types';
import { platformLogLine } from '../platform-error';
import { settlePublication } from '../publications';

import { iso, keptUnder, metaAuthFor, metaSourceFor, notTakenDown, openClip, refused, unread } from './shared';
import type { AdvanceStep, Covers, Prepared, PublishingChannel, PublishOutcome, SendStep } from './types';

/**
 * ── A clip on a Facebook Page: a Reel, or a Page video (ADR-108, ADR-117, PRD-37) ──
 *
 * A clip of 3 to 90 seconds goes up as a Page Reel: its title, audience, AI label, draft or time as Meta names them
 * (`lib/meta/reels.ts`), and an A/B test of its versions through Meta's tests. A clip a Reel refuses goes up as a
 * Page video (`lib/meta/page-videos.ts`, up to 40 minutes): its words, title, audience and time, but no draft, test
 * or AI label, which only a Reel takes, so a clip sent with one of those is refused rather than sent without it. Either
 * way its cover goes through the thumbnails edge, a clip scheduled for later is sent now and held by Meta until its
 * time, and one waiting is taken down at Meta. The door a publication went through is kept on its row.
 */

/** The choices only a Reel takes: a clip that goes as a Page video is refused with one, never sent without it. */
const reelOnly = (options: FacebookOptions): boolean => options.draft || options.aiLabel || options.abTest !== null;

/** The door a publication went through, as its row keeps it; a Reel kept before Page videos (PRD-37) says nothing. */
const keptDoor = z.object({ door: z.enum(['reel', 'video']) });
const doorOf = (kept: unknown): FacebookDoor => keptUnder(kept, 'facebook', keptDoor)?.door ?? 'reel';

/**
 * A Page's door: the clip as the door takes it (`open`: a Reel's as Meta's upload takes it, a Page video's as its
 * bytes), and what the door hands back once it has the clip: the video's id at Meta.
 */
type ThroughDoor<S> = {
  readonly open: (step: SendStep) => Promise<S | null>;
  readonly send: (auth: MetaAuth, source: S) => Promise<MetaResult<{ videoId: string }>>;
};

/**
 * A cover laid on a Page Reel or Page video, through the Video Thumbnails edge both are videos to. Its failure never
 * undoes the video: it is up, and the page is told why its cover is not. A Page connected before covers were asked
 * for refuses with a permission (ADR-117): connected again, it takes covers.
 */
async function applyCover(videoId: string, image: Uint8Array | null, auth: MetaAuth): Promise<MessageKey | null> {
  if (!image) return null;
  const set = await setReelCover(videoId, image, auth);
  if (set.ok) return null;
  console.error(`[publishing] Video ${videoId} on a Page did not take its cover: ${platformLogLine(set.error)}`);
  return set.error.kind === 'permission' ? 'pub.note.coverReconnect' : 'pub.note.cover';
}

/** The clip through one of the Page's doors, then its cover; `held` when Meta keeps it until its time. */
async function throughPage<S>(step: SendStep, held: boolean, cover: Uint8Array | null, door: ThroughDoor<S>): Promise<PublishOutcome> {
  const { orgId, account, settle } = step;
  const auth = metaAuthFor(account);
  if (!auth) return settle('failed', 'pub.err.notSetUp');
  const source = await door.open(step);
  if (!source) return settle('failed', 'pub.err.clip');
  const sent = await door.send(auth, source);
  if (!sent.ok) return refused(orgId, account, sent.error, settle);
  const note = await applyCover(sent.value.videoId, cover, auth);
  return settle(held ? 'scheduled' : 'processing', note, { external_id: sent.value.videoId });
}

/** A Page Reel now, as a draft, or held by Meta until its time; then its cover. */
async function sendToPage(step: SendStep, options: FacebookOptions, words: string, at: number | null, cover: Uint8Array | null): Promise<PublishOutcome> {
  const state: ReelState = options.draft ? 'DRAFT' : at !== null ? 'SCHEDULED' : 'PUBLISHED';
  return throughPage(step, state === 'SCHEDULED', cover, {
    open: metaSourceFor,
    send: (auth, source) =>
      publishPageReel({
        pageId: step.account.externalId,
        auth,
        source,
        description: words,
        state,
        title: options.title || undefined,
        scheduledAt: at ?? undefined,
        audience: { countries: options.countries, minAge: options.minAge },
        aiLabel: options.aiLabel,
      }),
  });
}

/** A clip a Reel refuses, as a video on the Page now or held by Meta until its time; then its cover (PRD-37). */
async function sendPageVideo(step: SendStep, options: FacebookOptions, words: string, at: number | null, cover: Uint8Array | null): Promise<PublishOutcome> {
  return throughPage(step, at !== null, cover, {
    // a Page video goes in windows of its own size (`page-videos.ts`), so it takes the clip's bytes whatever its size
    open: ({ clip }) => openClip(clip),
    send: (auth, clip) =>
      publishPageVideo({
        pageId: step.account.externalId,
        auth,
        clip,
        description: words,
        title: options.title || undefined,
        scheduledAt: at ?? undefined,
        audience: { countries: options.countries, minAge: options.minAge },
      }),
  });
}

/**
 * A Page Reel tested against its other versions: every version uploaded as a draft with its own words and cover,
 * then the test, which starts now or at the time chosen. The Reel's own version is the control, the winner on a tie.
 */
async function testOnPage(step: SendStep, options: FacebookOptions, words: string, at: number | null, covers: Covers): Promise<PublishOutcome> {
  const { orgId, account, clip, settle } = step;
  // every version is a Reel of the same clip: its bytes, or one address Meta fetches it from for each (ADR-172)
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
    const source = await metaSourceFor(step);
    if (!source) return settle('failed', 'pub.err.clip');
    const sent = await publishPageReel({
      pageId: account.externalId,
      auth,
      source,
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

function prepare(options: FacebookOptions, covers: Covers, door: FacebookDoor): Prepared {
  const words = withHashtags(options.description, options.hashtags);
  const send: Prepared['send'] =
    door === 'video'
      ? (step, at) => sendPageVideo(step, options, words, at, covers.main)
      : (step, at) => (options.abTest ? testOnPage(step, options, words, at, covers) : sendToPage(step, options, words, at, covers.main));
  return { words, keep: { facebook: { ...options, door } }, send };
}

/**
 * A Page Reel or Page video Meta holds, asked about through the door it went through: written up once Meta has
 * published it, kept waiting while Meta holds it for its time, and failed with Meta's reason in the server's log.
 */
async function advanceOnPage({ orgId, account, item, now }: AdvanceStep, auth: MetaAuth): Promise<void> {
  if (!item.external_id) return;
  const door = doorOf(item.options);
  const what = door === 'video' ? 'Page video' : 'Reel';
  const progress = door === 'video' ? await pageVideoProgress(item.external_id, auth) : await pageReelProgress(item.external_id, auth);
  if (!progress.ok) return unread(orgId, account, progress.error, `${what} ${item.external_id} could not be read from Meta`);
  const { state, permalink, reason } = progress.value;
  if (state === 'published') {
    await settlePublication(orgId, item.id, { status: 'published', permalink, published_at: iso(now) });
  } else if (state === 'draft') {
    await settlePublication(orgId, item.id, { status: 'draft', error: null });
  } else if (state === 'failed') {
    // Meta's own words go to the server's log; the page reads ours (ADR-108)
    console.error(`[publishing] Meta did not publish ${what} ${item.external_id} on its Page: ${reason ?? 'it gave no reason'}`);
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
    const door = facebookDoor(clip.seconds);
    if (!door) return 'pub.err.length';
    if (door === 'video' && reelOnly(delivery.facebook)) return 'pub.err.reelOnly';
    return prepare(delivery.facebook, delivery.covers, door);
  },
  // a Page Reel or Page video is asked about on every call: Meta sets no pace for it
  readyToAsk: () => true,
  advance: async (step) => {
    const auth = metaAuthFor(step.account);
    if (!auth) return;
    if (step.item.status === 'testing') await advanceTest(step, auth);
    else await advanceOnPage(step, auth);
  },
  takeDown: async (account, externalId) => {
    const auth = metaAuthFor(account);
    if (!auth) return 'pub.err.notSetUp';
    const taken = await deleteReel(externalId, auth);
    return taken.ok ? null : notTakenDown(account, externalId, taken.error);
  },
};
