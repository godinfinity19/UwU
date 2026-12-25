import 'server-only';

import { fail, isFailure, readFailed, saveFailed, type Failure } from '@/lib/action-result';
import { discardPlainDrafts } from '@/lib/automation/clip-drafts';
import { decryptSecret, encryptSecret } from '@/lib/crypto/encryption';
import { publishLive } from '@/lib/live/publish';
import type { MetaPage } from '@/lib/meta/login';
import type { MessageKey } from '@/lib/messages';
import { inLanes, LANE_WIDTH } from '@/lib/net/lanes';
import { reportServerTrouble } from '@/lib/observability/server';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { oneLine } from '@/lib/text';
import { youtubeChannelLink } from '@/lib/youtube/ids';
import type { PublishingAccountRow, PublishingAccountStatus, PublishingPlatform, WorkflowRunRow } from '@/types/db';

import { accountPictureRoute, isAccountPictureUrl } from './account-picture-url';
import { letLeavingCoversGo } from './kept-covers';
import { platformErrorKey, platformLogLine, type PlatformError } from './platform-error';
import { PLATFORM_ORDER } from './platforms';
import { unendedOf } from './publications';
import { renewalFor } from './renewal';
import type { HeldTokens, SignInPlatform } from './sign-in/types';
import { tellNotSetUp } from './telling';
import type { TokenRenewal, TokenSet } from './tokens';

/**
 * ── The accounts an organisation publishes to ────────────────────────────────
 *
 * `publishing_accounts` is the server's only (migration 0020, ADR-108): every function here creates the
 * service-role client itself and filters by the organisation it is given, which the caller took from the
 * person's session after checking their capability. What leaves for a page is never a token.
 */

/** An account as a page may see it: never a token, and never an address on the platform's servers but the account's own page. */
export type PublishingAccount = {
  readonly id: string;
  readonly platform: PublishingPlatform;
  readonly name: string;
  readonly handle: string | null;
  /** the Page an Instagram account publishes through */
  readonly parentId: string | null;
  readonly status: PublishingAccountStatus;
  /** an Instagram account its Page no longer has linked to it: kept with its records, and nothing goes to it */
  readonly unlinked: boolean;
  readonly connectedAt: string;
  /** where a page reads the account's picture: its picture route on this origin (a YouTube channel's, 0030); null when it has none */
  readonly picture: string | null;
  /** the account's own page on its platform, where its logo links (a YouTube channel's page); null for the others */
  readonly link: string | null;
};

const VISIBLE = 'id, platform, external_id, name, handle, parent_id, status, last_error, connected_at, picture_url';

type VisibleRow = Pick<PublishingAccountRow, 'id' | 'platform' | 'external_id' | 'name' | 'handle' | 'parent_id' | 'status' | 'last_error' | 'connected_at' | 'picture_url'>;

/**
 * What an account keeps as its error while it is unlinked from its Page. It is kept rather than removed (the owner's
 * word, 2026-12-25): linking it again brings it back with its records, and only a person's Disconnect removes it.
 */
const UNLINKED = 'pub.err.unlinked' satisfies MessageKey;

const isUnlinked = (row: Pick<PublishingAccountRow, 'status' | 'last_error'>): boolean => row.status === 'error' && row.last_error === UNLINKED;

/** An account's own page on its platform: a YouTube channel's, from its id; null for the others. */
export function accountLinkOf(platform: PublishingPlatform, externalId: string): string | null {
  return platform === 'youtube' ? youtubeChannelLink(externalId) : null;
}

function visible(row: VisibleRow): PublishingAccount {
  return {
    id: row.id,
    platform: row.platform,
    name: row.name,
    handle: row.handle,
    parentId: row.parent_id,
    status: row.status,
    unlinked: isUnlinked(row),
    connectedAt: row.connected_at,
    picture: row.picture_url !== null ? accountPictureRoute(row.id) : null,
    link: accountLinkOf(row.platform, row.external_id),
  };
}

const orderOf = (platform: PublishingPlatform): number => (PLATFORM_ORDER as readonly string[]).indexOf(platform);

/** The organisation's accounts in the platforms' order (Pages first), each platform's by when it was connected. */
export async function listAccounts(orgId: string): Promise<readonly PublishingAccount[] | Failure> {
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin.from('publishing_accounts').select(VISIBLE).eq('org_id', orgId).order('connected_at', { ascending: true });
  if (error) return readFailed('publishing', 'publishing_accounts', error);
  const rows = (data ?? []) as VisibleRow[];
  return [...rows].sort((a, b) => orderOf(a.platform) - orderOf(b.platform)).map(visible);
}

/** The most of a name kept: Meta's own limit on a Page's name is far below it. */
export const NAME_MAX = 200;
export const HANDLE_MAX = 100;

type Kept = { readonly id: string };

/**
 * One account written: updated where the organisation already has it, added otherwise. Its name, handle and picture
 * were read from the platform just now (`identity_at`), and its sign-in works again (`error_since` cleared).
 */
async function keepAccount(
  orgId: string,
  values: Omit<PublishingAccountRow, 'id' | 'org_id' | 'connected_at' | 'updated_at' | 'last_error' | 'status' | 'identity_at' | 'error_since'>,
): Promise<Kept | Failure> {
  const admin = createSupabaseAdminClient();
  const { data: existing, error: readError } = await admin
    .from('publishing_accounts')
    .select('id')
    .eq('org_id', orgId)
    .eq('platform', values.platform)
    .eq('external_id', values.external_id)
    .maybeSingle();
  if (readError) return readFailed('publishing', 'publishing_accounts', readError);

  const nowIso = new Date().toISOString();
  const fresh = { ...values, status: 'connected' as const, last_error: null, error_since: null, connected_at: nowIso, identity_at: nowIso };
  if (existing) {
    const { error } = await admin.from('publishing_accounts').update(fresh).eq('org_id', orgId).eq('id', existing.id);
    return error ? saveFailed(error) : { id: existing.id };
  }
  const id = crypto.randomUUID();
  const { error } = await admin.from('publishing_accounts').insert({ id, org_id: orgId, ...fresh });
  return error ? saveFailed(error) : { id };
}

export type KeptPage = { readonly page: string; readonly instagram: string | null };

/** This Page's Instagram accounts, all but the one linked to it now, marked unlinked: their key is used no more. */
async function unlinkInstagram(orgId: string, pageId: string, linkedId: string | null): Promise<Failure | null> {
  const admin = createSupabaseAdminClient();
  let update = admin.from('publishing_accounts').update({ status: 'error', last_error: UNLINKED }).eq('org_id', orgId).eq('platform', 'instagram').eq('parent_id', pageId);
  if (linkedId) update = update.neq('external_id', linkedId);
  const { error } = await update;
  return error ? saveFailed(error) : null;
}

/**
 * A chosen Page and the Instagram account linked to it, each with the Page's token sealed. An Instagram account the
 * Page had and no longer has stays, with its publications, as unlinked.
 */
export async function keepMetaPage(orgId: string, userId: string, page: MetaPage): Promise<KeptPage | Failure> {
  if (!page.access_token) return fail('pub.meta.cannot');
  const token = encryptSecret(page.access_token);
  const name = oneLine(page.name ?? page.id).slice(0, NAME_MAX);

  const kept = await keepAccount(orgId, {
    platform: 'facebook',
    external_id: page.id,
    name,
    handle: null,
    picture_url: null,
    parent_id: null,
    token_ciphertext: token,
    token_expires_at: null,
    refresh_ciphertext: null,
    refresh_expires_at: null,
    connected_by: userId,
  });
  if ('ok' in kept) return kept;

  const linked = page.instagram_business_account;
  const unmarked = await unlinkInstagram(orgId, kept.id, linked?.id ?? null);
  if (unmarked) return unmarked;
  if (!linked) return { page: name, instagram: null };
  const handle = linked.username ? oneLine(linked.username).slice(0, HANDLE_MAX) : null;
  const instagram = await keepAccount(orgId, {
    platform: 'instagram',
    external_id: linked.id,
    name: handle ?? name,
    handle,
    picture_url: null,
    parent_id: kept.id,
    token_ciphertext: token,
    token_expires_at: null,
    refresh_ciphertext: null,
    refresh_expires_at: null,
    connected_by: userId,
  });
  if ('ok' in instagram) return instagram;
  return { page: name, instagram: handle ?? name };
}

/** An account a person signed in to through its platform's own OAuth (YouTube, TikTok…), and the sign-in's tokens. */
export type SignedInAccount = {
  readonly platform: SignInPlatform;
  readonly externalId: string;
  readonly name: string;
  readonly handle: string | null;
  /** the address of the account's picture (a YouTube channel's), kept only on the platform's picture hosts */
  readonly picture?: string | null;
  readonly tokens: TokenSet;
};

/**
 * A channel or an account kept with its tokens sealed, the refresh token too where the platform hands one out (Vimeo's
 * token lasts on its own and comes with none); connected again, it takes the new ones, and its name, handle and picture
 * as the platform describes them now.
 */
export async function keepSignedInAccount(orgId: string, userId: string, account: SignedInAccount): Promise<{ readonly id: string; readonly name: string } | Failure> {
  const name = oneLine(account.name).slice(0, NAME_MAX) || account.externalId;
  const { accessToken, accessExpiresAt, refreshToken, refreshExpiresAt } = account.tokens;
  const kept = await keepAccount(orgId, {
    platform: account.platform,
    external_id: account.externalId,
    name,
    handle: account.handle ? oneLine(account.handle).slice(0, HANDLE_MAX) : null,
    picture_url: account.picture && isAccountPictureUrl(account.picture) ? account.picture : null,
    parent_id: null,
    token_ciphertext: encryptSecret(accessToken),
    token_expires_at: accessExpiresAt,
    refresh_ciphertext: refreshToken === null ? null : encryptSecret(refreshToken),
    refresh_expires_at: refreshToken === null ? null : refreshExpiresAt,
    connected_by: userId,
  });
  return 'ok' in kept ? kept : { id: kept.id, name };
}

/** An account removed, with the tokens its platform's grant is revoked with afterwards (each platform's provider picks one). */
export type Removed = { readonly name: string; readonly platform: PublishingPlatform; readonly tokens: HeldTokens };

/** The accounts that hang from this one, by id: a Page's Instagram accounts. Null when they could not be read. */
async function hangingFrom(orgId: string, parentId: string): Promise<readonly string[] | null> {
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin.from('publishing_accounts').select('id').eq('org_id', orgId).eq('parent_id', parentId);
  if (error) {
    // the log has why; the line that follows it there says whose cover may be left
    readFailed('publishing', 'publishing_accounts', error);
    return null;
  }
  return ((data ?? []) as Array<Pick<PublishingAccountRow, 'id'>>).map((row) => row.id);
}

/** The accounts that go when this one is removed: itself and those that hang from it. Null when they could not be read. */
export async function accountsLeavingWith(orgId: string, accountId: string): Promise<readonly string[] | null> {
  const hanging = await hangingFrom(orgId, accountId);
  return hanging && [accountId, ...hanging];
}

/**
 * The publications that may hold a kept cover when these accounts go (ADR-151): theirs that have not ended. Read
 * before the accounts are deleted, since their publications leave with them (0020's cascade). Null when the accounts
 * or the publications could not be read.
 */
async function coverHolders(orgId: string, leaving: readonly string[] | null): Promise<readonly string[] | null> {
  if (!leaving) return null;
  if (leaving.length === 0) return [];
  const waiting = await unendedOf(orgId, leaving);
  return isFailure(waiting) ? null : waiting;
}

/** The most runs whose facts are forgotten in one go: a hundred ids keep an address a few kilobytes long. */
export const RUNS_PER_FORGET = 100;

/** A run as forgetting what it was told of its video needs it: its id, and what it was asked to do. */
export type RunAsAsked = Pick<WorkflowRunRow, 'id' | 'request'>;

/**
 * What YouTube said of these runs' videos, forgotten in their organisation (YouTube's policies III.E.4); how many runs
 * forgot it. The drafts still in our plain words go first, since they carry the title and are found by their run; then
 * each run loses the title, the channel and the owner record it was started with. Its video's id, its file and its
 * choices stay: "already worked on" is read from them. A run that could not be written, or whose request changed since
 * it was read, is as it was, for the next try to find. At most `RUNS_PER_FORGET` runs.
 */
export async function forgetRunFacts(orgId: string, runs: readonly RunAsAsked[]): Promise<number> {
  const discarded = await discardPlainDrafts(orgId, runs.map((run) => run.id));
  if (typeof discarded !== 'number') return 0;
  const written = await inLanes(runs, LANE_WIDTH, (run) => forgetOneRun(orgId, run));
  const forgotten = written.filter(Boolean).length;
  if (discarded + forgotten > 0) await publishLive(orgId, 'runs');
  return forgotten;
}

async function forgetOneRun(orgId: string, run: RunAsAsked): Promise<boolean> {
  const { owner: _owner, ...asked } = run.request as Record<string, unknown>;
  const admin = createSupabaseAdminClient();
  let update = admin.from('workflow_runs').update({ request: { ...asked, title: null, channel: null } }).eq('org_id', orgId).eq('id', run.id);
  // the one thing added to a kept request: its upload arrived whole (`api/clips/[run]/source`); it is not written over
  if (asked.fileWhole === undefined) update = update.is('request->>fileWhole', null);
  const { data, error } = await update.select('id');
  if (error) console.warn(`[publishing] what run ${run.id} was told of its video could not be forgotten: ${error.code ?? ''} ${error.message}`);
  return (data ?? []).length === 1;
}

/**
 * What the organisation's runs were told of a YouTube channel's videos, forgotten before the channel goes: a Disconnect
 * cut in the middle leaves the channel there, and a second press finishes it. Disconnect is never refused for it: what
 * could not be forgotten is in the log, and goes with its age (`lib/automation/kept-facts.ts`).
 */
async function forgetChannelRuns(orgId: string, accountId: string): Promise<void> {
  const admin = createSupabaseAdminClient();
  const { data: account, error } = await admin.from('publishing_accounts').select('platform, external_id').eq('org_id', orgId).eq('id', accountId).maybeSingle();
  if (error) readFailed('publishing', 'publishing_accounts', error);
  else if (account?.platform !== 'youtube') return;
  if (account && (await forgetRunsOf(orgId, account.external_id))) return;
  console.warn(`[publishing] the runs of channel ${accountId} may keep what YouTube said of its videos until they are 29 days old`);
}

/** Every run whose owner record names the channel, forgotten a page at a time; false when some could not be. */
async function forgetRunsOf(orgId: string, channelId: string): Promise<boolean> {
  const admin = createSupabaseAdminClient();
  // a run forgotten is not found again; a page that moves nothing is read once more, since its requests may have changed
  for (let stalled = false; ; ) {
    const { data, error } = await admin.from('workflow_runs').select('id, request').eq('org_id', orgId).eq('request->owner->>channelId', channelId).limit(RUNS_PER_FORGET);
    if (error) {
      readFailed('publishing', 'workflow_runs', error);
      return false;
    }
    const runs = (data ?? []) as RunAsAsked[];
    if (runs.length === 0) return true;
    const moved = (await forgetRunFacts(orgId, runs)) > 0;
    if (!moved && stalled) return false;
    stalled = !moved;
  }
}

/**
 * One account removed, with the Instagram account that hangs from it and every publication of both (0020's cascade),
 * and the covers kept for those publications let go once the account is gone. A person's Disconnect is never refused
 * for a picture: when the publications could not be read first, the account goes all the same, and the log says so.
 * A YouTube channel takes with it what the runs were told of its videos (`forgetChannelRuns`).
 */
export async function removeAccount(orgId: string, accountId: string): Promise<Removed | Failure> {
  const holders = await coverHolders(orgId, await accountsLeavingWith(orgId, accountId));
  await forgetChannelRuns(orgId, accountId);
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin
    .from('publishing_accounts')
    .delete()
    .eq('org_id', orgId)
    .eq('id', accountId)
    .select('name, platform, token_ciphertext, refresh_ciphertext');
  if (error) return saveFailed(error);
  const removed = (data ?? []) as Array<Pick<PublishingAccountRow, 'name' | 'platform' | 'token_ciphertext' | 'refresh_ciphertext'>>;
  const row = removed[0];
  if (!row) return fail('err.notFound');
  await letLeavingCoversGo(orgId, holders, `account ${accountId}`);
  const tokens = { access: decryptSecret(row.token_ciphertext), refresh: row.refresh_ciphertext ? decryptSecret(row.refresh_ciphertext) : null };
  return { name: row.name, platform: row.platform, tokens };
}

/** An account of the organisation with a token it can be used with now, for the call that follows. */
export type ReachableAccount = {
  readonly id: string;
  readonly platform: PublishingPlatform;
  readonly externalId: string;
  readonly name: string;
  /** an Instagram account's or a TikTok account's username; a YouTube channel's handle */
  readonly handle: string | null;
  readonly token: string;
  /** for Instagram, the Page row it publishes through */
  readonly parentId: string | null;
};

const REACH = 'id, platform, external_id, name, handle, parent_id, token_ciphertext, token_expires_at, refresh_ciphertext, refresh_expires_at, status, last_error';

type ReachRow = Pick<
  PublishingAccountRow,
  'id' | 'platform' | 'external_id' | 'name' | 'handle' | 'parent_id' | 'token_ciphertext' | 'token_expires_at' | 'refresh_ciphertext' | 'refresh_expires_at' | 'status' | 'last_error'
>;

/** A token is renewed this long before it ends, so it never ends in the middle of an upload's first call. */
const RENEW_MARGIN_MS = 5 * 60_000;
/** How long a call refused by a refresh token another call has just replaced waits before reading the new one. */
const RENEWAL_SETTLE_MS = 1500;

async function readReachRow(orgId: string, accountId: string): Promise<ReachRow | null | Failure> {
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin.from('publishing_accounts').select(REACH).eq('org_id', orgId).eq('id', accountId).maybeSingle();
  if (error) return readFailed('publishing', 'publishing_accounts', error);
  return (data ?? null) as ReachRow | null;
}

const lastsPast = (expiresAt: string | null, nowMs: number): boolean => expiresAt !== null && Date.parse(expiresAt) - nowMs > RENEW_MARGIN_MS;

/**
 * An account and a token it can be used with now. A short-lived token close to its end is renewed first (Google,
 * TikTok); one the platform no longer renews marks the account, so the page asks for a new sign-in.
 */
export async function reachAccount(orgId: string, accountId: string, nowMs: number = Date.now()): Promise<ReachableAccount | Failure> {
  const row = await readReachRow(orgId, accountId);
  if (row === null) return fail('err.notFound');
  if (isFailure(row)) return row;
  if (row.status !== 'connected') return fail(isUnlinked(row) ? UNLINKED : 'pub.err.expired');
  const token = await usableToken(orgId, row, nowMs);
  if (typeof token !== 'string') return token;
  return { id: row.id, platform: row.platform, externalId: row.external_id, name: row.name, handle: row.handle, token, parentId: row.parent_id };
}

async function usableToken(orgId: string, row: ReachRow, nowMs: number): Promise<string | Failure> {
  const renewal = renewalFor(row.platform);
  if (renewal.kind === 'lasting' || lastsPast(row.token_expires_at, nowMs)) return decryptSecret(row.token_ciphertext);
  if (renewal.kind === 'not-set-up') {
    tellNotSetUp(row.platform, renewal.missing);
    return fail('pub.err.notSetUp');
  }
  const sealedRefresh = row.refresh_ciphertext;
  if (!sealedRefresh || (row.refresh_expires_at !== null && Date.parse(row.refresh_expires_at) <= nowMs)) {
    await markExpired(orgId, row.id, 'the refresh token has ended');
    return fail('pub.err.expired');
  }
  const renewed = await renewal.renew(decryptSecret(sealedRefresh), nowMs);
  if (!renewed.ok) return renewalRefused(orgId, row, sealedRefresh, renewed.error, nowMs);
  await keepRenewal(orgId, row, sealedRefresh, renewed.value);
  return renewed.value.accessToken;
}

/** How many times a renewal is written over a row that keeps changing, before it is given up. */
const KEEP_ATTEMPTS = 3;

/**
 * A renewal written only over the refresh token it was made from, so a renewal never overwrites a newer one. The key
 * rotation seals that same token again without changing it, so a write that matched nothing reads the row and goes
 * over the new envelope. A renewal that could not be written is still good for this call, and the server's log says
 * it was not kept: the next renewal then finds the account's refresh token as it was.
 */
async function keepRenewal(orgId: string, row: ReachRow, sealedRefresh: string, renewal: TokenRenewal): Promise<void> {
  const admin = createSupabaseAdminClient();
  const values = {
    token_ciphertext: encryptSecret(renewal.accessToken),
    token_expires_at: renewal.accessExpiresAt,
    ...(renewal.refreshToken ? { refresh_ciphertext: encryptSecret(renewal.refreshToken), refresh_expires_at: renewal.refreshExpiresAt } : {}),
  };
  const notKept = (why: string): void => console.warn(`[publishing] a renewed ${row.platform} token could not be kept: ${why}`);
  let held = sealedRefresh;
  for (let attempt = 1; attempt <= KEEP_ATTEMPTS; attempt += 1) {
    const { data, error } = await admin.from('publishing_accounts').update(values).eq('org_id', orgId).eq('id', row.id).eq('refresh_ciphertext', held).select('id');
    if (error) return notKept(oneLine(error.message));
    if ((data ?? []).length > 0) return;
    const now = await readReachRow(orgId, row.id);
    if (now && isFailure(now)) return notKept('its row could not be read again');
    // the account left, or a newer sign-in stands: nothing of this renewal is to be written
    if (!now?.refresh_ciphertext || decryptSecret(now.refresh_ciphertext) !== decryptSecret(sealedRefresh)) return;
    held = now.refresh_ciphertext;
  }
  notKept('its row kept changing');
}

/**
 * A renewal the platform refused. Another call may have renewed first with the same refresh token (TikTok then
 * refuses it, having replaced it), so the row is read again, after a moment, before the account is marked: a refresh
 * token other than the one this call sent means another call kept a newer grant.
 */
async function renewalRefused(orgId: string, row: ReachRow, sentRefresh: string, error: PlatformError, nowMs: number): Promise<string | Failure> {
  for (const wait of [0, RENEWAL_SETTLE_MS]) {
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
    const now = await readReachRow(orgId, row.id);
    if (now && !isFailure(now) && now.refresh_ciphertext !== sentRefresh && lastsPast(now.token_expires_at, nowMs)) {
      return decryptSecret(now.token_ciphertext);
    }
  }
  if (error.kind === 'expired') {
    await markExpired(orgId, row.id, error.detail);
    return fail('pub.err.expired');
  }
  reportServerTrouble('publishing.account', `[publishing] a ${row.platform} sign-in could not be renewed: ${platformLogLine(error)}`, 'warning', { platform: row.platform, kind: error.kind });
  return fail(platformErrorKey(error));
}

/**
 * An account whose token its platform no longer accepts: marked, so the page asks for a new sign-in instead of failing
 * every clip, and the time it stopped working kept the first time only (`error_since`), so what is kept of a channel
 * whose sign-in cannot be renewed is deleted in time (`freshness.ts`).
 */
export async function markExpired(orgId: string, accountId: string, detail: string): Promise<void> {
  const admin = createSupabaseAdminClient();
  const { error } = await admin
    .from('publishing_accounts')
    .update({ status: 'error', last_error: oneLine(detail).slice(0, 400) })
    .eq('org_id', orgId)
    .eq('id', accountId)
    // one already unusable keeps its reason: a late refusal must not turn "unlinked" into "sign in again"
    .eq('status', 'connected');
  if (error) {
    console.warn('[publishing] could not mark an account expired:', error.message);
    return;
  }
  const { error: sinceError } = await admin
    .from('publishing_accounts')
    .update({ error_since: new Date().toISOString() })
    .eq('org_id', orgId)
    .eq('id', accountId)
    .is('error_since', null);
  if (sinceError) console.warn('[publishing] could not note when an account stopped working:', sinceError.message);
}

/** The address of an account's picture, read in the organisation that asks; null for an account that is not its own or has none. */
export async function accountPictureOf(orgId: string, accountId: string): Promise<string | null | Failure> {
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin.from('publishing_accounts').select('picture_url').eq('org_id', orgId).eq('id', accountId).maybeSingle();
  if (error) return readFailed('an account picture', 'publishing_accounts', error);
  return (data?.picture_url as string | null | undefined) ?? null;
}
