import 'server-only';

import { z } from 'zod';

import { isFailure, readFailed, type Failure } from '@/lib/action-result';
import { isStartFenceOn } from '@/lib/env';
import { inLanes, LANE_WIDTH } from '@/lib/net/lanes';
import { reportServerTrouble } from '@/lib/observability/server';
import { CUT_OFF_AFTER_MS } from '@/lib/publishing/cut-off';
import { shownAccountName } from '@/lib/publishing/platforms';
import { CUT_OFF } from '@/lib/publishing/reclaim';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { IDEMPOTENT } from '@/lib/supabase/fetch';
import type { OpsAllocationRow, OpsStartRow, PublicationRow, PublishingPlatform } from '@/types/db';

import { organizationNames } from './organization-names';

/**
 * ── The review of a drain (ADR-201): what only a person can settle of a server's handover ──
 *
 * A drain that leaves an effect nobody knows sends its server to a person (`drain.ts`): a post whose platform never
 * answered, or an engine that never said it was quiet. No program can look at a customer's page and see whether the
 * post is there, so a platform administrator does, on `/platform`, and says so. Their word lets go of the posts they
 * were shown and the server is drained again, counted from nothing: an engine still silent, or a post they were not
 * shown, sends it back to them.
 */

/** A clip whose send was never answered: where to look for it, and when it left. */
export type ReviewPost = { readonly platform: PublishingPlatform; readonly account: string; readonly clip: number; readonly at: string };

/** A server whose handover waits for a person, as it stood at `revision`. */
export type Review = {
  readonly serverId: string;
  readonly orgId: string;
  readonly revision: number;
  readonly organization: string;
  readonly since: string;
  /** the posts' leases, by their tickets: what the person's word lets go of */
  readonly starts: readonly string[];
  /** the publications that ended unanswered under those leases; one that left no row of its own is not among them */
  readonly posts: readonly ReviewPost[];
  /** the server's engine never said that nothing is under way there */
  readonly silent: boolean;
};

/** A person's word: the review they were shown, and who they are. */
export type ReviewEnd = Pick<Review, 'serverId' | 'orgId' | 'revision' | 'starts'> & { readonly by: string };

const REVIEWS_SHOWN = 20;
/** As many as one word may let go of (migration 0045). */
export const STARTS_MAX = 500;
const POSTS_SHOWN = 100;

type Waiting = Pick<OpsAllocationRow, 'server_id' | 'org_id' | 'revision' | 'moved_at'>;
type Start = Pick<OpsStartRow, 'id' | 'server_id' | 'kind' | 'opened_at' | 'expires_at' | 'unknown_at'>;
/** The time a lease was open, in milliseconds. */
type Span = { readonly from: number; readonly to: number };
type LeftPost = Pick<PublicationRow, 'id' | 'account_id' | 'run_id' | 'clip_number' | 'error' | 'updated_at'>;

/** The servers that wait for a person, the longest waiting first; none while the fence is off. */
export async function reviewsWaiting(): Promise<readonly Review[] | Failure> {
  if (!isStartFenceOn()) return [];
  const servers = await atReview();
  if (isFailure(servers)) return servers;
  if (servers.length === 0) return [];

  const ids = servers.map((server) => server.server_id);
  const admin = createSupabaseAdminClient();
  const [reports, starts, managed, names] = await Promise.all([
    // nosemgrep: no-admin-client-query-without-org-filter — a platform administrator's page; the servers just read, by their ids
    admin.from('ops_reports').select('server_id, revision, fact, unknown_effects').in('server_id', ids),
    // nosemgrep: no-admin-client-query-without-org-filter — a platform administrator's page; the servers just read, by their ids
    admin.from('ops_starts').select('id, server_id, kind, opened_at, expires_at, unknown_at').in('server_id', ids).order('id').limit(STARTS_MAX),
    // nosemgrep: no-admin-client-query-without-org-filter — a platform administrator's page; the servers just read, by their ids
    admin.from('managed_servers').select('id, connection_id').in('id', ids),
    organizationNames(servers.map((server) => server.org_id)),
  ]);
  if (reports.error) return readFailed('ops', 'ops_reports', reports.error);
  if (starts.error) return readFailed('ops', 'ops_starts', starts.error);
  if (managed.error) return readFailed('ops', 'managed_servers', managed.error);
  if (isFailure(names)) return names;

  const reportAt = new Map(reports.data.map((report) => [`${report.server_id} ${report.revision}`, report]));
  const connectionOf = new Map(managed.data.map((server) => [server.id, server.connection_id]));
  const open = servers.filter((server) => reportAt.get(`${server.server_id} ${server.revision}`)?.fact !== 'reviewed');

  const reviews = await inLanes(open, LANE_WIDTH, async (server): Promise<Review | Failure> => {
    const left = starts.data.filter((start) => start.server_id === server.server_id);
    const publications = left.filter((start) => start.kind === 'publication');
    const posts = await postsUnder(server.org_id, connectionOf.get(server.server_id) ?? null, publications);
    if (isFailure(posts)) return posts;
    // the move to the review added one to the revision the drain was reported at
    const counted = reportAt.get(`${server.server_id} ${server.revision - 1}`)?.unknown_effects ?? 0;
    return {
      serverId: server.server_id,
      orgId: server.org_id,
      revision: server.revision,
      organization: names.get(server.org_id) ?? '',
      since: server.moved_at,
      starts: publications.map((start) => start.id),
      posts,
      silent: counted > left.length,
    };
  });
  return reviews.find(isFailure) ?? reviews.filter((review): review is Review => !isFailure(review));
}

async function atReview(): Promise<readonly Waiting[] | Failure> {
  const admin = createSupabaseAdminClient();
  // nosemgrep: no-admin-client-query-without-org-filter — a platform administrator's page shows every organisation's handover
  const { data, error } = await admin
    .from('ops_allocations')
    .select('server_id, org_id, revision, moved_at')
    .eq('stage', 'needs_review_draining')
    .order('moved_at')
    .limit(REVIEWS_SHOWN);
  return error ? readFailed('ops', 'ops_allocations', error) : data;
}

const iso = (ms: number): string => new Date(ms).toISOString();

/**
 * The organisation's sends that never ended well and may have been left within these spans: touched within them, or
 * ended by the minute since, as cut off half way.
 */
async function leftPosts(orgId: string, spans: readonly Span[]): Promise<readonly LeftPost[] | Failure> {
  const admin = createSupabaseAdminClient();
  const first = Math.min(...spans.map((span) => span.from));
  const last = Math.max(...spans.map((span) => span.to));
  const unfinished = () =>
    admin
      .from('publications')
      .select('id, account_id, run_id, clip_number, error, updated_at')
      .eq('org_id', orgId)
      .in('status', ['failed', 'uploading'])
      .order('updated_at')
      .limit(POSTS_SHOWN);
  const [touched, endedSince] = await Promise.all([
    unfinished().gt('updated_at', iso(first)).lte('updated_at', iso(last)),
    unfinished().eq('error', CUT_OFF).gt('updated_at', iso(first + CUT_OFF_AFTER_MS)),
  ]);
  if (touched.error) return readFailed('ops', 'publications', touched.error);
  if (endedSince.error) return readFailed('ops', 'publications', endedSince.error);
  // the minute may end one while a later lease is open: both reads find it, and it is one post
  return [...new Map([...touched.data, ...endedSince.data].map((row) => [row.id, row])).values()];
}

/**
 * When a send was left under one of these leases, or null when it was under none. Its row's last touch says so, but for
 * one the minute ended as cut off: that touch came an hour or more after the send was left (`cut-off.ts`), so it was
 * left by then under the last lease open before it, and by that lease's end.
 */
function leftAt(row: LeftPost, spans: readonly Span[]): number | null {
  const touched = Date.parse(row.updated_at);
  if (row.error !== CUT_OFF) return spans.some(({ from, to }) => touched >= from && touched <= to) ? touched : null;
  const latest = touched - CUT_OFF_AFTER_MS;
  const lease = [...spans].sort((a, b) => b.from - a.from).find(({ from }) => from <= latest);
  return lease ? Math.min(latest, lease.to) : null;
}

/**
 * The publications of the server's own engine left under one of these leases and never ended well: a send that failed
 * unanswered, or one cut off in the middle. A lease names no publication, so this is where to look, and the word lets
 * go of the leases themselves.
 */
async function postsUnder(orgId: string, connectionId: string | null, leases: readonly Start[]): Promise<readonly ReviewPost[] | Failure> {
  const spans = leases.map((lease) => ({ from: Date.parse(lease.opened_at), to: Date.parse(lease.unknown_at ?? lease.expires_at) }));
  if (!connectionId || spans.length === 0) return [];
  const rows = await leftPosts(orgId, spans);
  if (isFailure(rows)) return rows;
  const under = rows.flatMap((row) => {
    const at = leftAt(row, spans);
    return at === null ? [] : [{ ...row, at: iso(at) }];
  });
  if (under.length === 0) return [];

  const admin = createSupabaseAdminClient();
  const [runs, accounts] = await Promise.all([
    admin.from('workflow_runs').select('id').eq('org_id', orgId).eq('connection_id', connectionId).in('id', [...new Set(under.map((row) => row.run_id))]),
    admin.from('publishing_accounts').select('id, platform, name, handle').eq('org_id', orgId).in('id', [...new Set(under.map((row) => row.account_id))]),
  ]);
  if (runs.error) return readFailed('ops', 'workflow_runs', runs.error);
  if (accounts.error) return readFailed('ops', 'publishing_accounts', accounts.error);
  const ofServer = new Set(runs.data.map((run) => run.id));
  const accountOf = new Map(accounts.data.map((account) => [account.id, account]));
  return under.flatMap((row) => {
    const account = accountOf.get(row.account_id);
    if (!account || !ofServer.has(row.run_id)) return [];
    return [{ platform: account.platform, account: shownAccountName(account), clip: row.clip_number, at: row.at }];
  });
}

const verdict = z.enum(['written', 'stale', 'unadopted']);

/**
 * Say a person's word to the journal, and hear its own: `written`, or `stale` for a server that moved on since they
 * were shown it, with nothing let go of. Null when it was not written down, which is told with the server's name. Said
 * twice it is one word, so an answer the network lost is asked for again.
 */
export async function endReview({ serverId, orgId, revision, starts, by }: ReviewEnd): Promise<'written' | 'stale' | null> {
  const { data, error } = await createSupabaseAdminClient()
    .rpc('ops_review', { p_server: serverId, p_org: orgId, p_seen: revision, p_by: by, p_starts: [...starts] })
    .setHeader(IDEMPOTENT.header, IDEMPOTENT.value);
  const heard = verdict.safeParse(data);
  if (!error && heard.success && heard.data !== 'unadopted') {
    // eslint-disable-next-line no-console -- reason: who ended a review is written down, at info: nothing went wrong
    if (heard.data === 'written') console.info(`[ops] ${by} ended the review of server ${serverId} at revision ${revision} (posts looked at: ${starts.length})`);
    return heard.data;
  }
  const why = error?.message ?? (heard.success ? heard.data : "the journal's answer is not one it knows");
  const line = `[ops] the review of server ${serverId} could not be ended at revision ${revision}: ${why}`;
  reportServerTrouble('ops.handover', line, 'error', { step: 'reviewed' });
  return null;
}
