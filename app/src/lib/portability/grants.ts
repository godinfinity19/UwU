import 'server-only';

import { fail, readFailed, saveFailed, type Failure } from '@/lib/action-result';
import { decryptSecret, encryptSecret } from '@/lib/crypto/encryption';
import type { RenewableTokens, TokenRenewal } from '@/lib/publishing/tokens';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import type { PortabilityGrantRow } from '@/types/db';

import { iso } from './limits';

/**
 * ── A person's grant to export their own videos, kept ────────────────────────
 *
 * One row per channel of an organization (`portability_grants`, migration 0049), its tokens sealed as the publishing
 * accounts' are, and apart from them: neither is found, changed or removed through the other. The caller names the
 * organization, taken from the person's session after checking what they may do.
 */

const OF = 'an export grant';

export type NewGrant = {
  /** the YouTube channel the person agreed for: the consent's one scope does not say whose account answered */
  readonly channelId: string;
  readonly personId: string;
  readonly tokens: RenewableTokens;
};

/** A grant just given; given again for the same channel, it takes the place of the one before. */
export async function keepGrant(orgId: string, { channelId, personId, tokens }: NewGrant): Promise<true | Failure> {
  const admin = createSupabaseAdminClient();
  const values = {
    org_id: orgId,
    channel_id: channelId,
    granted_by: personId,
    token_ciphertext: encryptSecret(tokens.accessToken),
    token_expires_at: tokens.accessExpiresAt,
    refresh_ciphertext: encryptSecret(tokens.refreshToken),
    grant_ends_at: tokens.refreshExpiresAt,
  };
  // nosemgrep: no-admin-client-query-without-org-filter — an upsert has no rows to filter; its one row carries this org's org_id
  const { error } = await admin.from('portability_grants').upsert(values, { onConflict: 'org_id,channel_id' });
  return error ? saveFailed(error) : true;
}

/** The grant an organization holds for a channel, or null. */
export async function readGrant(orgId: string, channelId: string): Promise<PortabilityGrantRow | null | Failure> {
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin.from('portability_grants').select('*').eq('org_id', orgId).eq('channel_id', channelId).maybeSingle();
  return error ? readFailed(OF, 'portability_grants', error) : data;
}

/** Every grant an organization holds, one per channel. */
export async function readGrants(orgId: string): Promise<readonly PortabilityGrantRow[] | Failure> {
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin.from('portability_grants').select('*').eq('org_id', orgId);
  return error ? readFailed(OF, 'portability_grants', error) : (data ?? []);
}

/** A grant by its place: the organization that keeps it and the channel it is for. */
export type GrantPlace = Pick<PortabilityGrantRow, 'org_id' | 'channel_id'>;

/** Every grant an erased account takes with it (ADR-196): those kept in the organizations it erases, and its own wherever it gave them. */
export async function readGrantsLeaving(personId: string, orgIds: readonly string[]): Promise<readonly GrantPlace[] | Failure> {
  const admin = createSupabaseAdminClient();
  const [kept, given] = await Promise.all([
    // nosemgrep: no-admin-client-query-without-org-filter — `.in('org_id', …)` is the org filter; the organisations are those the erasure's own plan names
    admin.from('portability_grants').select('org_id, channel_id').in('org_id', [...orgIds]),
    // nosemgrep: no-admin-client-query-without-org-filter — a person's own grants leave with their account, whichever organisation keeps them; only the platform administrator's erasure asks
    admin.from('portability_grants').select('org_id, channel_id').eq('granted_by', personId),
  ]);
  const error = kept.error ?? given.error;
  if (error) return readFailed(OF, 'portability_grants', error);
  const places = [...(kept.data ?? []), ...(given.data ?? [])];
  return [...new Map(places.map((place) => [`${place.org_id} ${place.channel_id}`, place])).values()];
}

/** A grant's tokens, opened for the call that follows. */
export function grantTokens(grant: PortabilityGrantRow): RenewableTokens {
  return {
    accessToken: decryptSecret(grant.token_ciphertext),
    accessExpiresAt: grant.token_expires_at,
    refreshToken: decryptSecret(grant.refresh_ciphertext),
    refreshExpiresAt: grant.grant_ends_at,
  };
}

/** A renewed access token, and the grant's end as Google now says it: later when the person prolonged it. */
export function keepRenewedToken(orgId: string, grant: PortabilityGrantRow, renewal: TokenRenewal): Promise<PortabilityGrantRow | null | Failure> {
  return change(orgId, grant, {
    token_ciphertext: encryptSecret(renewal.accessToken),
    token_expires_at: renewal.accessExpiresAt,
    ...(renewal.refreshToken === null ? {} : { refresh_ciphertext: encryptSecret(renewal.refreshToken) }),
    ...(renewal.refreshExpiresAt === null ? {} : { grant_ends_at: renewal.refreshExpiresAt }),
  });
}

/** Google no longer honours the grant (the person took it back, or left out the scope): it ends now, whatever end it had. */
export function endGrant(orgId: string, grant: PortabilityGrantRow, nowMs: number): Promise<PortabilityGrantRow | null | Failure> {
  return change(orgId, grant, { grant_ends_at: iso(nowMs) });
}

/** How many times a change is written over a row that keeps changing, before it is given up. */
const KEEP_ATTEMPTS = 3;

/**
 * Written only over the refresh token it came from, so what Google said of an old consent never touches a newer one.
 * The key rotation seals that same token again without changing it, so a write that matched nothing reads the row and
 * goes over the new envelope. The grant as it now is; null when a newer one stands, or when it could not be written.
 */
async function change(orgId: string, grant: PortabilityGrantRow, values: Partial<PortabilityGrantRow>): Promise<PortabilityGrantRow | null | Failure> {
  const admin = createSupabaseAdminClient();
  const from = grant.refresh_ciphertext;
  let held = from;
  for (let attempt = 1; attempt <= KEEP_ATTEMPTS; attempt += 1) {
    const { data, error } = await admin.from('portability_grants').update(values).eq('org_id', orgId).eq('id', grant.id).eq('refresh_ciphertext', held).select('*').maybeSingle();
    if (error) return saveFailed(error);
    if (data) return data;
    const now = await admin.from('portability_grants').select('refresh_ciphertext').eq('org_id', orgId).eq('id', grant.id).maybeSingle();
    if (now.error) return readFailed(OF, 'portability_grants', now.error);
    // the grant left, or a newer consent stands: nothing said of the old one is to be written
    if (!now.data || decryptSecret(now.data.refresh_ciphertext) !== decryptSecret(from)) return null;
    held = now.data.refresh_ciphertext;
  }
  console.warn('[portability] what Google said of a grant could not be kept: its row kept changing');
  return null;
}

/** A channel's grant removed with the record of its exports, and the token to revoke it at Google with. */
export async function removeGrant(orgId: string, channelId: string): Promise<{ readonly refreshToken: string } | Failure> {
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin.from('portability_grants').delete().eq('org_id', orgId).eq('channel_id', channelId).select('refresh_ciphertext').maybeSingle();
  if (error) return saveFailed(error);
  return data ? { refreshToken: decryptSecret(data.refresh_ciphertext) } : fail('err.notFound');
}
