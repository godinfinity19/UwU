import 'server-only';

import { isFailure, type Failure } from '@/lib/action-result';
import { youtubeSettings } from '@/lib/env';
import { isExportLimit, readExportState, renewPortabilityToken, retryExport, startExport } from '@/lib/google-portability';
import { reportServerTrouble } from '@/lib/observability/server';
import {
  endGrant,
  grantTokens,
  keepAnswer,
  keepRenewedToken,
  keepStarted,
  keepTooSoon,
  nextStep,
  readExportFor,
  takeTurn,
  type Call,
  type GiveUpWord,
} from '@/lib/portability';
import { platformLogLine, type PlatformError } from '@/lib/publishing/platform-error';
import { tellNotSetUp } from '@/lib/publishing/telling';
import type { PortabilityExportRow, PortabilityGrantRow } from '@/types/db';

/**
 * ── A person's export, taken as far as it goes now ───────────────────────────
 *
 * What joins the record (`lib/portability/`), which decides, and Google (`lib/google-portability/`), which answers. For
 * a video that waits, one walk makes the calls that are due and says where that leaves it: wait until an hour, read
 * the archives, give up with a word, or try again after a failure that may pass. A few calls at most, so whoever walks
 * comes back; how often a passing failure is forgiven is the caller's.
 */

export type Walked =
  | { readonly kind: 'wait'; readonly until: string }
  | { readonly kind: 'ready'; readonly record: PortabilityExportRow }
  /** `account`: Google does not offer this to the person's account */
  | { readonly kind: 'give-up'; readonly word: GiveUpWord | 'account' }
  | { readonly kind: 'again' };

/** How long addresses must still last for a video to be read from them: the media service gives a file up after less. */
export const READING_MS = 2 * 60 * 60_000;
/** A failed export's look, its new try and the look after are three: past this many the rest waits for the next walk. */
const CALLS_MAX = 5;
const MINUTE_MS = 60_000;
/** An access token this close to its end is renewed first. */
const RENEW_BEFORE_MS = 5 * MINUTE_MS;

type Asking = { readonly orgId: string; readonly grant: PortabilityGrantRow; readonly nowMs: number };
type Stop = Extract<Walked, { kind: 'give-up' | 'again' }> | Failure;

const AGAIN = { kind: 'again' } as const;

export async function walkExport(orgId: string, grant: PortabilityGrantRow, video: { readonly videoPublicAt: string; readonly nowMs: number }): Promise<Walked | Failure> {
  const { nowMs } = video;
  let isFresh = false;
  for (let calls = 0; calls < CALLS_MAX; calls += 1) {
    const record = await readExportFor(orgId, grant.id, video);
    if (record !== null && isFailure(record)) return record;
    const step = nextStep({ grant, record, ...video });
    if (step.kind === 'wait') return { kind: 'wait', until: step.until };
    if (step.kind === 'give-up') return { kind: 'give-up', word: step.word };
    const isShort = step.kind === 'use' && Date.parse(step.until) - nowMs < READING_MS;
    if (step.kind === 'use' && record !== null && (isFresh || !isShort)) return { kind: 'ready', record };

    const call: Call = step.kind === 'use' ? 'renew' : step.kind;
    const stopped = await ask({ orgId, grant, nowMs }, call, record);
    if (stopped) return stopped;
    isFresh = true;
  }
  return { kind: 'wait', until: new Date(nowMs + MINUTE_MS).toISOString() };
}

/** One call to Google under a turn of its own, its answer kept; what ends the walk, or null to look at the record again. */
async function ask(asking: Asking, call: Call, record: PortabilityExportRow | null): Promise<Stop | null> {
  const token = await accessToken(asking);
  if (typeof token !== 'string') return token;
  const { orgId, grant, nowMs } = asking;
  // an ask that was never answered left its turn on the record: read before this walk takes a turn of its own
  const isUnanswered = record?.state === 'asked' && record.held_until !== null;
  const held = await takeTurn(orgId, grant.id, { call, record, nowMs });
  // another worker moved it first: what it did is read next
  if (held === null) return null;
  if (isFailure(held)) return held;
  return call === 'start' ? start(asking, token, held, isUnanswered) : follow(asking, token, held, call);
}

/** An access token good for the next call, renewed when it is about to end. */
async function accessToken(asking: Asking): Promise<string | Stop> {
  const { orgId, grant, nowMs } = asking;
  const tokens = grantTokens(grant);
  if (Date.parse(tokens.accessExpiresAt) - nowMs > RENEW_BEFORE_MS) return tokens.accessToken;
  const app = youtubeSettings();
  if (!app.ok) {
    tellNotSetUp('youtube', app.missing);
    return AGAIN;
  }
  const renewed = await renewPortabilityToken(app, tokens.refreshToken, nowMs);
  if (!renewed.ok) return (await refusedCall(asking, 'renewing the sign-in', renewed.error)) ?? AGAIN;
  const kept = await keepRenewedToken(orgId, grant, renewed.value);
  if (kept !== null && isFailure(kept)) return kept;
  // a newer consent took this one's place: the next walk reads that one
  return kept === null ? AGAIN : renewed.value.accessToken;
}

async function start(asking: Asking, token: string, held: PortabilityExportRow, isUnanswered: boolean): Promise<Stop | null> {
  const { orgId, nowMs } = asking;
  const started = await startExport(token);
  if (started.ok) return kept(keepStarted(orgId, held, started.value.jobId, nowMs));
  const { error } = started;
  if (isExportLimit(error) && error.access === 'time-based') {
    // the job Google made of an ask that was never answered is the one to follow
    const made = isUnanswered ? error.previousJobIds.at(-1) : undefined;
    return kept(made ? keepStarted(orgId, held, made, nowMs) : keepTooSoon(orgId, held, error.retryAt ?? Number.NaN, nowMs));
  }
  return (await refusedCall(asking, 'starting an export', error)) ?? failExport(asking, held);
}

async function follow(asking: Asking, token: string, held: PortabilityExportRow, call: Exclude<Call, 'start'>): Promise<Stop | null> {
  const { orgId, nowMs } = asking;
  const jobId = held.job_id ?? '';
  if (call === 'retry') {
    const tried = await retryExport(token, jobId);
    if (tried.ok) return kept(keepStarted(orgId, held, tried.value.jobId, nowMs));
    return (await refusedCall(asking, 'trying an export again', tried.error)) ?? failExport(asking, held);
  }
  const answer = await readExportState(token, jobId);
  if (answer.ok) return kept(keepAnswer(orgId, held, answer.value, nowMs));
  return (await refusedCall(asking, 'asking about an export', answer.error)) ?? failExport(asking, held);
}

/** A record written, or another worker's written first: either way it is read again; only a database that failed stops. */
async function kept(written: Promise<PortabilityExportRow | null | Failure>): Promise<Stop | null> {
  const row = await written;
  return row !== null && isFailure(row) ? row : null;
}

/** What Google refused for good is over, so the export ends in a word (`keepAnswer`). */
const failExport = ({ orgId, nowMs }: Asking, held: PortabilityExportRow): Promise<Stop | null> => kept(keepAnswer(orgId, held, { state: 'failed', urls: [] }, nowMs));

/** What a refusal ends: the grant, the person's account for this, or this walk alone; null when Google will never do what was asked. */
async function refusedCall({ orgId, grant, nowMs }: Asking, what: string, error: PlatformError): Promise<Stop | null> {
  reportServerTrouble('google-way.export', `[google-way] ${what}: ${platformLogLine(error)}`, 'warning', { kind: error.kind });
  if (error.kind === 'expired' || (isExportLimit(error) && error.access === 'one-time')) {
    const ended = await endGrant(orgId, grant, nowMs);
    if (ended !== null && isFailure(ended)) return ended;
    return ended === null ? AGAIN : { kind: 'give-up', word: 'grant-ended' };
  }
  if (error.kind === 'permission') return { kind: 'give-up', word: 'account' };
  const isFinal = error.kind === 'rejected' && error.status < 500;
  return isFinal ? null : AGAIN;
}
