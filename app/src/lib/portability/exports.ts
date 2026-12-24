import 'server-only';

import { z } from 'zod';

import { readFailed, saveFailed, type Failure } from '@/lib/action-result';
import { decryptSecret, encryptSecret } from '@/lib/crypto/encryption';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import type { PortabilityExportRow } from '@/types/db';

import { iso } from './limits';
import { answered, started, taken, tooSoon, type Call, type ExportAnswer, type ExportChange } from './transitions';

/**
 * ── The exports of a grant, kept ─────────────────────────────────────────────
 *
 * The record `nextStep` reads and Google's answers move (`portability_exports`, migration 0049). Before a worker
 * calls Google it takes its turn; what Google said is written only while that turn is still its own. One export runs
 * per grant, held by the database's unique index: of two workers that start one at the same moment, one is told null
 * and reads the other's. Not here yet: nothing calls it, and no call to Google is made here.
 */

const OF = 'an export';

/** The grant's latest export, or null before its first. */
export async function readLastExport(orgId: string, grantId: string): Promise<PortabilityExportRow | null | Failure> {
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin
    .from('portability_exports')
    .select('*')
    .eq('org_id', orgId)
    .eq('grant_id', grantId)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  return error ? readFailed(OF, 'portability_exports', error) : data;
}

export type Turn = {
  /** the step `nextStep` answered, for the export it was asked about */
  readonly call: Call;
  readonly last: PortabilityExportRow | null;
  readonly nowMs: number;
};

/** The right to make one call to Google: the export as this worker now holds it, or null when another moved it first. */
export async function takeTurn(orgId: string, grantId: string, { call, last, nowMs }: Turn): Promise<PortabilityExportRow | null | Failure> {
  const startsAnother = last === null || (call === 'start' && last.state !== 'asked');
  return startsAnother ? addExport(orgId, grantId, nowMs) : move(orgId, last, taken(call, last, nowMs));
}

async function addExport(orgId: string, grantId: string, nowMs: number): Promise<PortabilityExportRow | null | Failure> {
  const admin = createSupabaseAdminClient();
  const values = { org_id: orgId, grant_id: grantId, state: 'asked' as const, tries: 0, next_start_at: iso(nowMs), ...taken('start', { tries: 0, held_until: null }, nowMs) };
  const { data, error } = await admin.from('portability_exports').insert(values).select('*').maybeSingle();
  if (error?.code === '23505') return null;
  return error ? saveFailed(error) : data;
}

/** Google made a job of the export this worker holds. */
export function keepStarted(orgId: string, held: PortabilityExportRow, jobId: string, nowMs: number): Promise<PortabilityExportRow | null | Failure> {
  return move(orgId, held, started(held, jobId, nowMs));
}

/** Google said it is too soon to start one, and from when it is not. */
export function keepTooSoon(orgId: string, held: PortabilityExportRow, againMs: number, nowMs: number): Promise<PortabilityExportRow | null | Failure> {
  return move(orgId, held, tooSoon(againMs, nowMs));
}

/**
 * Google said how the export is. A call Google refuses for good (a job it no longer knows) is kept as `failed` too,
 * so the export ends in a word instead of being asked about for as long as the grant lasts.
 */
export function keepAnswer(orgId: string, held: PortabilityExportRow, answer: ExportAnswer, nowMs: number): Promise<PortabilityExportRow | null | Failure> {
  const change = answered(held, answer, nowMs);
  return move(orgId, held, { ...change, addresses_ciphertext: change.state === 'complete' ? encryptSecret(JSON.stringify(answer.urls)) : null });
}

/** The export written only as it was read (its `updated_at` is its version): null when another worker moved it since. */
async function move(orgId: string, read: PortabilityExportRow, change: ExportChange): Promise<PortabilityExportRow | null | Failure> {
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin
    .from('portability_exports')
    .update(change)
    .eq('org_id', orgId)
    .eq('id', read.id)
    .eq('updated_at', read.updated_at)
    .select('*')
    .maybeSingle();
  return error ? saveFailed(error) : data;
}

const addressList = z.array(z.string());

/** The signed addresses of a complete export, opened for the read that follows: each is as good as the videos, and goes to no log and no page. */
export function exportAddresses(kept: Pick<PortabilityExportRow, 'addresses_ciphertext'>): readonly string[] {
  return kept.addresses_ciphertext === null ? [] : addressList.parse(JSON.parse(decryptSecret(kept.addresses_ciphertext)));
}
