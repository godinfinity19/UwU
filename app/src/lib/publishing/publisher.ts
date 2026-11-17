import 'server-only';

import { isFailure, type Failure } from '@/lib/action-result';
import type { EngineError } from '@/lib/engines/port';
import type { MessageKey } from '@/lib/messages';
import { createAbTest, readAbTest } from '@/lib/meta/ab-tests';
import { setReelCover } from '@/lib/meta/covers';
import { metaLogLine, type MetaAuth, type MetaError } from '@/lib/meta/graph';
import {
  deleteReel,
  instagramContainerStatus,
  instagramPermalink,
  pageReelProgress,
  publishInstagramContainer,
  publishPageReel,
  reelPermalink,
  startInstagramReel,
  type InstagramStart,
  type ReelState,
} from '@/lib/meta/reels';
import { askAboutRun, askForClip, MAX_CLIP_BYTES, type Door } from '@/lib/templates/content-repost/engine';
import { oneLine } from '@/lib/text';
import type { PublicationStatus } from '@/types/db';

import { markExpired, reachAccount, type ReachableAccount } from './accounts';
import { metaErrorKey } from './meta-flow';
import { scheduleProblem, withHashtags } from './options/compose';
import { instagramOptionsSchema } from './options/schema';
import type { FacebookOptions, InstagramOptions, PublishWhen } from './options/types';
import {
  cancelWaiting,
  claimCheck,
  claimDue,
  claimPublication,
  readPublication,
  settlePublication,
  type InFlight,
  type Scheduled,
} from './publications';
import { openRunDoor } from './run-door';

/**
 * ── A clip, sent to a platform with what the person chose (ADR-108, ADR-117) ──
 *
 * The one flow a person's "Publish" and the scheduler share. A clip is taken from the engine's clip door and
 * streamed straight into Meta's upload, never held whole and never through a public address. What the person chose
 * goes as Meta names it (`lib/meta/*`): a Page Reel's title, audience, AI label, draft or time; its cover through
 * the thumbnails edge; an A/B test of its versions; an Instagram Reel's caption, collaborators, people, frame,
 * audio, trial and AI label. Meta's own words go to the server's log (`metaLogLine`); a publication's row keeps
 * ours. A clip reaches an account once: a second claim finds the first.
 */

export type PublishOutcome = { readonly accountId: string; readonly status: PublicationStatus; readonly key: MessageKey | null };

/** The clip of a run to send: where its engine is, and the size the run reported for its file (`clips.json`). */
export type Clip = { readonly door: Door; readonly engineRunId: string; readonly n: number; readonly reportedBytes: number };

/** Cover images the page made (a frame of the clip, or a picture the person picked): the Reel's, then each version's. */
export type Covers = { readonly main: Uint8Array | null; readonly versions: readonly (Uint8Array | null)[] };

/** What one clip is sent with: each platform's own fields, one time for all, and the covers. */
export type Delivery = {
  readonly runId: string;
  readonly when: PublishWhen;
  readonly facebook: FacebookOptions | null;
  readonly instagram: InstagramOptions | null;
  readonly covers: Covers;
};

type Who = { readonly orgId: string; readonly userId: string };

/** How often Meta asks an Instagram container to be checked: once a minute. */
const INSTAGRAM_CHECK_MS = 60_000;

/** One line for the server's log: why the engine did not hand a clip over, in its kind and its own words. */
function engineLine(error: EngineError): string {
  const status = error.kind === 'rejected' ? ` ${error.status}` : '';
  const said = 'detail' in error && error.detail ? `: ${oneLine(error.detail)}` : '';
  return `${error.kind}${status}${said}`;
}

/** A size a run reported that an upload may declare: a whole number of bytes, more than none, no more than a clip. */
function declarable(bytes: number): number | null {
  return Number.isInteger(bytes) && bytes > 0 && bytes <= MAX_CLIP_BYTES ? bytes : null;
}

/**
 * The clip's bytes from the engine, opened for one send (a consumed stream cannot be sent twice), with the length
 * Meta's upload must declare: the engine's own when it said one, otherwise the size the run reported for the same
 * file. n8n 2.x streams a stored file with no Content-Length at all (ISSUES BUG-30). Why a clip could not be opened
 * goes to the server's log; the page reads `pub.err.clip`.
 */
export async function openClip(clip: Clip): Promise<{ body: ReadableStream<Uint8Array>; length: number } | null> {
  const file = await askForClip(clip.door, clip.engineRunId, `clip-${clip.n}.mp4`);
  if (!file.ok) {
    console.error(`[publishing] clip ${clip.n} could not be read from the engine: ${engineLine(file.error)}`);
    return null;
  }
  const length = file.value.length ?? declarable(clip.reportedBytes);
  if (length === null) {
    console.error(`[publishing] clip ${clip.n} came with no length, and its run reported no size to declare`);
    await file.value.body.cancel().catch(() => undefined);
    return null;
  }
  return { body: file.value.body, length };
}

/** Meta's refusals of an Instagram container's file, for the server's log; the container stays and its own status decides (BUG-32). */
function logRefusals({ containerId, refused, delivered }: InstagramStart): void {
  for (const error of refused) console.error(`[publishing] Instagram container ${containerId} refused a send of its file: ${metaLogLine(error)}`);
  if (!delivered) console.error(`[publishing] Instagram container ${containerId} took no file; its own status decides`);
}

/** A row's settling, and the outcome a page reads for it. */
function settler(orgId: string, publicationId: string, accountId: string) {
  return async (
    status: PublicationStatus,
    key: MessageKey | null,
    ids: { external_id?: string; container_id?: string; ab_test_id?: string } = {},
  ): Promise<PublishOutcome> => {
    // a note (a cover the Page would not take) is the page's to read, never the row's error
    const kept = status === 'failed' ? key : null;
    await settlePublication(orgId, publicationId, { status, error: kept, ...ids });
    return { accountId, status, key };
  };
}

/** Meta's refusal of a send: an expired sign-in marks the account, anything else is written to the log. */
async function refused(orgId: string, account: ReachableAccount, error: MetaError, settle: ReturnType<typeof settler>): Promise<PublishOutcome> {
  if (error.kind === 'expired') await markExpired(orgId, account.id, error.detail);
  else console.error(`[publishing] a clip was not sent to ${account.platform}: ${metaLogLine(error)}`);
  return settle('failed', metaErrorKey(error));
}

/**
 * A cover laid on a Page Reel. Its failure never undoes the Reel: the Reel is up, and the page is told why its
 * cover is not. A Page connected before covers were asked for refuses with a permission (ADR-117): connected
 * again, it takes covers.
 */
async function applyCover(videoId: string, image: Uint8Array | null, auth: MetaAuth): Promise<MessageKey | null> {
  if (!image) return null;
  const set = await setReelCover(videoId, image, auth);
  if (set.ok) return null;
  console.error(`[publishing] Reel ${videoId} did not take its cover: ${metaLogLine(set.error)}`);
  return set.error.kind === 'permission' ? 'pub.note.coverReconnect' : 'pub.note.cover';
}

/**
 * One clip, to one account, with what the person chose for its platform. An Instagram Reel scheduled for later is
 * claimed as `scheduled` and left for the scheduler; everything else is sent now (a Facebook Reel scheduled for
 * later is sent now and held by Meta until its time).
 */
export async function publishTo(
  who: Who,
  account: ReachableAccount,
  clip: Clip,
  delivery: Delivery,
  appSecret: string,
  nowMs: number,
): Promise<PublishOutcome> {
  const failed = (key: MessageKey): PublishOutcome => ({ accountId: account.id, status: 'failed', key });
  const at = delivery.when.mode === 'schedule' ? Date.parse(delivery.when.at) : null;
  if (at !== null && scheduleProblem(at, nowMs)) return failed('pub.err.when');
  const scheduledFor = at === null ? null : new Date(at).toISOString();

  if (account.platform === 'facebook') {
    const options = delivery.facebook;
    if (!options) return failed('pub.err.noOptions');
    const words = withHashtags(options.description, options.hashtags);
    const claim = await claimPublication({ orgId: who.orgId, userId: who.userId, accountId: account.id, runId: delivery.runId, clipNumber: clip.n, caption: words, options: { facebook: options }, scheduledFor });
    if (isFailure(claim)) return failed(claim.key);
    if (claim.kind === 'already') return { accountId: account.id, status: claim.status, key: 'pub.err.already' };
    const settle = settler(who.orgId, claim.id, account.id);
    const auth: MetaAuth = { token: account.token, appSecret };
    return options.abTest
      ? testOnPage(who.orgId, account, clip, options, words, at, delivery.covers, auth, settle)
      : sendToPage(who.orgId, account, clip, options, words, at, delivery.covers.main, auth, settle);
  }

  const options = delivery.instagram;
  if (!options) return failed('pub.err.noOptions');
  const words = withHashtags(options.caption, options.hashtags);
  const claim = await claimPublication({
    orgId: who.orgId,
    userId: who.userId,
    accountId: account.id,
    runId: delivery.runId,
    clipNumber: clip.n,
    caption: words,
    options: { instagram: options },
    scheduledFor,
    // Instagram's API schedules nothing: the control plane holds the clip until its time (ADR-117)
    status: at === null ? 'uploading' : 'scheduled',
  });
  if (isFailure(claim)) return failed(claim.key);
  if (claim.kind === 'already') return { accountId: account.id, status: claim.status, key: 'pub.err.already' };
  if (at !== null) return { accountId: account.id, status: 'scheduled', key: null };
  return sendToInstagram(who.orgId, account, clip, options, words, appSecret, settler(who.orgId, claim.id, account.id));
}

/** A Page Reel now, as a draft, or held by Meta until its time; then its cover. */
async function sendToPage(
  orgId: string,
  account: ReachableAccount,
  clip: Clip,
  options: FacebookOptions,
  words: string,
  at: number | null,
  cover: Uint8Array | null,
  auth: MetaAuth,
  settle: ReturnType<typeof settler>,
): Promise<PublishOutcome> {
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
async function testOnPage(
  orgId: string,
  account: ReachableAccount,
  clip: Clip,
  options: FacebookOptions,
  words: string,
  at: number | null,
  covers: Covers,
  auth: MetaAuth,
  settle: ReturnType<typeof settler>,
): Promise<PublishOutcome> {
  const test = options.abTest;
  if (!test) return settle('failed', 'pub.err.noOptions');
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

/** An Instagram Reel's container, made and sent; publishing it follows once Meta has processed it. */
async function sendToInstagram(
  orgId: string,
  account: ReachableAccount,
  clip: Clip,
  options: InstagramOptions,
  words: string,
  appSecret: string,
  settle: ReturnType<typeof settler>,
): Promise<PublishOutcome> {
  const bytes = await openClip(clip);
  if (!bytes) return settle('failed', 'pub.err.clip');
  const sent = await startInstagramReel({
    instagramId: account.externalId,
    auth: { token: account.token, appSecret },
    clip: bytes,
    reopen: () => openClip(clip),
    caption: words,
    shareToFeed: options.shareToFeed,
    collaborators: options.collaborators,
    peopleTags: options.peopleTags,
    coverAtMs: options.coverAtMs,
    audioName: options.audioName,
    trial: options.trial,
    aiLabel: options.aiLabel,
  });
  if (!sent.ok) return refused(orgId, account, sent.error, settle);
  logRefusals(sent.value);
  return settle('processing', null, { container_id: sent.value.containerId });
}

// ── what a platform holds, moved on ──────────────────────────────────────────

/**
 * Where one publication a platform holds stands now, written on its row when it moved. A page's call and the
 * minute's may reach the same row together: only the one that takes its check asks the platform (`claimCheck`).
 */
export async function advancePublication(orgId: string, item: InFlight, appSecret: string, now: number): Promise<void> {
  const account = await reachAccount(orgId, item.account_id);
  if (isFailure(account)) return;
  // Instagram: Meta asks for a container's status once a minute; the row's last touch says when it was asked
  const container = account.platform === 'instagram' ? item.container_id : null;
  if (account.platform === 'instagram' && (!container || now - Date.parse(item.updated_at) < INSTAGRAM_CHECK_MS)) return;
  if (!(await askingNow(orgId, item, now))) return;
  const auth: MetaAuth = { token: account.token, appSecret };
  if (item.status === 'testing') await advanceTest(orgId, item, auth, now);
  else if (account.platform === 'facebook') await advancePageReel(orgId, item, auth, now);
  else if (container) await advanceContainer(orgId, item, container, account.externalId, auth, now);
}

/** Whether this call asks the platform now: another call that took the row first, or a refused write, asks nothing. */
async function askingNow(orgId: string, item: InFlight, now: number): Promise<boolean> {
  const claimed = await claimCheck(orgId, item, new Date(now).toISOString());
  if (typeof claimed === 'boolean') return claimed;
  console.error(`[publishing] publication ${item.id} was not asked about: the database refused its check`);
  return false;
}

/** An Instagram container: published once Meta has processed it, failed when Meta could not process it. */
async function advanceContainer(orgId: string, item: InFlight, containerId: string, instagramId: string, auth: MetaAuth, now: number): Promise<void> {
  const status = await instagramContainerStatus(containerId, auth);
  if (!status.ok) {
    console.error(`[publishing] Instagram container ${containerId} could not be read from Meta: ${metaLogLine(status.error)}`);
    return;
  }
  const { code, detail } = status.value;
  if (code === 'ERROR' || code === 'EXPIRED') {
    // Meta's own words go to the server's log; the page reads ours (ADR-108)
    console.error(`[publishing] Meta did not process Instagram container ${containerId}: ${code}${detail ? `, ${detail}` : ''}`);
    await settlePublication(orgId, item.id, { status: 'failed', error: 'pub.err.rejected' });
  } else if (code === 'FINISHED' || code === 'PUBLISHED') {
    await publishFinished(orgId, item, instagramId, containerId, auth, now);
  }
}

/**
 * A Page Reel Meta holds: written up once Meta has published it, kept waiting while Meta holds it for its time,
 * and failed with Meta's reason in the server's log.
 */
async function advancePageReel(orgId: string, item: InFlight, auth: MetaAuth, now: number): Promise<void> {
  if (!item.external_id) return;
  const progress = await pageReelProgress(item.external_id, auth);
  if (!progress.ok) {
    console.error(`[publishing] Reel ${item.external_id} could not be read from Meta: ${metaLogLine(progress.error)}`);
    return;
  }
  const { state, permalink, reason } = progress.value;
  if (state === 'published') {
    await settlePublication(orgId, item.id, { status: 'published', permalink, published_at: new Date(now).toISOString() });
  } else if (state === 'draft') {
    await settlePublication(orgId, item.id, { status: 'draft', error: null });
  } else if (state === 'failed') {
    // Meta's own words go to the server's log; the page reads ours (ADR-108)
    console.error(`[publishing] Meta did not publish Reel ${item.external_id} on its Page: ${reason ?? 'it gave no reason'}`);
    await settlePublication(orgId, item.id, { status: 'failed', error: 'pub.err.rejected' });
  }
}

/** An A/B test: once Meta has declared the winner it publishes it, and the publication keeps the winner's link. */
async function advanceTest(orgId: string, item: InFlight, auth: MetaAuth, now: number): Promise<void> {
  if (!item.ab_test_id) return;
  const test = await readAbTest(item.ab_test_id, auth);
  if (!test.ok) {
    console.error(`[publishing] A/B test ${item.ab_test_id} could not be read from Meta: ${metaLogLine(test.error)}`);
    return;
  }
  if (!test.value.winner) return;
  const link = await reelPermalink(test.value.winner, auth);
  await settlePublication(orgId, item.id, {
    status: 'published',
    external_id: test.value.winner,
    permalink: link.ok ? link.value : null,
    published_at: new Date(now).toISOString(),
  });
}

/** A processed Instagram container, published, with its link. */
async function publishFinished(orgId: string, item: InFlight, instagramId: string, containerId: string, auth: MetaAuth, now: number): Promise<void> {
  const published = await publishInstagramContainer(instagramId, containerId, auth);
  if (!published.ok) {
    console.error(`[publishing] Instagram container ${containerId} was not published by Meta: ${metaLogLine(published.error)}`);
    await settlePublication(orgId, item.id, { status: 'failed', error: metaErrorKey(published.error) });
    return;
  }
  const link = await instagramPermalink(published.value.mediaId, auth);
  await settlePublication(orgId, item.id, {
    status: 'published',
    external_id: published.value.mediaId,
    permalink: link.ok ? link.value : null,
    published_at: new Date(now).toISOString(),
  });
}

// ── the scheduler's own steps (ADR-117) ─────────────────────────────────────

/**
 * A scheduled Instagram Reel whose time has come, sent: claimed once (a second delivery finds nothing), its run's
 * engine opened with no person present, its options read again as the window's schema reads them, then the same
 * send a person's "Publish" makes. Null when another claim took it.
 */
export async function startScheduled(id: string, appSecret: string, nowMs: number): Promise<PublishOutcome | null | Failure> {
  const row = await claimDue(id, new Date(nowMs).toISOString());
  if (row === null || isFailure(row)) return row;
  const settle = settler(row.org_id, row.id, row.account_id);
  const options = readKeptInstagram(row);
  if (!options) return settle('failed', 'pub.err.noOptions');
  const account = await reachAccount(row.org_id, row.account_id);
  if (isFailure(account)) return settle('failed', account.key);
  if (account.platform !== 'instagram') return settle('failed', 'pub.err.noOptions');
  const opened = await openRunDoor(row.org_id, row.run_id);
  if (isFailure(opened)) {
    console.error(`[publishing] a scheduled clip's run could not be opened: ${opened.key}`);
    return settle('failed', 'pub.err.clip');
  }
  const facts = await askAboutRun(opened.door, opened.engineRunId);
  const made = facts.ok ? facts.value.clips.find((candidate) => candidate.n === row.clip_number) : undefined;
  if (!made) {
    if (!facts.ok) console.error(`[publishing] a scheduled clip's run could not be read from the engine: ${engineLine(facts.error)}`);
    return settle('failed', 'pub.err.clip');
  }
  const clip: Clip = { door: opened.door, engineRunId: opened.engineRunId, n: row.clip_number, reportedBytes: made.bytes };
  return sendToInstagram(row.org_id, account, clip, options, row.caption, appSecret, settle);
}

/** The Instagram options a scheduled publication kept, read again before anything is sent; null when they are not. */
function readKeptInstagram(row: Scheduled): InstagramOptions | null {
  const kept: unknown = row.options;
  const instagram = typeof kept === 'object' && kept !== null ? Reflect.get(kept, 'instagram') : null;
  const parsed = instagramOptionsSchema.safeParse(instagram);
  return parsed.success ? parsed.data : null;
}

/**
 * A publication waiting for its time, called off: one the control plane holds is marked cancelled; a Facebook
 * Reel Meta holds is taken down at Meta first, and marked only once Meta has. Anything else is not waiting. The
 * answer names the run it belonged to, so the page can read the run's publications again.
 */
export async function cancelPublication(orgId: string, id: string, appSecret: string): Promise<{ readonly runId: string } | MessageKey> {
  const row = await readPublication(orgId, id);
  if (row === null) return 'err.notFound';
  if (isFailure(row)) return row.key;
  if (row.status !== 'scheduled') return 'pub.err.notWaiting';
  if (row.external_id !== null) {
    const account = await reachAccount(orgId, row.account_id);
    if (isFailure(account)) return account.key;
    const taken = await deleteReel(row.external_id, { token: account.token, appSecret });
    if (!taken.ok) {
      console.error(`[publishing] scheduled Reel ${row.external_id} was not taken down: ${metaLogLine(taken.error)}`);
      return metaErrorKey(taken.error);
    }
  }
  const cancelled = await cancelWaiting(orgId, id);
  if (typeof cancelled !== 'string') return cancelled.key;
  return cancelled === 'cancelled' ? { runId: row.run_id } : 'pub.err.notWaiting';
}
