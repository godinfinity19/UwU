import 'server-only';

import { engineFail, type AutomationEnginePort, type EngineCredentials, type EngineResult } from '@/lib/engines';
import { credentialsOf, openStored, type StoredEngine } from '@/lib/engines/stored';

export type { StoredEngine };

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
  const opened = await openStored(stored);
  if (opened.ok) return ask(opened.adapter, credentialsOf(stored));
  return opened.why === 'refused' ? engineFail({ kind: 'refused', reason: opened.reason }) : null;
}
