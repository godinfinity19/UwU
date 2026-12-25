import type { EditorModel } from '@/lib/editor/port'

import type { VaultDeps } from './invoke'
import type { VaultFunction } from './ledger'
import { analyze, analyzeInput, MEDIA_ANALYZE } from './media-analyze'

/**
 * ── What the company sells by the call ──────────────────────────────────────
 *
 * A function's id is a logical address, resolved here and nowhere else: a caller never names a host, a model or a
 * provider. A new function is a line in this registry and its own file.
 */

export const VAULT_FUNCTIONS: readonly VaultFunction[] = [MEDIA_ANALYZE]

/** The functions whose lost calls can have done nothing outside: the reconciler releases those by itself. */
export const releasableFunctions = (functions: readonly VaultFunction[] = VAULT_FUNCTIONS): readonly string[] =>
  [...new Set(functions.map((one) => one.id))].filter((id) => functions.every((one) => one.id !== id || one.effects === 'none'))

/** Runs a function on the seat it is given. One it does not know certainly did not run. */
export function vaultExecutor(seat: (org: string) => Promise<EditorModel | null>): VaultDeps['executor'] {
  return {
    async execute({ org, fn, version, input }) {
      if (fn !== MEDIA_ANALYZE.id || version !== MEDIA_ANALYZE.version) return { kind: 'failed' }
      return analyze(await seat(org), analyzeInput.parse(input))
    },
  }
}
