import 'server-only';

import { z } from 'zod';

import { isFailure } from '@/lib/action-result';
import { removeConnection } from '@/lib/engines/removal';
import { reportServerTrouble } from '@/lib/observability/server';
import { disconnectPublishingAccount } from '@/lib/publishing/disconnect';
import { LET_GO_AT_ONCE } from '@/lib/publishing/kept-covers';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { INVALID_PARAMETER_VALUE, OBJECT_IN_USE, RESTRICT_VIOLATION } from '@/lib/supabase/sqlstate';
import type { ClipFileRow, ErasureFate } from '@/types/db';

/**
 * ── An account erased (PRD-61, ADR-195) ──────────────────────────────────────────────────────────────────────────
 *
 * What a person asks for with "Delete my account" (GLOSSARY: Erasure), run by the platform administrator. The database
 * says what becomes of each organization of the account and erases their rows in one transaction (`erasure_plan`,
 * `erase_account`, 0038), and refuses while anything that lives outside it is still connected. This module lets those
 * go first, through the doors the product's own Disconnect buttons use, then asks the database, then deletes the
 * account at Supabase Auth, whose cascade takes its profile.
 *
 * A saga run forward to its end: what it lets go of is what the person asked to have gone, so nothing is compensated.
 * Each step reads what is left and lets it go, and a step that finds nothing goes on, so a run stopped by a failure is
 * finished by planning it again and running what the plan now says: the same organizations until the database has
 * erased them, none after. Nothing is let go of while the plan refuses or holds an organization, is not the one the
 * administrator confirmed, or an organization to erase has a server that is not retired: a server is let go of by its
 * own ending, never here. Every line this module writes in a run names its job and the account, a plan's lines the
 * account, and none its address; a run's first line names the platform administrator who asked for it. The doors it
 * goes through write their own lines, as they do for their buttons.
 */

/** What an organization to erase still holds outside the database. */
export type Connected = {
  /** the accounts it connected itself: an Instagram account goes with its Page */
  readonly publishing: number;
  readonly engines: number;
  /** the files of its clips in storage */
  readonly clipFiles: number;
  /** servers that are not retired, which the erasure waits for */
  readonly servers: number;
};

export type PlannedOrganization = {
  readonly id: string;
  readonly name: string;
  readonly fate: ErasureFate;
  /** what is let go of first, for an organization it erases */
  readonly connected: Connected | null;
};

export type ErasurePlan = {
  readonly account: { readonly id: string; readonly email: string | null };
  readonly organizations: readonly PlannedOrganization[];
};

/** Why no plan was read: no account answers to the words, two answer to the address (name it by its id), or a read failed. */
export type NoPlan = { readonly unplanned: 'no-account' | 'two-accounts' | 'unread' };

/** A step of the erasure, in the order it runs. */
export type ErasureStep = 'plan' | 'publishing' | 'engines' | 'clip-files' | 'database' | 'account';

/** Why an erasure stopped where a person must look: a refusing or held organization, another plan, a running server. */
export type ErasureStop = 'refused' | 'held' | 'changed' | 'servers';

export type Erasure = { readonly job: string } & (
  | { readonly kind: 'erased'; readonly erased: number; readonly left: number }
  | { readonly kind: 'stopped'; readonly why: ErasureStop }
  | { readonly kind: 'failed'; readonly step: ErasureStep }
);

/** The most rows one read answers with (PostgREST's `max_rows`): a plan, an organization's accounts or engines. */
const ROWS_AT_ONCE = 1000;
/** How many reads of clip files one run lets go of before the database's own check sends it round again. */
const FILE_ROUNDS = 20;
/** The private bucket the clip era kept its files in (0006). */
const CLIP_BUCKET = 'clips';
const CLIP_FILE_COLUMNS = ['storage_path', 'thumb_storage_path'] as const;
/** A count without the rows. */
const COUNT = { count: 'exact', head: true } as const;
/** The longest address Auth keeps, with room to spare. */
const ADDRESS_MAX = 320;

const idSchema = z.string().uuid();
const orderSchema = z.object({ account: idSchema, erase: z.array(idSchema).max(ROWS_AT_ONCE), by: idSchema });
const fatesSchema = z.array(z.object({ org_id: idSchema, fate: z.enum(['erase', 'held', 'leave', 'refuse']) })).max(ROWS_AT_ONCE);
const addressSchema = z.string().trim().toLowerCase().min(3).max(ADDRESS_MAX).includes('@');

type Fates = z.infer<typeof fatesSchema>;

/** A line for the log at its ordinary level: a step the erasure took. */
// eslint-disable-next-line no-console -- reason: an erasure's steps are written down as they happen, at info, not as warnings
const note = (line: string): void => console.info(line);
type Account = ErasurePlan['account'];
/** Where a step's line is written: a run's say names its job and the account, a plan's the account it plans. */
type Say = (line: string) => void;
type Outcome<T> = T | { readonly kind: 'stopped'; readonly why: ErasureStop } | { readonly kind: 'failed'; readonly step: ErasureStep };

/** The account the words name, by its id or by the address it signed up with, and what becomes of each organization. */
export async function planErasure(who: string): Promise<ErasurePlan | NoPlan> {
  const account = await findAccount(who);
  if ('unplanned' in account) return account;
  const say: Say = (line) => console.error(`[erasure] planning account ${account.id}: ${line}`);
  const fates = await readFates(account.id, say);
  if (!fates) return { unplanned: 'unread' };
  const names = await namesOf(fates.map((row) => row.org_id), say);
  if (!names) return { unplanned: 'unread' };
  const organizations: PlannedOrganization[] = [];
  for (const row of fates) {
    const connected = row.fate === 'erase' ? await connectedIn(row.org_id, say) : null;
    if (row.fate === 'erase' && !connected) return { unplanned: 'unread' };
    organizations.push({ id: row.org_id, name: names.get(row.org_id) ?? '', fate: row.fate, connected });
  }
  return { account, organizations };
}

/**
 * The account erased as its confirmed plan says: the organizations in `erase` are the ones the administrator was shown
 * to erase, and `by` is that administrator's user id, the run's first line. Answers its job, the id its log lines carry.
 */
export async function eraseAccount(order: {
  readonly account: string;
  readonly erase: readonly string[];
  readonly by: string;
}): Promise<Erasure> {
  const job = crypto.randomUUID();
  const parsed = orderSchema.safeParse(order);
  if (!parsed.success) return { job, kind: 'stopped', why: 'changed' };
  const { account, erase, by } = parsed.data;
  const say: Say = (line) => note(`[erasure] ${job} account ${account}: ${line}`);
  say(`asked by administrator ${by}`);
  const end = (outcome: Outcome<{ readonly kind: 'erased'; readonly erased: number; readonly left: number }>): Erasure =>
    finish(job, account, outcome);

  const ready = await readyToLetGo(account, erase, say);
  if (ready !== true) return end(ready);
  for (const orgId of erase) {
    const step = await letGoOutside(orgId, say);
    if (step) return end({ kind: 'failed', step });
  }
  const erased = await eraseInDatabase(account, erase, say);
  if (erased.kind !== 'erased') return end(erased);
  const deleted = await deleteAccount(account, say);
  return end(deleted ? erased : { kind: 'failed', step: 'account' });
}

/** The run's last line, and a failure told to the tracker without the account: the log has it. */
function finish(job: string, account: string, outcome: Outcome<{ readonly kind: 'erased'; readonly erased: number; readonly left: number }>): Erasure {
  const line = `[erasure] ${job} account ${account}`;
  if (outcome.kind === 'erased') note(`${line}: erased ${outcome.erased} organization(s), left ${outcome.left}`);
  if (outcome.kind === 'stopped') console.warn(`${line}: stopped, ${outcome.why}`);
  if (outcome.kind === 'failed') {
    console.error(`${line}: failed at ${outcome.step}; planned and run again, it goes on from what is left`);
    reportServerTrouble('account.erasure', `[erasure] ${job} failed at ${outcome.step}`, 'error', { step: outcome.step });
  }
  return { job, ...outcome };
}

/** Whether the plan read now is the one confirmed and lets everything go: nothing refused or held, no server running. */
async function readyToLetGo(account: string, erase: readonly string[], say: Say): Promise<Outcome<true>> {
  const fates = await readFates(account, say);
  if (!fates) return { kind: 'failed', step: 'plan' };
  if (fates.some((row) => row.fate === 'refuse')) return { kind: 'stopped', why: 'refused' };
  if (fates.some((row) => row.fate === 'held')) return { kind: 'stopped', why: 'held' };
  const planned = fates.filter((row) => row.fate === 'erase').map((row) => row.org_id);
  if (!sameIds(planned, erase)) return { kind: 'stopped', why: 'changed' };
  for (const orgId of erase) {
    const running = await runningServers(orgId, say);
    if (running === null) return { kind: 'failed', step: 'plan' };
    if (running > 0) return { kind: 'stopped', why: 'servers' };
  }
  return true;
}

/** Whether the confirmed list is the plan's: the plan names each organization once, so the same length and every one of them confirmed is the same list. */
const sameIds = (planned: readonly string[], confirmed: readonly string[]): boolean =>
  planned.length === confirmed.length && planned.every((id) => confirmed.includes(id));

/** One organization's publishing accounts, engines and clip files let go; the step that failed, if one did. */
async function letGoOutside(orgId: string, say: Say): Promise<ErasureStep | null> {
  if (!(await disconnectAccounts(orgId, say))) return 'publishing';
  if (!(await removeEngines(orgId, say))) return 'engines';
  if (!(await deleteClipFiles(orgId, say))) return 'clip-files';
  return null;
}

/** Every account the organization connected, disconnected as its Disconnect button does; one already gone is gone. */
async function disconnectAccounts(orgId: string, say: Say): Promise<boolean> {
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin.from('publishing_accounts').select('id').eq('org_id', orgId).is('parent_id', null).limit(ROWS_AT_ONCE);
  if (error) return failed(say, `the publishing accounts of organization ${orgId}`, error, false);
  for (const { id } of (data ?? []) as Array<{ id: string }>) {
    const removed = await disconnectPublishingAccount(orgId, id);
    if (isFailure(removed) && removed.key !== 'err.notFound') {
      say(`publishing account ${id} of organization ${orgId} was not disconnected: ${removed.key}`);
      return false;
    }
  }
  say(`disconnected ${data?.length ?? 0} publishing account(s) of organization ${orgId}`);
  return true;
}

/** Every engine connection of the organization removed as its Remove button does; one already gone is gone. */
async function removeEngines(orgId: string, say: Say): Promise<boolean> {
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin.from('engine_connections').select('id').eq('org_id', orgId).limit(ROWS_AT_ONCE);
  if (error) return failed(say, `the engines of organization ${orgId}`, error, false);
  for (const { id } of (data ?? []) as Array<{ id: string }>) {
    const removed = await removeConnection(orgId, id);
    if (removed !== true && removed.key !== 'err.notFound') {
      say(`engine connection ${id} of organization ${orgId} was not removed: ${removed.key}`);
      return false;
    }
  }
  say(`removed ${data?.length ?? 0} engine connection(s) of organization ${orgId}`);
  return true;
}

/** The organization's clip files deleted from storage, then forgotten by their clips, a read at a time. */
async function deleteClipFiles(orgId: string, say: Say): Promise<boolean> {
  let deleted = 0;
  for (const column of CLIP_FILE_COLUMNS) {
    for (let round = 0; round < FILE_ROUNDS; round += 1) {
      const files = await deleteOneRead(orgId, column, say);
      if (files === null) return false;
      deleted += files;
      if (files < ROWS_AT_ONCE) break;
    }
  }
  say(`deleted ${deleted} clip file(s) of organization ${orgId}`);
  return true;
}

type ClipFileColumn = (typeof CLIP_FILE_COLUMNS)[number];

/** One read of clips whose file in this column is kept: the files deleted, then the column forgotten; how many. */
async function deleteOneRead(orgId: string, column: ClipFileColumn, say: Say): Promise<number | null> {
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin
    .from('clips')
    .select('id, storage_path, thumb_storage_path')
    .eq('org_id', orgId)
    .not(column, 'is', null)
    .limit(ROWS_AT_ONCE);
  if (error) return failed(say, `the clip files of organization ${orgId}`, error, null);
  const clips = data ?? [];
  if (clips.length === 0) return 0;
  for (let from = 0; from < clips.length; from += LET_GO_AT_ONCE) {
    const paths = clips.slice(from, from + LET_GO_AT_ONCE).flatMap((clip) => clip[column] ?? []);
    const { error: refused } = await admin.storage.from(CLIP_BUCKET).remove(paths);
    if (refused) {
      say(`the clip files of organization ${orgId} were not deleted: ${refused.message}`);
      return null;
    }
  }
  const ids = clips.map((clip) => clip.id);
  const { error: unwritten } = await admin.from('clips').update(forgotten(column)).eq('org_id', orgId).in('id', ids);
  if (unwritten) return failed(say, `the clips of organization ${orgId}, once their files were deleted,`, unwritten, null);
  return clips.length;
}

/** The write that forgets a clip's file in this column once the file is deleted. */
const forgotten = (column: ClipFileColumn): Partial<ClipFileRow> =>
  column === 'storage_path' ? { storage_path: null } : { thumb_storage_path: null };

/** The database's erasure, by the confirmed list; its refusals read as the outcome they mean. */
async function eraseInDatabase(account: string, erase: readonly string[], say: Say): Promise<Outcome<{ readonly kind: 'erased'; readonly erased: number; readonly left: number }>> {
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin.rpc('erase_account', { p_account: account, p_erase: [...erase] });
  if (error) {
    say(`the database did not erase: ${error.code ?? ''} ${error.message}`);
    const stop = DATABASE_STOPS.get(error.code ?? '');
    return stop ? { kind: 'stopped', why: stop } : { kind: 'failed', step: 'database' };
  }
  const answer = erasedSchema.safeParse(data);
  if (!answer.success) return { kind: 'failed', step: 'database' };
  say(`the database erased ${answer.data.erased.length} organization(s) and left ${answer.data.left.length}`);
  return { kind: 'erased', erased: answer.data.erased.length, left: answer.data.left.length };
}

/** What the database's refusals mean, by SQLSTATE; any other, a connection let go of meanwhile included, is run again. */
const DATABASE_STOPS: ReadonlyMap<string, ErasureStop> = new Map([
  [OBJECT_IN_USE, 'refused'],
  [RESTRICT_VIOLATION, 'held'],
  [INVALID_PARAMETER_VALUE, 'changed'],
]);

const erasedSchema = z.object({ erased: z.array(idSchema).max(ROWS_AT_ONCE), left: z.array(idSchema).max(ROWS_AT_ONCE) });

/** The account deleted at Auth, its profile with it; an account Auth no longer has is deleted already. */
async function deleteAccount(account: string, say: Say): Promise<boolean> {
  const admin = createSupabaseAdminClient();
  const { error } = await admin.auth.admin.deleteUser(account);
  if (error && error.status !== NOT_FOUND) {
    say(`the account itself was not deleted: ${error.status ?? ''} ${error.message}`);
    return false;
  }
  say(error ? 'the account itself was already gone' : 'the account itself was deleted');
  return true;
}

const NOT_FOUND = 404;

/** The account the words name: an id Auth knows, or the address of one profile. */
async function findAccount(who: string): Promise<Account | NoPlan> {
  const id = idSchema.safeParse(who.trim());
  if (id.success) return accountById(id.data);
  const address = addressSchema.safeParse(who);
  if (!address.success) return { unplanned: 'no-account' };
  const admin = createSupabaseAdminClient();
  // nosemgrep: no-admin-client-query-without-org-filter — an account is found by its address across organisations; only the platform administrator reaches this
  const { data, error } = await admin.from('profiles').select('user_id').eq('email', address.data).limit(2);
  if (error) {
    console.error(`[erasure] an account could not be looked up by its address: ${error.code ?? ''} ${error.message}`);
    return { unplanned: 'unread' };
  }
  const found = (data ?? []) as Array<{ user_id: string }>;
  if (found.length > 1) return { unplanned: 'two-accounts' };
  return found[0] ? accountById(found[0].user_id) : { unplanned: 'no-account' };
}

async function accountById(id: string): Promise<Account | NoPlan> {
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin.auth.admin.getUserById(id);
  if (error) {
    if (error.status === NOT_FOUND) return { unplanned: 'no-account' };
    console.error(`[erasure] account ${id} could not be read at Auth: ${error.status ?? ''} ${error.message}`);
    return { unplanned: 'unread' };
  }
  return { id, email: data.user?.email ?? null };
}

/** Each organization of the account and its fate, as the database plans it now; null when it could not be read. */
async function readFates(account: string, say: Say): Promise<Fates | null> {
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin.rpc('erasure_plan', { p_account: account });
  if (error) return failed(say, 'the plan', error, null);
  const fates = fatesSchema.safeParse(data);
  if (!fates.success) say('the plan the database answered was not a plan');
  return fates.success ? fates.data : null;
}

/** The organizations' names, by id; null when they could not be read. */
async function namesOf(ids: readonly string[], say: Say): Promise<ReadonlyMap<string, string> | null> {
  if (ids.length === 0) return new Map();
  const admin = createSupabaseAdminClient();
  // nosemgrep: no-admin-client-query-without-org-filter — the account's own organizations, named by its plan: their ids are the filter
  const { data, error } = await admin.from('organizations').select('id, name').in('id', [...ids]);
  if (error) return failed(say, `the names of ${ids.length} organization(s)`, error, null);
  return new Map(((data ?? []) as Array<{ id: string; name: string }>).map((row) => [row.id, row.name]));
}

/** What an organization to erase still holds outside the database; null when a count could not be read. */
async function connectedIn(orgId: string, say: Say): Promise<Connected | null> {
  const admin = createSupabaseAdminClient();
  const [publishing, engines, files, thumbs, servers] = await Promise.all([
    counted(say, `the publishing accounts of organization ${orgId}`, admin.from('publishing_accounts').select('id', COUNT).eq('org_id', orgId).is('parent_id', null)),
    counted(say, `the engines of organization ${orgId}`, admin.from('engine_connections').select('id', COUNT).eq('org_id', orgId)),
    counted(say, `the clip files of organization ${orgId}`, admin.from('clips').select('id', COUNT).eq('org_id', orgId).not('storage_path', 'is', null)),
    counted(say, `the clip thumbnails of organization ${orgId}`, admin.from('clips').select('id', COUNT).eq('org_id', orgId).not('thumb_storage_path', 'is', null)),
    runningServers(orgId, say),
  ]);
  if (publishing === null || engines === null || files === null || thumbs === null || servers === null) return null;
  return { publishing, engines, clipFiles: files + thumbs, servers };
}

/** How many servers of the organization are not retired: the erasure waits for each to end on its own. */
function runningServers(orgId: string, say: Say): Promise<number | null> {
  const admin = createSupabaseAdminClient();
  return counted(say, `the servers of organization ${orgId}`, admin.from('managed_servers').select('id', COUNT).eq('org_id', orgId).neq('status', 'retired'));
}

type Count = PromiseLike<{ readonly count: number | null; readonly error: { readonly code?: string; readonly message: string } | null }>;

/** How many rows a count found; null, with a line in the log, when it could not count. */
async function counted(say: Say, what: string, query: Count): Promise<number | null> {
  const { count, error } = await query;
  return error ? failed(say, what, error, null) : (count ?? 0);
}

/** A read or write the erasure stands on failed: the log says which, and the step stops with the answer it stops on. */
function failed<T extends false | null>(say: Say, what: string, error: { readonly code?: string; readonly message: string }, stop: T): T {
  say(`${what} could not be read or written: ${error.code ?? ''} ${error.message}`);
  return stop;
}
