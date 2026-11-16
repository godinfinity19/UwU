'use server';

import { z } from 'zod';

import { fail, ok, type ActionResult } from '@/lib/action-result';
import { metaSettings } from '@/lib/env';
import type { MessageKey } from '@/lib/messages';
import { metaLogLine, type MetaAuth } from '@/lib/meta/graph';
import {
  INSTAGRAM_CAPTION_MAX,
  PAGE_REEL_SECONDS,
  instagramContainerStatus,
  instagramPermalink,
  pageReelProgress,
  publishInstagramContainer,
  publishPageReel,
  startInstagramReel,
  type InstagramStart,
} from '@/lib/meta/reels';
import { listAccounts, markExpired, reachAccount, type PublishingAccount, type ReachableAccount } from '@/lib/publishing/accounts';
import { metaErrorKey } from '@/lib/publishing/meta-flow';
import {
  claimPublication,
  listPublications,
  publicationsInFlight,
  settlePublication,
  type InFlight,
  type Publication,
} from '@/lib/publishing/publications';
import type { EngineError } from '@/lib/engines/port';
import { askAboutRun, askForClip, MAX_CLIP_BYTES, type Door } from '@/lib/templates/content-repost/engine';
import { oneLine } from '@/lib/text';
import type { PublicationStatus } from '@/types/db';

import { engineFailure, isFailure, session } from '../engines/access';

import { findClipsRun, openDoor } from './clips-access';

/**
 * ── A clip of a run, published to the organisation's accounts ────────────────
 *
 * `publishClip` takes the clip from the engine's clip door and streams it straight into Meta's upload
 * (ADR-108): a Page Reel is started, sent and finished; an Instagram Reel's container is made and sent, and
 * `advancePublications` publishes it once Meta has processed it. A clip reaches an account once: a second
 * click finds the first one's row. A Page Reel is 3 to 90 seconds; a clip outside that is not sent there.
 * What a page reads of a publication is its status, its link, and our word for a failure.
 */

const inputSchema = z.object({
  runId: z.guid(),
  clip: z.number().int().min(1).max(9),
  accountIds: z.array(z.guid()).min(1).max(10),
  caption: z.string().max(INSTAGRAM_CAPTION_MAX),
});

export type PublishOutcome = { readonly accountId: string; readonly status: PublicationStatus; readonly key: MessageKey | null };

/** How often Meta asks an Instagram container to be checked: once a minute. */
const INSTAGRAM_CHECK_MS = 60_000;
/** The most publications advanced in one call: a run makes three clips, and each goes to two accounts. */
const ADVANCE_MAX = 12;

/** The clip of a run to send: where its engine is, and the size the run reported for its file (`clips.json`). */
type Clip = { readonly door: Door; readonly engineRunId: string; readonly n: number; readonly reportedBytes: number };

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
 * The clip's bytes from the engine, opened for one destination (a consumed stream cannot be sent twice), with the
 * length Meta's upload must declare: the engine's own when it said one, otherwise the size the run reported for the
 * same file. n8n 2.x streams a stored file with no Content-Length at all (ISSUES BUG-30); a stream that turns out
 * longer or shorter than the length declared is stopped on its way to Meta (`FixedLengthStream`, `lib/meta/reels.ts`).
 * Why a clip could not be opened goes to the server's log; the page reads `pub.err.clip`.
 */
async function openClip(clip: Clip): Promise<{ body: ReadableStream<Uint8Array>; length: number } | null> {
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

/** One account's publication: claimed, sent, and its row settled with what Meta said. */
async function publishTo(
  who: { orgId: string; userId: string },
  account: ReachableAccount,
  clip: Clip,
  runId: string,
  caption: string,
  appSecret: string,
): Promise<PublishOutcome> {
  const claim = await claimPublication({ orgId: who.orgId, userId: who.userId, accountId: account.id, runId, clipNumber: clip.n, caption });
  if (isFailure(claim)) return { accountId: account.id, status: 'failed', key: claim.key };
  if (claim.kind === 'already') return { accountId: account.id, status: claim.status, key: 'pub.err.already' };

  const settle = async (status: PublicationStatus, key: MessageKey | null, ids: { external_id?: string; container_id?: string } = {}) => {
    await settlePublication(who.orgId, claim.id, { status, error: key, ...ids });
    return { accountId: account.id, status, key };
  };

  const bytes = await openClip(clip);
  if (!bytes) return settle('failed', 'pub.err.clip');
  const auth: MetaAuth = { token: account.token, appSecret };

  const sent =
    account.platform === 'facebook'
      ? await publishPageReel({ pageId: account.externalId, auth, clip: bytes, description: caption, state: 'PUBLISHED' })
      : await startInstagramReel({ instagramId: account.externalId, auth, clip: bytes, reopen: () => openClip(clip), caption });
  if (!sent.ok) {
    if (sent.error.kind === 'expired') await markExpired(who.orgId, account.id, sent.error.detail);
    else console.error(`[publishing] a clip was not sent to ${account.platform}: ${metaLogLine(sent.error)}`);
    return settle('failed', metaErrorKey(sent.error));
  }
  if ('videoId' in sent.value) return settle('processing', null, { external_id: sent.value.videoId });
  logRefusals(sent.value);
  return settle('processing', null, { container_id: sent.value.containerId });
}

/** Meta's refusals of an Instagram container's file, for the server's log; the container stays and its own status decides (BUG-32). */
function logRefusals({ containerId, refused, delivered }: InstagramStart): void {
  for (const error of refused) console.error(`[publishing] Instagram container ${containerId} refused a send of its file: ${metaLogLine(error)}`);
  if (!delivered) console.error(`[publishing] Instagram container ${containerId} took no file; its own status decides`);
}

/** One clip of a run, to each account chosen. */
export async function publishClip(input: z.input<typeof inputSchema>): Promise<ActionResult<{ outcomes: readonly PublishOutcome[] }>> {
  const s = await session('publishing.post');
  if (isFailure(s)) return s;
  const parsed = inputSchema.safeParse(input);
  if (!parsed.success) return fail('err.invalid');
  const { runId, clip: n, caption } = parsed.data;
  const accountIds = [...new Set(parsed.data.accountIds)];
  const settings = metaSettings();
  if (!settings.ok) return fail('pub.meta.unavailable');

  const run = await findClipsRun(s, runId);
  if (isFailure(run)) return run;
  const opened = await openDoor(s, run.connection_id);
  if (isFailure(opened)) return opened;
  const view = await askAboutRun(opened.door, run.engine_run_id);
  if (!view.ok) return engineFailure(view.error);
  const facts = view.value.clips.find((made) => made.n === n);
  if (!facts) return fail('clips.err.notFound');

  const clip: Clip = { door: opened.door, engineRunId: run.engine_run_id, n, reportedBytes: facts.bytes };
  const fitsPageReel = facts.seconds !== null && facts.seconds >= PAGE_REEL_SECONDS.min && facts.seconds <= PAGE_REEL_SECONDS.max;
  const outcomes: PublishOutcome[] = [];
  for (const accountId of accountIds) {
    const account = await reachAccount(s.orgId, accountId);
    if (isFailure(account)) {
      outcomes.push({ accountId, status: 'failed', key: account.key });
    } else if (account.platform === 'facebook' && !fitsPageReel) {
      outcomes.push({ accountId, status: 'failed', key: 'pub.err.length' });
    } else {
      outcomes.push(await publishTo({ orgId: s.orgId, userId: s.userId }, account, clip, runId, caption, settings.appSecret));
    }
  }
  return ok({ outcomes });
}

/** Where one publication Meta is processing stands now, written on its row when it moved. */
async function advance(orgId: string, item: InFlight, appSecret: string, now: number): Promise<void> {
  const account = await reachAccount(orgId, item.account_id);
  if (isFailure(account)) return;
  const auth: MetaAuth = { token: account.token, appSecret };

  if (account.platform === 'facebook') {
    await advancePageReel(orgId, item, auth, now);
    return;
  }

  // Instagram: Meta asks for a container's status once a minute; the row's last touch says when it was asked
  if (!item.container_id || now - Date.parse(item.updated_at) < INSTAGRAM_CHECK_MS) return;
  const status = await instagramContainerStatus(item.container_id, auth);
  if (!status.ok) {
    console.error(`[publishing] Instagram container ${item.container_id} could not be read from Meta: ${metaLogLine(status.error)}`);
    return;
  }
  const { code, detail } = status.value;
  if (code === 'ERROR' || code === 'EXPIRED') {
    // Meta's own words go to the server's log; the page reads ours (ADR-108)
    console.error(`[publishing] Meta did not process Instagram container ${item.container_id}: ${code}${detail ? `, ${detail}` : ''}`);
    await settlePublication(orgId, item.id, { status: 'failed', error: 'pub.err.rejected' });
  } else if (code === 'FINISHED' || code === 'PUBLISHED') {
    await publishFinished(orgId, item, account.externalId, item.container_id, auth, now);
  } else {
    await settlePublication(orgId, item.id, { status: 'processing' });
  }
}

/** A Page Reel Meta is working on: written up once Meta has published it, and failed with Meta's reason in the server's log. */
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

/** Moves the run's publications that Meta is still processing; the page calls this while any is. */
export async function advancePublications(runId: string): Promise<ActionResult<{ publications: readonly Publication[] }>> {
  const s = await session('publishing.post');
  if (isFailure(s)) return s;
  const id = z.guid().safeParse(runId);
  if (!id.success) return fail('err.invalid');
  const run = await findClipsRun(s, id.data);
  if (isFailure(run)) return run;
  const settings = metaSettings();
  if (!settings.ok) return fail('pub.meta.unavailable');

  const inFlight = await publicationsInFlight(s.orgId, run.id);
  if (isFailure(inFlight)) return inFlight;
  const now = Date.now();
  for (const item of inFlight.slice(0, ADVANCE_MAX)) await advance(s.orgId, item, settings.appSecret, now);

  const publications = await listPublications(s.orgId, run.id);
  return isFailure(publications) ? publications : ok({ publications });
}

export type RunPublishing = { readonly accounts: readonly PublishingAccount[]; readonly publications: readonly Publication[] };

/** The organisation's accounts and the run's publications, for anyone in it to read. */
export async function readPublishing(runId: string): Promise<ActionResult<RunPublishing>> {
  const s = await session();
  if (isFailure(s)) return s;
  const id = z.guid().safeParse(runId);
  if (!id.success) return fail('err.invalid');
  const run = await findClipsRun(s, id.data);
  if (isFailure(run)) return run;
  const [accounts, publications] = await Promise.all([listAccounts(s.orgId), listPublications(s.orgId, run.id)]);
  if (isFailure(accounts)) return accounts;
  if (isFailure(publications)) return publications;
  return ok({ accounts, publications });
}

/**
 * The organisation's accounts on their own, for the setup window's publishing step (ADR-114 #9): the accounts a
 * run's clips can be meant for are chosen before the run exists. For anyone in the organisation, as the
 * accounts are on the Publishing page; an account is its name and state, never its token (`listAccounts`).
 */
export async function readDestinations(): Promise<ActionResult<{ accounts: readonly PublishingAccount[] }>> {
  const s = await session();
  if (isFailure(s)) return s;
  const accounts = await listAccounts(s.orgId);
  return isFailure(accounts) ? accounts : ok({ accounts });
}
