import { INTERNAL_VAULT_PATH, internalRequest } from './internal'

/**
 * The Worker's half of the Vault reconciler, framework-free like the handover's (`handover-dispatch.ts`): the minute's
 * cron asks the app to look at the calls nobody answered. Nothing is queued: each step is a bounded number of rows, and
 * the next minute takes the rest.
 */
export async function dispatchVaultReconcile(app: (request: Request) => Promise<Response>, origin: string, token: string): Promise<void> {
  const response = await app(internalRequest(origin, token, INTERNAL_VAULT_PATH, { op: 'plan' }))
  if (!response.ok) throw new Error(`the vault reconciler answered ${response.status}`)
}
