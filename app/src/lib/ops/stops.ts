import 'server-only';

import { z } from 'zod';

import { isFailure, readFailed, type Failure } from '@/lib/action-result';
import { isStartFenceOn } from '@/lib/env';
import { reportServerTrouble } from '@/lib/observability/server';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { IDEMPOTENT } from '@/lib/supabase/fetch';
import type { OpsAllocationRow } from '@/types/db';

import { organizationNames } from './organization-names';

/**
 * ── Where a server's return stops for a person (ADR-221) ────────────────────
 *
 * A server on its way back to the company is reinstalled, and no program finishes that alone when its evidence never
 * comes: a new system that does not show itself could be slow, and a reinstall nobody answered for could have been
 * taken, so neither is guessed at and nothing is sent twice. A platform administrator looks at the server in the
 * provider's account and says what they found, on `/platform`; the journal writes it down in their name (`ops_resume`
 * and `ops_reinstall_found`, migration 0051) and Rust Ops goes on from there.
 */

/** A rebuild whose new system never came up, one it came up in and was never let in from, or a reinstall unanswered. */
export type StopStep = 'rebuilding' | 'verifying' | 'reinstall';

/** A server that stopped, as it stood at `revision`. */
export type Stop = {
  readonly serverId: string;
  readonly orgId: string;
  readonly revision: number;
  readonly organization: string;
  readonly step: StopStep;
  /** since when it waits at a failed step, or when the unanswered reinstall was sent */
  readonly since: string;
};

/** A person's word: the stop they were shown, who they are, and of a reinstall whether the provider took it. */
export type StopWord = Pick<Stop, 'serverId' | 'orgId' | 'revision'> & { readonly by: string } & (
    | { readonly step: 'rebuilding' | 'verifying' }
    | { readonly step: 'reinstall'; readonly taken: boolean }
  );

const STOPS_SHOWN = 20;
/** Rust Ops asks the provider about an unanswered reinstall before a person is asked to look: most are told within minutes. */
const PROVIDER_HAS_MS = 60 * 60_000;

const FAILED_STEPS = { needs_review_rebuilding: 'rebuilding', needs_review_verifying: 'verifying' } as const satisfies Record<string, StopStep>;
type FailedStage = keyof typeof FAILED_STEPS;
const FAILED_STAGES = Object.keys(FAILED_STEPS) as readonly FailedStage[];

type Unnamed = Omit<Stop, 'organization'>;
type Standing = Pick<OpsAllocationRow, 'server_id' | 'org_id' | 'revision' | 'generation' | 'moved_at'>;

/** The servers that stopped, the longest waiting first; none while no server is handed over at all. */
export async function stopsWaiting(): Promise<readonly Stop[] | Failure> {
  if (!isStartFenceOn()) return [];
  const found = await Promise.all([failedSteps(), unansweredReinstalls()]);
  const failure = found.find(isFailure);
  if (failure) return failure;
  const stops = found.flatMap((some) => (isFailure(some) ? [] : some)).sort((one, other) => one.since.localeCompare(other.since));
  if (stops.length === 0) return [];
  const names = await organizationNames(stops.map((stop) => stop.orgId));
  return isFailure(names) ? names : stops.map((stop) => ({ ...stop, organization: names.get(stop.orgId) ?? '' }));
}

async function failedSteps(): Promise<readonly Unnamed[] | Failure> {
  const admin = createSupabaseAdminClient();
  // nosemgrep: no-admin-client-query-without-org-filter — a platform administrator's page shows every organisation's servers
  const { data, error } = await admin
    .from('ops_allocations')
    .select('server_id, org_id, stage, revision, generation, moved_at')
    .in('stage', [...FAILED_STAGES])
    .order('moved_at')
    .limit(STOPS_SHOWN);
  if (error) return readFailed('ops', 'ops_allocations', error);
  return data.map((server) => stopAt(server, FAILED_STEPS[server.stage as FailedStage], server.moved_at));
}

/** A reinstall under the server's generation of now, still unknown: one an earlier return left behind settles nothing. */
async function unansweredReinstalls(): Promise<readonly Unnamed[] | Failure> {
  const admin = createSupabaseAdminClient();
  // nosemgrep: no-admin-client-query-without-org-filter — a platform administrator's page shows every organisation's servers
  const { data: sent, error } = await admin
    .from('ops_intents')
    .select('server_id, generation, reserved_at')
    .eq('kind', 'reinstall')
    .eq('outcome', 'unknown')
    .lte('reserved_at', new Date(Date.now() - PROVIDER_HAS_MS).toISOString())
    .order('reserved_at')
    .limit(STOPS_SHOWN);
  if (error) return readFailed('ops', 'ops_intents', error);
  if (sent.length === 0) return [];

  // nosemgrep: no-admin-client-query-without-org-filter — a platform administrator's page; the servers just read, by their ids
  const { data: servers, error: unread } = await admin
    .from('ops_allocations')
    .select('server_id, org_id, revision, generation, moved_at')
    .eq('stage', 'restore_approved')
    .in('server_id', [...new Set(sent.map((reinstall) => reinstall.server_id))]);
  if (unread) return readFailed('ops', 'ops_allocations', unread);
  return servers.flatMap((server) => {
    const reinstall = sent.find(({ server_id, generation }) => server_id === server.server_id && generation === server.generation);
    return reinstall ? [stopAt(server, 'reinstall', reinstall.reserved_at)] : [];
  });
}

function stopAt(server: Standing, step: StopStep, since: string): Unnamed {
  return { serverId: server.server_id, orgId: server.org_id, revision: server.revision, step, since };
}

/** What the journal answers a word it wrote down, and one that came too late to change anything, at each door. */
const ANSWERS = {
  ops_resume: z.enum(['moved', 'stale']).transform((said) => (said === 'moved' ? 'heard' : 'late')),
  ops_reinstall_found: z.enum(['written', 'settled', 'stale']).transform((said) => (said === 'written' ? 'heard' : 'late')),
} as const;

/**
 * Say a person's word to the journal: `heard`, or `late` for a server that moved on since they were shown it, with
 * nothing changed. Null when it was not written down, which is told with the server's name. Said twice it changes
 * nothing more, so an answer the network lost is asked for again.
 */
export async function tellStop(word: StopWord): Promise<'heard' | 'late' | null> {
  const { error, answer } = await say(word);
  if (!error && answer.success) {
    // eslint-disable-next-line no-console -- reason: who sent a server on is written down, at info: nothing went wrong
    if (answer.data === 'heard') console.info(`[ops] ${word.by} looked at server ${word.serverId} at revision ${word.revision}: ${foundOf(word)}`);
    return answer.data;
  }
  const line = `[ops] a person's word on server ${word.serverId} at revision ${word.revision} was not written down (${foundOf(word)}): ${error?.message ?? "the journal's answer is not one it knows"}`;
  reportServerTrouble('ops.handover', line, 'error', { step: word.step === 'reinstall' ? 'reinstall_found' : 'resumed' });
  return null;
}

async function say(word: StopWord) {
  const admin = createSupabaseAdminClient();
  const shown = { p_server: word.serverId, p_org: word.orgId, p_seen: word.revision, p_by: word.by };
  if (word.step === 'reinstall') {
    const { data, error } = await admin.rpc('ops_reinstall_found', { ...shown, p_taken: word.taken }).setHeader(IDEMPOTENT.header, IDEMPOTENT.value);
    return { error, answer: ANSWERS.ops_reinstall_found.safeParse(data) };
  }
  const { data, error } = await admin.rpc('ops_resume', shown).setHeader(IDEMPOTENT.header, IDEMPOTENT.value);
  return { error, answer: ANSWERS.ops_resume.safeParse(data) };
}

function foundOf(word: StopWord): string {
  if (word.step !== 'reinstall') return `${word.step} goes on`;
  return word.taken ? 'the reinstall was taken' : 'the reinstall was not taken';
}
