import 'server-only';

import { readFailed, saveFailed, type Failure } from '@/lib/action-result';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { oneLine } from '@/lib/text';
import type { PublicationRow, PublicationStatus } from '@/types/db';

/**
 * ── What was published, where ────────────────────────────────────────────────
 *
 * One row per clip per account (migration 0020, ADR-108), unique on the two, so a clip reaches an account
 * once. A failed one is tried again in its own row; any other is left as it is. The server's only: every
 * function creates the service-role client itself and filters by the organisation it is given.
 */

/** A publication as a page may see it. */
export type Publication = {
  readonly id: string;
  readonly accountId: string;
  readonly runId: string;
  readonly clipNumber: number;
  readonly status: PublicationStatus;
  readonly permalink: string | null;
  readonly error: string | null;
  readonly updatedAt: string;
};

const VISIBLE = 'id, account_id, run_id, clip_number, status, permalink, error, updated_at';

type VisibleRow = Pick<PublicationRow, 'id' | 'account_id' | 'run_id' | 'clip_number' | 'status' | 'permalink' | 'error' | 'updated_at'>;

function visible(row: VisibleRow): Publication {
  return {
    id: row.id,
    accountId: row.account_id,
    runId: row.run_id,
    clipNumber: row.clip_number,
    status: row.status,
    permalink: row.permalink,
    error: row.error,
    updatedAt: row.updated_at,
  };
}

/** Every publication of one run, oldest first. */
export async function listPublications(orgId: string, runId: string): Promise<readonly Publication[] | Failure> {
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin
    .from('publications')
    .select(VISIBLE)
    .eq('org_id', orgId)
    .eq('run_id', runId)
    .order('created_at', { ascending: true });
  if (error) return readFailed('publishing', 'publications', error);
  return ((data ?? []) as VisibleRow[]).map(visible);
}

export type Claim = { readonly kind: 'claimed'; readonly id: string } | { readonly kind: 'already'; readonly status: PublicationStatus };

export type ClaimInput = {
  readonly orgId: string;
  readonly userId: string;
  readonly accountId: string;
  readonly runId: string;
  readonly clipNumber: number;
  readonly caption: string;
};

/** A clip claimed for one account: a new row, or a failed one tried again; the one already on its way or up is left as it is. */
export async function claimPublication(input: ClaimInput): Promise<Claim | Failure> {
  const admin = createSupabaseAdminClient();
  const { data: existing, error: readError } = await admin
    .from('publications')
    .select('id, status')
    .eq('org_id', input.orgId)
    .eq('account_id', input.accountId)
    .eq('run_id', input.runId)
    .eq('clip_number', input.clipNumber)
    .maybeSingle();
  if (readError) return readFailed('publishing', 'publications', readError);

  const fresh = {
    status: 'uploading' as const,
    caption: input.caption,
    error: null,
    external_id: null,
    container_id: null,
    permalink: null,
    published_at: null,
    published_by: input.userId,
  };
  if (existing) {
    if (existing.status !== 'failed') return { kind: 'already', status: existing.status };
    const { error } = await admin.from('publications').update(fresh).eq('org_id', input.orgId).eq('id', existing.id).eq('status', 'failed');
    return error ? saveFailed(error) : { kind: 'claimed', id: existing.id };
  }

  const id = crypto.randomUUID();
  const { error } = await admin.from('publications').insert({
    id,
    org_id: input.orgId,
    account_id: input.accountId,
    run_id: input.runId,
    clip_number: input.clipNumber,
    ...fresh,
  });
  // a second click that raced the first lost to the unique key: the first one is on its way
  if (error?.code === '23505') return { kind: 'already', status: 'uploading' };
  return error ? saveFailed(error) : { kind: 'claimed', id };
}

export type Settled = Partial<Pick<PublicationRow, 'status' | 'external_id' | 'container_id' | 'permalink' | 'published_at'>> & {
  readonly error?: string | null;
};

/** What became of a publication, written on its row. */
export async function settlePublication(orgId: string, id: string, settled: Settled): Promise<Failure | null> {
  const admin = createSupabaseAdminClient();
  const values = settled.error ? { ...settled, error: oneLine(settled.error).slice(0, 400) } : settled;
  const { error } = await admin.from('publications').update(values).eq('org_id', orgId).eq('id', id);
  return error ? saveFailed(error) : null;
}

/** The run's publications that a platform is still processing, with what is needed to ask it about them. */
export type InFlight = Pick<PublicationRow, 'id' | 'account_id' | 'external_id' | 'container_id' | 'updated_at'>;

export async function publicationsInFlight(orgId: string, runId: string): Promise<readonly InFlight[] | Failure> {
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin
    .from('publications')
    .select('id, account_id, external_id, container_id, updated_at')
    .eq('org_id', orgId)
    .eq('run_id', runId)
    .eq('status', 'processing');
  if (error) return readFailed('publishing', 'publications', error);
  return (data ?? []) as InFlight[];
}
