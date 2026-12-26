import 'server-only';

import { z } from 'zod';

import { fail, isFailure, readFailed, type Failure } from '@/lib/action-result';
import type { AutomationEnginePort, EngineCredentials, EngineError } from '@/lib/engines';
import { engineErrorMessage } from '@/lib/engines/errors';
import { credentialsOf, openStored } from '@/lib/engines/stored';
import { ENGINE_LIMITER, sharedLimiter, UPLOAD_LIMITER } from '@/lib/guardrails/edge-limiter';
import { withinLimits, type RateLimitPolicy } from '@/lib/guardrails/rate-limit';
import { urlRefusalKey } from '@/lib/net/safe-url';
import type { Session } from '@/lib/org/session';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import type { EngineConnectionRow } from '@/types/db';

/**
 * ── Which connection they may use, its key, and its pace ────────────────────
 *
 * The steps an engine action takes once it knows who is asking (`lib/org/session.ts`): a stored connection of THIS
 * organization, its adapter and its host re-vetted (`stored.ts`), and the pace of the calls made to it.
 *
 * The connection holds a sealed key, so its table answers the server alone (ADR-204): it is read with the service
 * role, for the organization just proven and no other. Nothing here writes; the actions that write create that client
 * themselves, so the Semgrep tenancy rule sees each of their queries (`ME-20`).
 */

/** A stored connection of the caller's organization, and the adapter that speaks to it. */
export type Located = { readonly row: EngineConnectionRow; readonly adapter: AutomationEnginePort };

/** …and its key, decrypted for the one call that follows. */
export type Reached = Located & { readonly creds: EngineCredentials };

/*
 * Every step below answers with what it found or why it stopped; `isFailure` (`lib/action-result.ts`) tells them
 * apart. Callers import it from there: a re-export of an imported binding here broke Next's build of the server
 * actions, which drops an import whose only uses it strips and keeps the export that names it.
 */

const idSchema = z.string().uuid();

/**
 * How many calls to engines one person may start in a minute. Far above what a
 * person clicks — reading a list, opening a workflow, a sync — and low enough
 * that an account cannot turn the Worker into a client that knocks on any
 * public address all day: every engine is an address someone typed, signing up
 * is open, and a refused call costs the engine nothing (ISSUES `CL-77`).
 */
const ENGINE_CALLS: RateLimitPolicy = { limit: 30, windowMs: 60_000 };

/**
 * Whether this person may start one more engine call now — this isolate's
 * window, then the location-wide binding (`ENGINE_RATE_LIMITER`, the same
 * limit). Every path that sends a request to an engine passes here first:
 * `reachConnection`, and the two that try a key not yet stored.
 */
export async function paced(s: Session): Promise<Failure | null> {
  return (await withinLimits(`engine:${s.userId}`, ENGINE_CALLS, sharedLimiter(ENGINE_LIMITER))) ? null : fail('eng.err.tooMany');
}

/**
 * How many stretches of a run's own file one person may send in a minute (ADR-173, YT-4): 120 of 8 MiB is about
 * 16 MiB a second, past most home uploads, where the 30 engine calls would hold a file of 2 GB to about 4 MiB a
 * second. A stretch goes only to the engine of a run whose video YouTube said the person's channel owns.
 */
const UPLOAD_STRETCHES: RateLimitPolicy = { limit: 120, windowMs: 60_000 };

/** Whether this person may send one more stretch now: this isolate's window, then `UPLOAD_RATE_LIMITER`. */
export async function pacedUpload(s: Session): Promise<Failure | null> {
  return (await withinLimits(`upload:${s.userId}`, UPLOAD_STRETCHES, sharedLimiter(UPLOAD_LIMITER))) ? null : fail('eng.err.tooMany');
}

/**
 * How many pictures and small copies of a run's clips one person may ask for in a minute (W-202). A run of nine shows
 * eighteen, so under the 30 engine calls a second gallery opened within the minute had its last pictures refused.
 */
const SHOWN_FILES: RateLimitPolicy = { limit: 120, windowMs: 60_000 };

/** Whether this person may be shown one more file now: this isolate's window, then `UPLOAD_RATE_LIMITER`, on a count of its own. */
export async function pacedFiles(s: Session): Promise<Failure | null> {
  return (await withinLimits(`files:${s.userId}`, SHOWN_FILES, sharedLimiter(UPLOAD_LIMITER))) ? null : fail('eng.err.tooMany');
}

/**
 * How a call to an engine is paced: `paced` for every call, `pacedUpload` for the stretches of a run's file,
 * `pacedFiles` for what a gallery shows.
 */
export type Pace = (s: Session) => Promise<Failure | null>;

/** A stored connection of this org and its adapter, with its host re-vetted — without touching its key. */
export async function locateConnection(s: Session, connectionId: unknown): Promise<Located | Failure> {
  const id = idSchema.safeParse(connectionId);
  if (!id.success) return fail('err.invalid');

  const db = createSupabaseAdminClient();
  const { data: row, error } = await db
    .from('engine_connections')
    .select('*')
    .eq('org_id', s.orgId)
    .eq('id', id.data)
    .maybeSingle();
  if (error) return readFailed('engines', 'engine_connections', error);
  if (!row) return fail('err.notFound');
  const opened = await openStored(row);
  if (opened.ok) return { row, adapter: opened.adapter };
  if (opened.why === 'unknown') return fail('err.invalid');
  if (opened.why === 'unsupported') return fail('engine.err.unsupported', { feature: row.engine });
  return fail(urlRefusalKey(opened.reason));
}

/** A located connection with its stored key, decrypted here for the one engine call that follows. */
export async function reachConnection(s: Session, connectionId: unknown, pace: Pace = paced): Promise<Reached | Failure> {
  const located = await locateConnection(s, connectionId);
  if (isFailure(located)) return located;
  const tooSoon = await pace(s);
  if (tooSoon) return tooSoon;
  const { row } = located;
  return { ...located, creds: credentialsOf(row) };
}

/** An engine's refusal as an action's answer — the same words the connection card uses (`lib/engines/errors.ts`). */
export function engineFailure(error: EngineError): Failure {
  const { key, params } = engineErrorMessage(error);
  return fail(key, params);
}
