import 'server-only';

import { fail, isFailure, readFailed, saveFailed, type Failure } from '@/lib/action-result';
import type { MessageKey } from '@/lib/messages';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { oneLine } from '@/lib/text';
import type { PublicationRow, PublicationStatus } from '@/types/db';

import { mayTakeOver } from './reclaim';

/**
 * ── What was published, where ────────────────────────────────────────────────
 *
 * One row per clip per account (migration 0020, ADR-108), unique on the two, so a clip reaches an account
 * once. A failed one is tried again in its own row; any other is left as it is. The server's only: every
 * function creates the service-role client itself and filters by the organisation it is given.
 */

/** A publication as a page may see it: never its options' words beyond what it shows, never a platform's id. */
export type Publication = {
  readonly id: string;
  readonly accountId: string;
  readonly runId: string;
  readonly clipNumber: number;
  readonly status: PublicationStatus;
  readonly permalink: string | null;
  readonly error: string | null;
  /** when it goes out, for one waiting for its time (ADR-117) */
  readonly scheduledFor: string | null;
  readonly updatedAt: string;
};

const VISIBLE = 'id, account_id, run_id, clip_number, status, permalink, error, scheduled_for, updated_at';

type VisibleRow = Pick<PublicationRow, 'id' | 'account_id' | 'run_id' | 'clip_number' | 'status' | 'permalink' | 'error' | 'scheduled_for' | 'updated_at'>;

function visible(row: VisibleRow): Publication {
  return {
    id: row.id,
    accountId: row.account_id,
    runId: row.run_id,
    clipNumber: row.clip_number,
    status: row.status,
    permalink: row.permalink,
    error: row.error,
    scheduledFor: row.scheduled_for ?? null,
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
  /** what the publish window asked for this account's platform (ADR-117) */
  readonly options?: Readonly<Record<string, unknown>>;
  /** when it goes out; null to go now */
  readonly scheduledFor?: string | null;
  /** `scheduled` for one the control plane holds until its time, `uploading` for one sent now */
  readonly status?: 'uploading' | 'scheduled';
  /** whether nobody chose this publication: an automation's timeline sends it, and one cut off half way is left to a person */
  readonly alone: boolean;
};

/** What the one who lost a claim is told: what the row is now, or that it left with its account. */
async function takenByAnother(input: ClaimInput): Promise<Claim | Failure> {
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin
    .from('publications')
    .select('status')
    .eq('org_id', input.orgId)
    .eq('account_id', input.accountId)
    .eq('run_id', input.runId)
    .eq('clip_number', input.clipNumber)
    .maybeSingle();
  if (error) return readFailed('publishing', 'publications', error);
  return data ? { kind: 'already', status: data.status } : fail('err.notFound');
}

/**
 * A clip claimed for one account: a new row, or one that failed or was called off taken over; the one already on
 * its way, waiting for its time or up is left as it is. Of any number who ask at one moment, one is told `claimed`.
 */
export async function claimPublication(input: ClaimInput): Promise<Claim | Failure> {
  const admin = createSupabaseAdminClient();
  const { data: existing, error: readError } = await admin
    .from('publications')
    .select('id, status, error')
    .eq('org_id', input.orgId)
    .eq('account_id', input.accountId)
    .eq('run_id', input.runId)
    .eq('clip_number', input.clipNumber)
    .maybeSingle();
  if (readError) return readFailed('publishing', 'publications', readError);

  const fresh = {
    status: input.status ?? ('uploading' as const),
    caption: input.caption,
    options: input.options ?? {},
    scheduled_for: input.scheduledFor ?? null,
    ab_test_id: null,
    error: null,
    external_id: null,
    container_id: null,
    permalink: null,
    published_at: null,
    published_by: input.userId,
  };
  if (existing) {
    if (!mayTakeOver(existing, input.alone)) return { kind: 'already', status: existing.status };
    const { data: taken, error } = await admin
      .from('publications')
      .update(fresh)
      .eq('org_id', input.orgId)
      .eq('id', existing.id)
      .eq('status', existing.status)
      .select('id');
    if (error) return saveFailed(error);
    // PostgREST reports no error for an update that matched nothing: only the row handed back says this call won
    return (taken ?? []).length > 0 ? { kind: 'claimed', id: existing.id } : takenByAnother(input);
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
  // a second click that raced the first lost to the unique key
  if (error?.code === '23505') return takenByAnother(input);
  return error ? saveFailed(error) : { kind: 'claimed', id };
}

/**
 * A clip's publication to one account that ended because the account was unlinked while its platform still held the
 * container: its last step may have been sent and only the answer lost (BUG-71). Null when there is none.
 */
export async function unlinkedSend(
  orgId: string,
  accountId: string,
  runId: string,
  clipNumber: number,
): Promise<{ readonly id: string; readonly containerId: string } | null | Failure> {
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin
    .from('publications')
    .select('id, status, error, container_id')
    .eq('org_id', orgId)
    .eq('account_id', accountId)
    .eq('run_id', runId)
    .eq('clip_number', clipNumber)
    .maybeSingle();
  if (error) return readFailed('publishing', 'publications', error);
  if (data?.status !== 'failed' || data.error !== 'pub.err.unlinked' || !data.container_id) return null;
  return { id: data.id, containerId: data.container_id };
}

export type Settled = Partial<Pick<PublicationRow, 'status' | 'external_id' | 'container_id' | 'permalink' | 'published_at' | 'ab_test_id'>> & {
  readonly error?: string | null;
};

/** What became of a publication, written on its row. */
export async function settlePublication(orgId: string, id: string, settled: Settled): Promise<Failure | null> {
  const admin = createSupabaseAdminClient();
  const values = settled.error ? { ...settled, error: oneLine(settled.error).slice(0, 400) } : settled;
  const { error } = await admin.from('publications').update(values).eq('org_id', orgId).eq('id', id);
  return error ? saveFailed(error) : null;
}

/**
 * The run's publications a platform still holds, with what is needed to ask it about them, and the words and options
 * a post made only once its platform is ready is made with (an X post waits for X to process its video).
 */
export type InFlight = Pick<
  PublicationRow,
  'id' | 'account_id' | 'status' | 'external_id' | 'container_id' | 'ab_test_id' | 'scheduled_for' | 'updated_at' | 'caption' | 'options'
>;

const IN_FLIGHT = 'id, account_id, status, external_id, container_id, ab_test_id, scheduled_for, updated_at, caption, options';

/**
 * Whether a platform holds the publication and may be asked about it now: one it is processing, and one it holds
 * for a time once that time has come, a Facebook Reel scheduled for later or an A/B test that starts later (asked
 * before then, a Reel scheduled four weeks ahead would be asked about forty thousand times for nothing). A test
 * started at once has no time and is asked about from the start. A publication the control plane itself holds
 * until its time (no platform id yet) is the scheduler's to start, not to ask about.
 */
function askableNow(row: InFlight, nowMs: number): boolean {
  if (row.status === 'processing') return true;
  const due = row.scheduled_for ? Date.parse(row.scheduled_for) <= nowMs : false;
  if (row.status === 'testing') return row.scheduled_for === null || due;
  return row.status === 'scheduled' && row.external_id !== null && due;
}

export async function publicationsInFlight(orgId: string, runId: string, nowMs: number): Promise<readonly InFlight[] | Failure> {
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin
    .from('publications')
    .select(IN_FLIGHT)
    .eq('org_id', orgId)
    .eq('run_id', runId)
    .in('status', ['processing', 'testing', 'scheduled']);
  if (error) return readFailed('publishing', 'publications', error);
  return ((data ?? []) as InFlight[]).filter((row) => askableNow(row, nowMs));
}

/** A publication that has not ended: it waits for its time, is on its way, or its platform still works on it. */
export const UNENDED: readonly PublicationStatus[] = ['scheduled', 'uploading', 'processing', 'testing'];
/** Rows asked for in one read. Supabase's API answers with at most its "Max rows" (1000 unless changed), so a page shorter than this proves nothing. */
const ROWS_PER_READ = 1000;
/** Runs named in one read: a hundred ids keep its address a few kilobytes long. */
const RUNS_PER_READ = 100;

/** A publication that has not ended, as a removal reads it: which account and run it is of, and who holds it. */
export type UnendedRow = Pick<PublicationRow, 'id' | 'run_id' | 'account_id' | 'status' | 'external_id' | 'options'>;

const UNENDED_COLUMNS = 'id, run_id, account_id, status, external_id, options';

/**
 * The organisation's publications that have not ended, of these accounts or of all its accounts, read page after
 * page in order of id, each page after the last id of the one before (keyset), until a page comes back empty: none
 * is cut off at the API's row limit, whatever that limit is set to.
 */
async function readUnended(orgId: string, accountIds: readonly string[] | null): Promise<UnendedRow[] | Failure> {
  const admin = createSupabaseAdminClient();
  const found: UnendedRow[] = [];
  for (let after: string | null = null; ; ) {
    let query = admin.from('publications').select(UNENDED_COLUMNS).eq('org_id', orgId).in('status', UNENDED);
    if (accountIds) query = query.in('account_id', accountIds);
    if (after) query = query.gt('id', after);
    const { data, error } = await query.order('id').limit(ROWS_PER_READ);
    if (error) return readFailed('publishing', 'publications', error);
    const page = (data ?? []) as UnendedRow[];
    const last = page.at(-1);
    if (!last) return found;
    found.push(...page);
    after = last.id;
  }
}

/** Which of these publications have not ended; read for the daily sweep of kept covers (`cover-sweep.ts`). */
export async function unendedAmong(orgId: string, publicationIds: readonly string[]): Promise<ReadonlySet<string> | Failure> {
  if (publicationIds.length === 0) return new Set();
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin.from('publications').select('id').eq('org_id', orgId).in('id', publicationIds).in('status', UNENDED);
  if (error) return readFailed('publishing', 'publications', error);
  return new Set(((data ?? []) as Array<Pick<PublicationRow, 'id'>>).map((row) => row.id));
}

/**
 * These accounts' publications that have not ended. Read before the accounts are removed: their publications leave
 * with them (0020's cascade), and what is kept outside the database for one of them, a cover, does not; and read for
 * the removal's window, which says what goes with it (`leaving.ts`, W-170).
 */
export function unendedRowsOf(orgId: string, accountIds: readonly string[]): Promise<readonly UnendedRow[] | Failure> {
  return readUnended(orgId, accountIds);
}

/** The ids of these accounts' publications that have not ended (`unendedRowsOf`). */
export async function unendedOf(orgId: string, accountIds: readonly string[]): Promise<readonly string[] | Failure> {
  const unended = await readUnended(orgId, accountIds);
  return isFailure(unended) ? unended : unended.map((row) => row.id);
}

/** The ids of the publications that have not ended on the runs of an engine connection (`unendedRowsOfConnection`). */
export async function unendedOfConnection(orgId: string, connectionId: string): Promise<readonly string[] | Failure> {
  const unended = await unendedRowsOfConnection(orgId, connectionId);
  return isFailure(unended) ? unended : unended.map((row) => row.id);
}

/**
 * The publications that have not ended on the runs of an engine connection. Read before the connection is removed:
 * its runs leave with it (0016's cascade), and their publications with them (0020's).
 */
export async function unendedRowsOfConnection(orgId: string, connectionId: string): Promise<readonly UnendedRow[] | Failure> {
  const unended = await readUnended(orgId, null);
  if (isFailure(unended)) return unended;
  const runs = [...new Set(unended.map((row) => row.run_id))];
  const ofConnection = new Set<string>();
  const admin = createSupabaseAdminClient();
  for (let from = 0; from < runs.length; from += RUNS_PER_READ) {
    const { data, error } = await admin
      .from('workflow_runs')
      .select('id')
      .eq('org_id', orgId)
      .eq('connection_id', connectionId)
      .in('id', runs.slice(from, from + RUNS_PER_READ));
    if (error) return readFailed('publishing', 'workflow_runs', error);
    for (const run of (data ?? []) as Array<{ id: string }>) ofConnection.add(run.id);
  }
  return unended.filter((row) => ofConnection.has(row.run_id));
}

/**
 * The right to ask a platform about a publication now, taken once (ADR-117): the row's last touch moves only if
 * nobody moved it since it was read, so a page's call and the minute's that read it together ask once, and an
 * Instagram container is never published twice. The touch is also what sends the row to the back of the minute's
 * line and what Instagram's once-a-minute check reads. False when another call took it first or it moved on.
 */
export async function claimCheck(orgId: string, item: InFlight, now: string): Promise<boolean | Failure> {
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin
    .from('publications')
    // the table's trigger moves updated_at as well; written here, the claim does not rest on the trigger alone
    .update({ status: item.status, updated_at: now })
    .eq('org_id', orgId)
    .eq('id', item.id)
    .eq('status', item.status)
    .eq('updated_at', item.updated_at)
    .select('id');
  if (error) return saveFailed(error);
  return (data ?? []).length > 0;
}

/** One publication of an organisation, as cancelling it needs it. */
export async function readPublication(orgId: string, id: string): Promise<(InFlight & Pick<PublicationRow, 'run_id'>) | null | Failure> {
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin.from('publications').select(`${IN_FLIGHT}, run_id`).eq('org_id', orgId).eq('id', id).maybeSingle();
  if (error) return readFailed('publishing', 'publications', error);
  return (data ?? null) as (InFlight & Pick<PublicationRow, 'run_id'>) | null;
}

/** A schedule called off while it still waits; nothing else is touched. `moved` when it no longer waits. */
export async function cancelWaiting(orgId: string, id: string): Promise<'cancelled' | 'moved' | Failure> {
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin
    .from('publications')
    .update({ status: 'cancelled' })
    .eq('org_id', orgId)
    .eq('id', id)
    .eq('status', 'scheduled')
    .select('id');
  if (error) return saveFailed(error);
  return (data ?? []).length > 0 ? 'cancelled' : 'moved';
}

// ── the scheduler's own reads (ADR-117): every organisation's, each row then handled in its own organisation ──

/** A publication the scheduler acts on, with the organisation it belongs to and the error it keeps. */
export type Scheduled = InFlight & Pick<PublicationRow, 'org_id' | 'run_id' | 'clip_number' | 'published_by' | 'error'>;

const SCHEDULED = `${IN_FLIGHT}, org_id, run_id, clip_number, published_by, error`;

/** What a held publication keeps as its error while it waits for its platform's limit (ADR-158). */
export const WAITED_FOR_LIMIT = 'pub.err.limit' satisfies MessageKey;

/**
 * A claimed publication sent back to wait, for its platform (ADR-158) or its server (ADR-199): scheduled again for the
 * time it waits until, keeping what it waits for as its error. Only the row this claim holds is moved.
 */
export async function sendBackToWait(orgId: string, id: string, until: string, why: MessageKey): Promise<Failure | null> {
  const admin = createSupabaseAdminClient();
  const { error } = await admin
    .from('publications')
    .update({ status: 'scheduled', scheduled_for: until, error: why })
    .eq('org_id', orgId)
    .eq('id', id)
    .eq('status', 'uploading');
  return error ? saveFailed(error) : null;
}

/** The publications the control plane holds whose time has come, the oldest first: ids only, each started apart. */
export async function dueToStart(now: string, limit: number): Promise<readonly string[] | Failure> {
  const admin = createSupabaseAdminClient();
  // nosemgrep: no-admin-client-query-without-org-filter — the scheduler serves every organisation; each id is then claimed and published within its own row's organisation
  const { data, error } = await admin
    .from('publications')
    .select('id')
    .eq('status', 'scheduled')
    .is('external_id', null)
    .lte('scheduled_for', now)
    .order('scheduled_for', { ascending: true })
    .limit(limit);
  if (error) return readFailed('publishing', 'publications', error);
  return (data ?? []).map((row) => row.id as string);
}

/**
 * A due publication taken for sending, once: the update succeeds for the first claim and finds nothing for any
 * other (a queue may deliver a message twice, two minutes may overlap). Null when another claim took it.
 */
export async function claimDue(id: string, now: string): Promise<Scheduled | null | Failure> {
  const admin = createSupabaseAdminClient();
  // nosemgrep: no-admin-client-query-without-org-filter — the scheduler claims one row by its id; the row carries its organisation and every step after is scoped by it
  const { data, error } = await admin
    .from('publications')
    .update({ status: 'uploading' })
    .eq('id', id)
    .eq('status', 'scheduled')
    .is('external_id', null)
    .lte('scheduled_for', now)
    .select(SCHEDULED);
  if (error) return saveFailed(error);
  return ((data ?? [])[0] as Scheduled | undefined) ?? null;
}

/**
 * The publications a platform holds, across organisations, the least recently asked first (`claimCheck` sends a
 * row it asks about to the back): the ones it is processing, the A/B tests it runs since they were made, and what
 * it held for a time that has come (a Reel, a test that started later). Nothing held for a time still to come is
 * read, so it can never crowd out the rest (`askableNow` is the same rule for a page's call).
 */
export async function heldAcrossOrgs(now: string, limit: number): Promise<readonly Scheduled[] | Failure> {
  const admin = createSupabaseAdminClient();
  // nosemgrep: no-admin-client-query-without-org-filter — the scheduler moves every organisation's publications; each row is then read and written within its own organisation
  const moving = await admin
    .from('publications')
    .select(SCHEDULED)
    .eq('status', 'processing')
    .order('updated_at', { ascending: true })
    .limit(limit);
  if (moving.error) return readFailed('publishing', 'publications', moving.error);
  // nosemgrep: no-admin-client-query-without-org-filter — the A/B tests Meta runs since they were made, in every organisation; each is then read and written within its own
  const testing = await admin
    .from('publications')
    .select(SCHEDULED)
    .eq('status', 'testing')
    .is('scheduled_for', null)
    .order('updated_at', { ascending: true })
    .limit(limit);
  if (testing.error) return readFailed('publishing', 'publications', testing.error);
  // nosemgrep: no-admin-client-query-without-org-filter — what Meta held for a time that has come (a Reel, a test), in every organisation; each is then read and written within its own
  const released = await admin
    .from('publications')
    .select(SCHEDULED)
    .in('status', ['scheduled', 'testing'])
    .not('external_id', 'is', null)
    .lte('scheduled_for', now)
    .order('updated_at', { ascending: true })
    .limit(limit);
  if (released.error) return readFailed('publishing', 'publications', released.error);
  const rows = [...(moving.data ?? []), ...(testing.data ?? []), ...(released.data ?? [])] as Scheduled[];
  return rows.sort((a, b) => Date.parse(a.updated_at) - Date.parse(b.updated_at)).slice(0, limit);
}

/**
 * An organisation's publications, the most recently touched first, for the Processing page (ADR-122): a clip on its
 * way is seen there as it is seen under its card, from the same rows. Bounded: the page shows what moves and what
 * ended lately, never a history.
 */
export async function recentPublications(orgId: string, limit: number): Promise<readonly Publication[] | Failure> {
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin
    .from('publications')
    .select(VISIBLE)
    .eq('org_id', orgId)
    .order('updated_at', { ascending: false })
    .limit(limit);
  if (error) return readFailed('publishing', 'publications', error);
  return ((data ?? []) as VisibleRow[]).map(visible);
}
