import 'server-only';

import { decryptSecret } from '@/lib/crypto/encryption';
import { engineFor, isEngineId, type AutomationEnginePort, type EngineCredentials } from '@/lib/engines';
import { assertPublicHttpUrl, type UrlRefusal } from '@/lib/net/safe-url';
import type { EngineConnectionRow } from '@/types/db';

/**
 * ── A stored connection, before anything is sent to it ──────────────────────
 *
 * The steps the person's gate (`access.ts`) and the minute's jobs (`unattended.ts`) share: the row's engine has an
 * adapter here, and its address still passes the network check (`assertPublicHttpUrl`), because a row may predate it.
 * The key is decrypted apart, for the one call that follows, and only once the address has passed.
 */

/** What a stored connection's engine is reached with. */
export type StoredEngine = Pick<EngineConnectionRow, 'engine' | 'base_url' | 'api_key_ciphertext'>;

export type Opened =
  | { readonly ok: true; readonly adapter: AutomationEnginePort }
  | { readonly ok: false; readonly why: 'unknown' }
  | { readonly ok: false; readonly why: 'unsupported' }
  | { readonly ok: false; readonly why: 'refused'; readonly reason: UrlRefusal };

export async function openStored(stored: Pick<StoredEngine, 'engine' | 'base_url'>): Promise<Opened> {
  if (!isEngineId(stored.engine)) return { ok: false, why: 'unknown' };
  const adapter = engineFor(stored.engine);
  if (!adapter) return { ok: false, why: 'unsupported' };
  const target = await assertPublicHttpUrl(stored.base_url);
  return target.ok ? { ok: true, adapter } : { ok: false, why: 'refused', reason: target.reason };
}

export function credentialsOf(stored: StoredEngine): EngineCredentials {
  return { baseUrl: stored.base_url, apiKey: decryptSecret(stored.api_key_ciphertext) };
}
