import 'server-only';

import { fail, readFailed, saveFailed, type Failure } from '@/lib/action-result';
import { decryptSecret, encryptSecret } from '@/lib/crypto/encryption';
import type { MetaPage } from '@/lib/meta/login';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { oneLine } from '@/lib/text';
import type { PublishingAccountRow, PublishingAccountStatus, PublishingPlatform } from '@/types/db';

/**
 * ── The accounts an organisation publishes to ────────────────────────────────
 *
 * `publishing_accounts` is the server's only (migration 0020, ADR-107): every function here creates the
 * service-role client itself and filters by the organisation it is given, which the caller took from the
 * person's session after checking their capability. What leaves for a page is never a token.
 */

/** An account as a page may see it. */
export type PublishingAccount = {
  readonly id: string;
  readonly platform: PublishingPlatform;
  readonly name: string;
  readonly handle: string | null;
  /** the Page an Instagram account publishes through */
  readonly parentId: string | null;
  readonly status: PublishingAccountStatus;
  readonly connectedAt: string;
};

const VISIBLE = 'id, platform, name, handle, parent_id, status, connected_at';

type VisibleRow = Pick<PublishingAccountRow, 'id' | 'platform' | 'name' | 'handle' | 'parent_id' | 'status' | 'connected_at'>;

function visible(row: VisibleRow): PublishingAccount {
  return {
    id: row.id,
    platform: row.platform,
    name: row.name,
    handle: row.handle,
    parentId: row.parent_id,
    status: row.status,
    connectedAt: row.connected_at,
  };
}

/** The organisation's accounts, Pages first. */
export async function listAccounts(orgId: string): Promise<readonly PublishingAccount[] | Failure> {
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin.from('publishing_accounts').select(VISIBLE).eq('org_id', orgId).order('connected_at', { ascending: true });
  if (error) return readFailed('publishing', 'publishing_accounts', error);
  const rows = (data ?? []) as VisibleRow[];
  return [...rows].sort((a, b) => (a.platform === b.platform ? 0 : a.platform === 'facebook' ? -1 : 1)).map(visible);
}

/** The most of a name kept: Meta's own limit on a Page's name is far below it. */
const NAME_MAX = 200;
const HANDLE_MAX = 100;

type Kept = { readonly id: string };

/** One account written: updated where the organisation already has it, added otherwise. Exported for the Instagram row's parent. */
async function keepAccount(
  orgId: string,
  values: Omit<PublishingAccountRow, 'id' | 'org_id' | 'connected_at' | 'updated_at' | 'last_error' | 'status'>,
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

  const fresh = { ...values, status: 'connected' as const, last_error: null, connected_at: new Date().toISOString() };
  if (existing) {
    const { error } = await admin.from('publishing_accounts').update(fresh).eq('org_id', orgId).eq('id', existing.id);
    return error ? saveFailed(error) : { id: existing.id };
  }
  const id = crypto.randomUUID();
  const { error } = await admin.from('publishing_accounts').insert({ id, org_id: orgId, ...fresh });
  return error ? saveFailed(error) : { id };
}

export type KeptPage = { readonly page: string; readonly instagram: string | null };

/**
 * A chosen Page and the Instagram account linked to it, each with the Page's token sealed. A Page whose
 * Instagram account was unlinked since the last sign-in loses its Instagram row here.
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
    parent_id: null,
    token_ciphertext: token,
    token_expires_at: null,
    connected_by: userId,
  });
  if ('ok' in kept) return kept;

  const linked = page.instagram_business_account;
  const admin = createSupabaseAdminClient();
  if (!linked) {
    const { error } = await admin.from('publishing_accounts').delete().eq('org_id', orgId).eq('platform', 'instagram').eq('parent_id', kept.id);
    return error ? saveFailed(error) : { page: name, instagram: null };
  }
  const handle = linked.username ? oneLine(linked.username).slice(0, HANDLE_MAX) : null;
  const instagram = await keepAccount(orgId, {
    platform: 'instagram',
    external_id: linked.id,
    name: handle ?? name,
    handle,
    parent_id: kept.id,
    token_ciphertext: token,
    token_expires_at: null,
    connected_by: userId,
  });
  if ('ok' in instagram) return instagram;
  return { page: name, instagram: handle ?? name };
}

/** One account removed, with the Instagram account that hangs from it and every publication of both (0020's cascade). */
export async function removeAccount(orgId: string, accountId: string): Promise<{ name: string } | Failure> {
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin.from('publishing_accounts').delete().eq('org_id', orgId).eq('id', accountId).select('name');
  if (error) return saveFailed(error);
  const removed = (data ?? []) as Array<{ name: string }>;
  return removed[0] ? { name: removed[0].name } : fail('err.notFound');
}

/** An account of the organisation with its token opened, for the one call that follows. */
export type ReachableAccount = {
  readonly id: string;
  readonly platform: PublishingPlatform;
  readonly externalId: string;
  readonly name: string;
  readonly token: string;
  /** for Instagram, the Page row it publishes through */
  readonly parentId: string | null;
};

export async function reachAccount(orgId: string, accountId: string): Promise<ReachableAccount | Failure> {
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin
    .from('publishing_accounts')
    .select('id, platform, external_id, name, parent_id, token_ciphertext, status')
    .eq('org_id', orgId)
    .eq('id', accountId)
    .maybeSingle();
  if (error) return readFailed('publishing', 'publishing_accounts', error);
  if (!data) return fail('err.notFound');
  if (data.status !== 'connected') return fail('pub.err.expired');
  return {
    id: data.id,
    platform: data.platform,
    externalId: data.external_id,
    name: data.name,
    token: decryptSecret(data.token_ciphertext),
    parentId: data.parent_id,
  };
}

/** An account whose token Meta no longer accepts: marked, so the page asks for a new sign-in instead of failing every clip. */
export async function markExpired(orgId: string, accountId: string, detail: string): Promise<void> {
  const admin = createSupabaseAdminClient();
  const { error } = await admin
    .from('publishing_accounts')
    .update({ status: 'error', last_error: oneLine(detail).slice(0, 400) })
    .eq('org_id', orgId)
    .eq('id', accountId);
  if (error) console.error('[publishing] could not mark an account expired:', error.message);
}
