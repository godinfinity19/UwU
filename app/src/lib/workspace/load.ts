import 'server-only';

import type { SupabaseClient } from '@supabase/supabase-js';

import type { StatusCache } from '@/lib/status-cache/cache';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { ABSENT_CODES } from '@/lib/supabase/sqlstate';
import { summaryCodec, type SummaryRead } from '@/lib/workspace/kept';
import { CONNECTION_COLUMNS, mapAll, mapConnection, mapInstall, mapRun, mapServer } from '@/lib/workspace/map';
import { EMPTY_WORKSPACE, type WorkspaceData, type WorkspaceTable } from '@/lib/workspace/types';
import type { Database } from '@/types/db';

/**
 * ── The one read ────────────────────────────────────────────────────────────
 *
 * `(dashboard)/layout.tsx` calls this once per request and hands the snapshot
 * to `WorkspaceProvider`; every card derives from it, so two cards can never
 * disagree because they read two different fetches (ADR-037, kept).
 *
 * Runs on the **user's** client: RLS from migration 0016 is the isolation, and
 * the explicit `org_id` filter below is the second lock — a member of two
 * workspaces must see exactly the one the org cookie selected (`getActiveOrg`),
 * not the union. The engine connections are the one exception: their rows hold
 * sealed keys, so the table answers the server alone (migration 0046, ADR-204)
 * and is read through its client, for the organization `getActiveOrg` has just
 * found the person in, by the columns a page shows.
 *
 * A table that does not exist yet is a degraded read, not a crash: the workspace
 * tables arrive in migration 0016, which the owner applies by hand (ISSUES §3),
 * so between the deploy and the paste every collection reads empty, the page
 * says part of the workspace could not be read instead of 500ing, and the
 * server log says which table and why (ADR-087).
 */

const LIMITS = { connections: 50, installs: 200, runs: 200, servers: 20 } as const;

type QueryResult = { data: unknown[] | null; error: { code?: string; message: string } | null };

export type WorkspaceLoad = {
  data: WorkspaceData;
  /** rows a mapper refused — a schema drift signal, surfaced to owners */
  dropped: number;
  /** tables that are not migrated yet (read as empty) — logged; the page gets only a flag */
  degraded: WorkspaceTable[];
  /** errors that were neither absence nor success — logged and flagged, never swallowed */
  failed: { table: WorkspaceTable; message: string }[];
  /** the engine connections are unknown, not none: no page may say that no engine is connected */
  connectionsUnread: boolean;
  /** the installs are unknown, not none: nothing may be offered as if they were none */
  installsUnread: boolean;
  /** the same of the runs: no page may say that nothing has run */
  runsUnread: boolean;
  /** the same of the managed servers */
  serversUnread: boolean;
  /** when the collections were read from the database, which a kept summary carries with it */
  loadedAt: string;
  /** the cache was down for this read: what nobody is waiting for should give way (`lib/live/event-reread.ts`) */
  isShedding: boolean;
};

async function read(
  table: WorkspaceTable,
  run: () => PromiseLike<QueryResult>,
  degraded: WorkspaceTable[],
  failed: WorkspaceLoad['failed'],
): Promise<unknown[]> {
  const { data, error } = await run();
  if (error) {
    /* the page says only that part of the workspace could not be read
       (ADR-087); which table, which code and what the database said belong
       here, in the server log, for whoever runs the installation */
    if (error.code && ABSENT_CODES.has(error.code)) {
      degraded.push(table);
      console.warn('[workspace] table not migrated, read as empty:', table, error.code);
    } else {
      failed.push({ table, message: error.message });
      console.warn('[workspace] read failed:', table, error.code ?? '', error.message);
    }
    return [];
  }
  return data ?? [];
}

type Collections = SummaryRead<{ degraded: WorkspaceTable[]; failed: WorkspaceLoad['failed'] }>;

/** The organization's four collections, as the database answers them now. */
async function readCollections(supabase: SupabaseClient<Database>, orgId: string): Promise<Collections> {
  const degraded: WorkspaceTable[] = [];
  const failed: WorkspaceLoad['failed'] = [];
  const server = createSupabaseAdminClient();
  /* before the queries, so the rows are never older than they are said to be */
  const readAt = new Date().toISOString();

  const [connectionRows, installRows, runRows, serverRows] = await Promise.all([
    read(
      'engine_connections',
      () =>
        server
          .from('engine_connections')
          .select(CONNECTION_COLUMNS)
          .eq('org_id', orgId)
          .order('created_at', { ascending: true })
          .limit(LIMITS.connections),
      degraded,
      failed,
    ),
    read(
      'workflow_installs',
      () =>
        supabase
          .from('workflow_installs')
          .select('*')
          .eq('org_id', orgId)
          .neq('status', 'removed')
          .order('installed_at', { ascending: false })
          .limit(LIMITS.installs),
      degraded,
      failed,
    ),
    read(
      'workflow_runs',
      () =>
        supabase
          .from('workflow_runs')
          .select('*')
          .eq('org_id', orgId)
          .order('started_at', { ascending: false, nullsFirst: false })
          .limit(LIMITS.runs),
      degraded,
      failed,
    ),
    read(
      'managed_servers',
      () =>
        supabase
          .from('managed_servers')
          .select('*')
          .eq('org_id', orgId)
          .order('requested_at', { ascending: false })
          .limit(LIMITS.servers),
      degraded,
      failed,
    ),
  ]);

  const connections = mapAll(connectionRows, mapConnection);
  const installs = mapAll(installRows, mapInstall);
  const runs = mapAll(runRows, mapRun);
  const servers = mapAll(serverRows, mapServer);

  const dropped = connections.dropped + installs.dropped + runs.dropped + servers.dropped;
  if (dropped > 0) {
    console.warn('[workspace] rows refused by the mappers:', { connections: connections.dropped, installs: installs.dropped, runs: runs.dropped, servers: servers.dropped });
  }

  return {
    data: { connections: connections.items, installs: installs.items, runs: runs.items, servers: servers.items },
    dropped,
    readAt,
    degraded,
    failed,
    isWhole: degraded.length === 0 && failed.length === 0,
  };
}

const countMembers = (supabase: SupabaseClient<Database>, orgId: string) =>
  supabase.from('memberships').select('user_id', { count: 'exact', head: true }).eq('org_id', orgId);

/** A cache of the collections, for the role the page is drawn for. The session, organization and role come first. */
export type Kept = { readonly role: string; readonly cache: StatusCache };

export async function loadWorkspace(supabase: SupabaseClient<Database>, orgId: string, kept?: Kept): Promise<WorkspaceLoad> {
  const read = () => readCollections(supabase, orgId);
  let isShedding = false;
  const collections = kept
    ? kept.cache.remember({ orgId, role: kept.role }, summaryCodec(orgId, { degraded: [], failed: [] }), read, {
        /* asked after the rows: someone put out of the organization meanwhile reads it as empty, which is not it. It
           carries a signal so that the database answers: Next answers a page's identical requests from the first one
           unless they carry one, and the count below, which may have come before the rows, is the same request */
        mayKeep: async () => ((await countMembers(supabase, orgId).abortSignal(new AbortController().signal)).count ?? 0) > 0,
        onDown: () => { isShedding = true; },
      })
    : read();
  const [{ data: found, dropped, degraded, failed, readAt }, members] = await Promise.all([collections, countMembers(supabase, orgId)]);

  const data: WorkspaceData = {
    ...EMPTY_WORKSPACE,
    ...found,
    memberCount: members.count ?? EMPTY_WORKSPACE.memberCount,
  };

  const unread = new Set<string>([...degraded, ...failed.map(({ table }) => table)]);
  return {
    data,
    dropped,
    degraded,
    failed,
    connectionsUnread: unread.has('engine_connections'),
    installsUnread: unread.has('workflow_installs'),
    runsUnread: unread.has('workflow_runs'),
    serversUnread: unread.has('managed_servers'),
    loadedAt: readAt,
    isShedding,
  };
}
