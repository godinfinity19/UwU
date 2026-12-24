import type { EngineConnection, WorkflowInstall } from '@/lib/workspace/types';

import { clipsInstallOf } from '../clips-model';
import type { AccountsState } from './setup-parts';

/**
 * ── Which connection one video is made on, and when it may start ────────────
 *
 * The page's two rules for its one field (`add-content.tsx`), apart from the page so each is tested alone.
 * Client-safe.
 */

/** The connection chosen for one video, and its install: what the start, the sample and the choices are about. */
export type Target = { readonly connection: EngineConnection; readonly install: WorkflowInstall | null };

/** The chosen connection, or the first where none was chosen or the chosen one is gone; null with no connection. */
export function targetOf(connections: readonly EngineConnection[], installs: readonly WorkflowInstall[], chosenId: string): Target | null {
  const connection = connections.find((c) => c.id === chosenId) ?? connections[0];
  return connection ? { connection, install: clipsInstallOf(installs, connection.id) } : null;
}

/** Whether the accounts were read and none of them is a YouTube channel a file could be looked for on. */
export function hasNoChannel(accounts: AccountsState): boolean {
  return accounts.state === 'read' && !accounts.accounts.some((account) => account.platform === 'youtube' && account.status === 'connected');
}

/**
 * Whether "Process video" may start: there is something to start on, no start is on its way, and the accounts have
 * been read, so the clips are not meant for the ones a person has yet to see.
 */
export function canProcess(ready: boolean, accounts: AccountsState, starting: boolean): boolean {
  return ready && !starting && accounts.state !== 'reading';
}
