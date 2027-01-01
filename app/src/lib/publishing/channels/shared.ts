import 'server-only';

import type { z } from 'zod';

import { engineLine } from '@/lib/engines/log-line';
import { metaSettings } from '@/lib/env';
import type { MessageKey } from '@/lib/messages';
import type { MetaAuth } from '@/lib/meta/graph';
import type { MetaSource } from '@/lib/meta/rupload';
import { stripQueries } from '@/lib/observability/error-reporting';
import { reportServerTrouble } from '@/lib/observability/server';
import { askForClip, MAX_CLIP_BYTES } from '@/lib/templates/content-repost/engine';

import { markExpired, type ReachableAccount } from '../accounts';
import { clipAddress } from '../clip-address';
import { REQUEST_BYTES_MAX, type ClipBytes } from '../clip-bytes';
import { dropKeptCover } from '../kept-covers';
import { platformErrorKey, platformLogLine, saidNo, type PlatformError } from '../platform-error';
import { waitUntil } from '../policy';
import { sendBackToWait, settlePublication, WAITED_FOR_LIMIT, type Scheduled } from '../publications';
import { tellNotSetUp } from '../telling';

import type { AdvanceStep, Clip, CoverToKeep, PublishOutcome, SendStep, Settle } from './types';

/**
 * ── What every channel does the same way ─────────────────────────────────────
 *
 * The clip opened from the engine for one send, a row settled, a platform's refusal written down, kept options read
 * again. A platform's own words go to the server's log (`platformLogLine`); a publication's row keeps ours.
 */

/** A size a run reported that an upload may declare: a whole number of bytes, more than none, no more than a clip. */
function declarable(bytes: number): number | null {
  return Number.isInteger(bytes) && bytes > 0 && bytes <= MAX_CLIP_BYTES ? bytes : null;
}

/**
 * The clip's bytes from the engine, opened for one send (a consumed stream cannot be sent twice), with the length
 * an upload must declare: the engine's own when it said one, otherwise the size the run reported for the same file.
 * n8n 2.x streams a stored file with no Content-Length at all (ISSUES BUG-30). Why a clip could not be opened goes
 * to the server's log; the page reads `pub.err.clip`.
 */
export async function openClip(clip: Clip): Promise<ClipBytes | null> {
  const file = await askForClip(clip.door, clip.engineRunId, `clip-${clip.n}.mp4`);
  if (!file.ok) {
    console.warn(`[publishing] clip ${clip.n} could not be read from the engine: ${engineLine(file.error)}`);
    return null;
  }
  const length = file.value.length ?? declarable(clip.reportedBytes);
  if (length === null) {
    console.warn(`[publishing] clip ${clip.n} came with no length, and its run reported no size to declare`);
    await file.value.body.cancel().catch(() => undefined);
    return null;
  }
  return { body: file.value.body, length };
}

/**
 * A clip as Meta's upload takes it (ADR-172). One a request can carry goes as its bytes, opened from the engine, with
 * its address at hand for a second send (`sourceAgain`, BUG-32). A larger one goes as an address Meta fetches it from
 * itself, the engine not opened here: no request of ours may carry more than 95 MiB, and Meta keeps no byte of one the
 * Worker cuts (BUG-61). Its size is the one the run reported; a clip whose run reported none goes as bytes, at the
 * length the engine gives. Null when the clip cannot be opened or no address can be made; the server's log says why.
 */
export async function metaSourceFor({ orgId, clip, publicationId }: Pick<SendStep, 'orgId' | 'clip' | 'publicationId'>): Promise<MetaSource | null> {
  const addressOf = (bytes: number): Promise<string | null> => clipAddress({ orgId, publicationId, n: clip.n, bytes });
  const size = declarable(clip.reportedBytes);
  if (size !== null && size > REQUEST_BYTES_MAX) {
    const url = await addressOf(size);
    return url ? { kind: 'address', url } : null;
  }
  const opened = await openClip(clip);
  return opened ? { kind: 'bytes', clip: opened, reopen: () => openClip(clip), address: () => addressOf(opened.length) } : null;
}

/** Why a publication ended that is told where it was met: a sign-in to renew, an account that is gone, a platform not set up here. */
const TOLD_ELSEWHERE: readonly MessageKey[] = ['pub.err.expired', 'pub.err.unlinked', 'err.notFound', 'pub.err.notSetUp'];
/** Why a publication ended through a fault of ours, or waits on the operator: X paused for everyone is theirs to look at. */
const OUR_FAULTS: readonly MessageKey[] = ['pub.err.noOptions', 'pub.err.coverNotKept', 'pub.err.pinterestCoverLost', 'pub.err.xPaused'];

/** Tell the error tracker of a publication that ended for a reason no platform gave: `refused` tells of the ones a platform did. */
function tellUnsent(publicationId: string, why: MessageKey): void {
  if (TOLD_ELSEWHERE.includes(why)) return;
  reportServerTrouble('publish.failed', `[publishing] publication ${publicationId} ended unsent: ${why}`, OUR_FAULTS.includes(why) ? 'error' : 'warning', { why });
}

/** A claimed publication's settling, and the outcome a page reads for it. */
export function settler(orgId: string, publicationId: string, accountId: string): Settle {
  return async (status, key, ids = {}, refusal) => {
    if (status === 'failed' && key && !refusal) tellUnsent(publicationId, key);
    // a note (a cover the Page would not take) is the page's to read, never the row's error
    const kept = status === 'failed' ? key : null;
    const unsaved = await settlePublication(orgId, publicationId, { status, error: kept, ...ids });
    // what the platform calls it is in no row now: the log is the one place left to find it by
    const made = ids.external_id ?? ids.container_id;
    if (unsaved) console.warn(`[publishing] publication ${publicationId} came to ${status}${made ? ` as ${made}` : ''}, and its row could not be written`);
    return unsaved || refusal?.unanswered ? { accountId, status, key, unsettled: true } : { accountId, status, key };
  };
}

/** Why a held publication waits, kept as its row's error: how its next refusal knows it has waited, and what a page says. */
export type WaitFor = { readonly why: MessageKey; readonly waitedBefore: boolean; readonly retryAt: number | null };

/**
 * A held publication sent back to wait for the time named, spread by its own id (`waitUntil`); false when it may not
 * wait, or could not be sent back, and is told now.
 */
export async function waitAgain(row: Pick<Scheduled, 'org_id' | 'id'>, { why, waitedBefore, retryAt }: WaitFor, nowMs: number): Promise<boolean> {
  const until = waitUntil({ publicationId: row.id, waitedBefore, retryAt, now: nowMs });
  if (until === null || (await sendBackToWait(row.org_id, row.id, iso(until), why))) return false;
  console.warn(`[publishing] held publication ${row.id} waits until ${iso(until)}: ${why}`);
  return true;
}

/**
 * A held publication's settling (ADR-158): as a person's, except that a refusal that may pass sends it back to wait
 * for the time its platform named, once.
 */
export function heldSettler(row: Pick<Scheduled, 'org_id' | 'id' | 'account_id' | 'error'>, nowMs: number): Settle {
  const settle = settler(row.org_id, row.id, row.account_id);
  return async (status, key, ids, refusal) => {
    const passing = refusal?.passing;
    const limit: WaitFor | undefined = passing && { why: WAITED_FOR_LIMIT, waitedBefore: row.error === WAITED_FOR_LIMIT, retryAt: passing.retryAt };
    if (!limit || !(await waitAgain(row, limit, nowMs))) return settle(status, key, ids, refusal);
    return { accountId: row.account_id, status: 'scheduled', key: 'pub.wait.limit' };
  };
}

/** How a send reached a refusal: after it made something on the platform, the clip is not sent again for it. */
export type RefusedAt = { readonly afterMade?: boolean };

/** What kind of refusal the tracker is told of: one of the platform's answers, or a file it took and then would not process. */
type RefusalKind = PlatformError['kind'] | 'processing';

/** Refusals that are the person's to know (a limit, a permission, a sign-in to renew, the platform's word about the account): the tracker hears them as warnings. */
const PERSONS_TO_KNOW: ReadonlySet<RefusalKind> = new Set<RefusalKind>(['limit', 'permission', 'refused', 'expired']);

/**
 * A platform's refusal of a clip, written to the log and told to the error tracker in the same line, the platform's own
 * words (W-199), with any address in them cut at its query: one it could not fetch from carries its ticket there.
 */
function tellRefused({ platform }: Pick<ReachableAccount, 'platform'>, kind: RefusalKind, said: string): void {
  reportServerTrouble('publish.refused', `[publishing] ${stripQueries(said)}`, PERSONS_TO_KNOW.has(kind) ? 'warning' : 'error', { platform, kind });
}

/** What a platform's refusal leaves behind it, wherever it was met: an ended sign-in marks the account, anything else is told. */
async function markOrTell(orgId: string, account: ReachableAccount, error: PlatformError, said: string): Promise<void> {
  if (error.kind === 'expired') await markExpired(orgId, account.id, error.detail);
  else tellRefused(account, error.kind, `${said}: ${platformLogLine(error)}`);
}

/**
 * A platform's refusal of a send: an expired sign-in marks the account, anything else is told. A limit may pass (a
 * held publication waits for it), unless the send had already made something there: sent again, a second one would
 * follow (a Vimeo video without its file stays on the account).
 */
export async function refused(orgId: string, account: ReachableAccount, error: PlatformError, settle: Settle, { afterMade = false }: RefusedAt = {}): Promise<PublishOutcome> {
  await markOrTell(orgId, account, error, `a clip was not sent to ${account.platform}`);
  const passing = error.kind === 'limit' && !afterMade ? { retryAt: error.retryAt ?? null } : undefined;
  return settle('failed', platformErrorKey(error), undefined, { passing, unanswered: !saidNo(error) });
}

/** A send that ends on a file its platform took and would not process, `said` in the platform's words. */
export function refusedFile(account: ReachableAccount, said: string, settle: Settle): Promise<PublishOutcome> {
  tellRefused(account, 'processing', said);
  return settle('failed', 'pub.err.rejected', undefined, { unanswered: false });
}

/**
 * A publication its platform took and then would not publish, `said` in the platform's words: those go to the log and
 * the tracker, and its row reads ours (ADR-108).
 */
export async function refusedInProcessing(
  { orgId, account, item }: Pick<AdvanceStep, 'orgId' | 'account' | 'item'>,
  said: string,
  { kind = 'processing', key = 'pub.err.rejected' }: { readonly kind?: RefusalKind; readonly key?: MessageKey } = {},
): Promise<void> {
  tellRefused(account, kind, said);
  await settlePublication(orgId, item.id, { status: 'failed', error: key });
}

/** A publication its platform processed and then refused to publish when asked, `said` naming what it holds there. */
export async function refusedAtPublishing({ orgId, account, item }: Pick<AdvanceStep, 'orgId' | 'account' | 'item'>, error: PlatformError, said: string): Promise<void> {
  await markOrTell(orgId, account, error, said);
  await settlePublication(orgId, item.id, { status: 'failed', error: platformErrorKey(error) });
}

/**
 * A send that ends before its platform has taken the publication's cover: written up first, then the cover it kept
 * let go (ADR-151), since no later step of that send is left to let it go. One sent back to wait for its platform
 * has not ended: its cover waits with it (ADR-158).
 */
export async function ended(orgId: string, publicationId: string, settled: Promise<PublishOutcome>): Promise<PublishOutcome> {
  const outcome = await settled;
  if (outcome.status !== 'scheduled') await dropKeptCover(orgId, publicationId);
  return outcome;
}

/**
 * A platform's refusal of a read about a publication it holds, written to the log as `what` says it ("Reel 555 could
 * not be read from Meta"): an expired sign-in also marks the account; the next ask tries again.
 */
export async function unread(orgId: string, account: ReachableAccount, error: PlatformError, what: string): Promise<void> {
  if (error.kind === 'expired') await markExpired(orgId, account.id, error.detail);
  console.warn(`[publishing] ${what}: ${platformLogLine(error)}`);
}

/**
 * What a publish window or a post reads of an account first (its boards, its plan, its creator's settings), refused: an
 * ended sign-in marks the account, anything else is told, `what` saying which read it was. The answer is our word for it.
 */
export async function factsUnread(orgId: string, account: ReachableAccount, error: PlatformError, what: string): Promise<MessageKey> {
  if (error.kind === 'expired') await markExpired(orgId, account.id, error.detail);
  else reportServerTrouble('account.facts', `[publishing] ${what} could not be read: ${platformLogLine(error)}`, PERSONS_TO_KNOW.has(error.kind) ? 'warning' : 'error', { platform: account.platform, kind: error.kind });
  return platformErrorKey(error);
}

/** What kept a clip's cover off it: a platform's refusal, a picture it does not take, or one that could not be kept for it. */
type CoverLoss = PlatformError['kind'] | 'not-jpeg' | 'unkept';

/** A clip that goes out without the cover chosen for it (ADR-151), told as a warning, since the clip itself is out. */
export function tellCoverLost({ platform }: Pick<ReachableAccount, 'platform'>, kind: CoverLoss, said: string): void {
  reportServerTrouble('publish.cover', `[publishing] ${said}`, 'warning', { platform, kind });
}

/** A platform's refusal to take down what it holds, written to the log, and our word for it. */
export function notTakenDown(account: ReachableAccount, externalId: string, error: PlatformError): MessageKey {
  console.warn(`[publishing] scheduled ${account.platform} publication ${externalId} was not taken down: ${platformLogLine(error)}`);
  return platformErrorKey(error);
}

/**
 * The Meta app's secret, for a call with an account's token (every Graph call carries `appsecret_proof`); null,
 * with a line in the server's log, while the app is not set up on this Worker. Facebook and Instagram only: no other
 * platform waits for Meta's app.
 */
export function metaAuthFor(account: ReachableAccount): MetaAuth | null {
  const settings = metaSettings();
  if (settings.ok) return { token: account.token, appSecret: settings.appSecret };
  tellNotSetUp('meta', settings.missing);
  return null;
}

/** What a scheduled publication kept for its platform, read again by the window's own schema; null when it no longer reads. */
export function keptUnder<T>(kept: unknown, platform: string, schema: z.ZodType<T, unknown>): T | null {
  const own = typeof kept === 'object' && kept !== null ? Reflect.get(kept, platform) : null;
  const parsed = schema.safeParse(own);
  return parsed.success ? parsed.data : null;
}

/** A cover the platform can do without: kept when it can be, and left to the platform's own choice when it cannot (ADR-151). */
export const optionalCover = (bytes: Uint8Array | null): CoverToKeep | null => (bytes ? { bytes, needed: false } : null);

/** An instant as the rows keep it. */
export const iso = (ms: number): string => new Date(ms).toISOString();

/** How long a platform that asks to be asked once a minute waits between two asks about one publication. */
export const ONCE_A_MINUTE_MS = 60_000;

/** Whether a publication was last touched long enough ago to be asked about again (`claimCheck` touches it when it asks). */
export const restedFor = (updatedAt: string, ms: number, now: number): boolean => now - Date.parse(updatedAt) >= ms;
