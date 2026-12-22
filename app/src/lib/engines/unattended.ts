import 'server-only';

import { decryptSecret } from '@/lib/crypto/encryption';
import { engineFor, engineFail, isEngineId, type AutomationEnginePort, type EngineCredentials, type EngineResult } from '@/lib/engines';
import { assertPublicHttpUrl } from '@/lib/net/safe-url';
import type { EngineConnectionRow } from '@/types/db';

/** What a stored connection's engine is reached with. */
export type StoredEngine = Pick<EngineConnectionRow, 'engine' | 'base_url' | 'api_key_ciphertext'>;

/**
 * Ask a stored connection's engine with no person present (the minute's jobs), or null for an engine without an
 * adapter. A stored address that no longer passes the network check is answered here, never asked: the key is not
 * sent there, and the answer says why (an address whose server is gone stops resolving, which is how such a
 * connection kept reading "connected"). The key is decrypted for the one question and kept nowhere.
 */
export async function askEngine<T>(
  stored: StoredEngine,
  ask: (engine: AutomationEnginePort, creds: EngineCredentials) => Promise<EngineResult<T>>,
): Promise<EngineResult<T> | null> {
  const engine = isEngineId(stored.engine) ? engineFor(stored.engine) : null;
  if (!engine) return null;
  const target = await assertPublicHttpUrl(stored.base_url);
  if (!target.ok) return engineFail({ kind: 'refused', reason: target.reason });
  return ask(engine, { baseUrl: stored.base_url, apiKey: decryptSecret(stored.api_key_ciphertext) });
}
