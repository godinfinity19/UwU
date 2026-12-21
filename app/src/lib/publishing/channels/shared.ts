import 'server-only';

import type { z } from 'zod';

import type { EngineError } from '@/lib/engines/port';
import { metaSettings } from '@/lib/env';
import type { MessageKey } from '@/lib/messages';
import type { MetaAuth } from '@/lib/meta/graph';
import type { MetaSource } from '@/lib/meta/rupload';
import { reportServerTrouble } from '@/lib/observability/server';
import { askForClip, MAX_CLIP_BYTES } from '@/lib/templates/content-repost/engine';
import { oneLine } from '@/lib/text';

import { markExpired, type ReachableAccount } from '../accounts';
import { clipAddress } from '../clip-address';
import { REQUEST_BYTES_MAX, type ClipBytes } from '../clip-bytes';
import { dropKeptCover } from '../kept-covers';
import { platformErrorKey, platformLogLine, saidNo, type PlatformError } from '../platform-error';
import { waitUntil } from '../policy';
import { sendBackToWait, settlePublication, WAITED_FOR_LIMIT, type Scheduled } from '../publications';

import type { Clip, CoverToKeep, PublishOutcome, SendStep, Settle } from './types';

/**
 * ── What every channel does the same way ─────────────────────────────────────
 *
 * The clip opened from the engine for one send, a row settled, a platform's refusal written down, kept options read
 * again. A platform's own words go to the server's log (`platformLogLine`); a publication's row keeps ours.
 */

/** One line for the server's log: why the engine did not hand a clip over, in its kind and its own words. */
export function engineLine(error: EngineError): string {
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
 * an upload must declare: the engine's own when it said one, otherwise the size the run reported for the same file.
 * n8n 2.x streams a stored file with no Content-Length at all (ISSUES BUG-30). Why a clip could not be opened goes
 * to the server's log; the page reads `pub.err.clip`.
 */
export async function openClip(clip: Clip): Promise<ClipBytes | null> {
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

/**
 * A clip as Meta's upload takes it (ADR-172). One a request can carry goes as its bytes, opened from the engine, and
 * opened again for a second send. A larger one goes as an address Meta fetches it from itself, the engine not opened
 * here: no request of ours may carry more than 95 MiB, and Meta keeps no byte of one the Worker cuts (BUG-61). Its
 * size is the one the run reported; a clip whose run reported none goes as bytes, at the length the engine gives. Null
 * when the clip cannot be opened or no address can be made; the server's log says why.
 */
export async function metaSourceFor({ orgId, clip, publicationId }: Pick<SendStep, 'orgId' | 'clip' | 'publicationId'>): Promise<MetaSource | null> {
  const size = declarable(clip.reportedBytes);
  if (size !== null && size > REQUEST_BYTES_MAX) {
    const url = await clipAddress({ orgId, publicationId, n: clip.n, bytes: size });
    return url ? { kind: 'address', url } : null;
  }
  const bytes = await openClip(clip);
  return bytes ? { kind: 'bytes', clip: bytes, reopen: () => openClip(clip) } : null;
}

/** A claimed publication's settling, and the outcome a page reads for it. */
export function settler(orgId: string, publicationId: string, accountId: string): Settle {
  return async (status, key, ids = {}, refusal) => {
    // a note (a cover the Page would not take) is the page's to read, never the row's error
    const kept = status === 'failed' ? key : null;
    const unsaved = await settlePublication(orgId, publicationId, { status, error: kept, ...ids });
    // what the platform calls it is in no row now: the log is the one place left to find it by
    const made = ids.external_id ?? ids.container_id;
    if (unsaved) console.error(`[publishing] publication ${publicationId} came to ${status}${made ? ` as ${made}` : ''}, and its row could not be written`);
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

/** Refusals that are the person's to know (a limit, a permission, the platform's word about the account): the tracker hears them as warnings. */
const PERSONS_TO_KNOW: ReadonlySet<PlatformError['kind']> = new Set(['limit', 'permission', 'refused']);

/**
 * A platform's refusal of a send: an expired sign-in marks the account, anything else is written to the log and told
 * to the error tracker in the same line (W-199). A limit may pass (a held publication waits for it), unless the send
 * had already made something there: sent again, a second one would follow (a Vimeo video without its file stays on
 * the account).
 */
export async function refused(orgId: string, account: ReachableAccount, error: PlatformError, settle: Settle, { afterMade = false }: RefusedAt = {}): Promise<PublishOutcome> {
  if (error.kind === 'expired') await markExpired(orgId, account.id, error.detail);
  else {
    const line = `a clip was not sent to ${account.platform}: ${platformLogLine(error)}`;
    console.error(`[publishing] ${line}`);
    reportServerTrouble('publish.refused', line, PERSONS_TO_KNOW.has(error.kind) ? 'warning' : 'error', { platform: account.platform, kind: error.kind });
  }
  const passing = error.kind === 'limit' && !afterMade ? { retryAt: error.retryAt ?? null } : undefined;
  return settle('failed', platformErrorKey(error), undefined, { passing, unanswered: !saidNo(error) });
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
  console.error(`[publishing] ${what}: ${platformLogLine(error)}`);
}

/** A platform's refusal to take down what it holds, written to the log, and our word for it. */
export function notTakenDown(account: ReachableAccount, externalId: string, error: PlatformError): MessageKey {
  console.error(`[publishing] scheduled ${account.platform} publication ${externalId} was not taken down: ${platformLogLine(error)}`);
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
  console.error(`[publishing] the Meta app is not set up on this Worker (missing ${settings.missing.join(', ')}); ${account.platform} waits`);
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
