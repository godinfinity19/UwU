import 'server-only';

import { z } from 'zod';

import { fail, type Failure } from '@/lib/action-result';
import { decryptSecret } from '@/lib/crypto/encryption';
import { engineFor, isEngineId, type AutomationEnginePort, type EngineCredentials, type EngineError } from '@/lib/engines';
import { engineErrorMessage } from '@/lib/engines/errors';
import { assertPublicHttpUrl } from '@/lib/net/safe-url';
import { getActiveOrg } from '@/lib/org/active';
import { can, type Capability } from '@/lib/org/types';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import type { Database, EngineConnectionRow } from '@/types/db';
import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * ── Who is asking, and which connection they may use ────────────────────────
 *
 * The steps every engine action takes before it does anything: the caller in
 * their active organization (re-derived from the cookie against their
 * memberships, `getActiveOrg`), the capability checked on the server — hiding a
 * button hides nothing, a Server Action is a public endpoint — and a stored
 * connection of THIS organization, its adapter, and its host re-vetted
 * (`assertPublicHttpUrl`), because a row may predate the destination check.
 *
 * Reads go through the person's own client (row-level security). Nothing here
 * writes; the actions that write create the service-role client themselves, so
 * the Semgrep tenancy rule sees each of their queries (`ME-20`).
 */

export type Session = { readonly supabase: SupabaseClient<Database>; readonly orgId: string; readonly userId: string };

/** A stored connection of the caller's organization, and the adapter that speaks to it. */
export type Located = { readonly row: EngineConnectionRow; readonly adapter: AutomationEnginePort };

/** …and its key, decrypted for the one call that follows. */
export type Reached = Located & { readonly creds: EngineCredentials };

/** Every step below answers with what it found or why it stopped; this tells them apart. */
export function isFailure(value: object): value is Failure {
  return 'ok' in value && value.ok === false;
}

const idSchema = z.string().uuid();

/** The caller in their active org — holding `capability` when one is named; any member otherwise. */
export async function session(capability?: Capability): Promise<Session | Failure> {
  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return fail('err.signIn');
  try {
    const { orgId, role } = await getActiveOrg(supabase);
    if (capability && !can(role, capability)) return fail('err.forbidden');
    return { supabase, orgId, userId: user.id };
  } catch {
    return fail('err.signIn');
  }
}

/** A stored connection of this org and its adapter, with its host re-vetted — without touching its key. */
export async function locateConnection(s: Session, connectionId: unknown): Promise<Located | Failure> {
  const id = idSchema.safeParse(connectionId);
  if (!id.success) return fail('err.invalid');

  const { data: row } = await s.supabase
    .from('engine_connections')
    .select('*')
    .eq('org_id', s.orgId)
    .eq('id', id.data)
    .maybeSingle();
  if (!row) return fail('err.notFound');
  if (!isEngineId(row.engine)) return fail('err.invalid');
  const adapter = engineFor(row.engine);
  if (!adapter) return fail('engine.err.unsupported', { feature: row.engine });

  const target = await assertPublicHttpUrl(row.base_url);
  if (!target.ok) return fail('engine.form.badHost', { detail: target.reason });

  return { row, adapter };
}

/** A located connection with its stored key, decrypted here for the one engine call that follows. */
export async function reachConnection(s: Session, connectionId: unknown): Promise<Reached | Failure> {
  const located = await locateConnection(s, connectionId);
  if (isFailure(located)) return located;
  const { row } = located;
  return { ...located, creds: { baseUrl: row.base_url, apiKey: decryptSecret(row.api_key_ciphertext) } };
}

/** An engine's refusal as an action's answer — the same words the connection card uses (`lib/engines/errors.ts`). */
export function engineFailure(error: EngineError): Failure {
  const { key, params } = engineErrorMessage(error);
  return fail(key, params);
}
