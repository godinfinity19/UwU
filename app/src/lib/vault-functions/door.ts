import 'server-only'

import { z } from 'zod'

import { editorFor } from '@/lib/editor/router'
import { isVaultDoorOpen } from '@/lib/env'
import { ENGINE_LIMITER, sharedLimiter } from '@/lib/guardrails/edge-limiter'
import { withinLimits } from '@/lib/guardrails/rate-limit'
import { sameText } from '@/lib/live/compare'
import { reportServerTrouble } from '@/lib/observability/server'
import { readKnock, shut, type DoorBounds } from '@/lib/ops/door'
import { createSupabaseAdminClient } from '@/lib/supabase/admin'

import { refusal, reply, type DoorWhy } from './answers'
import { doorStore, VaultUnread } from './door-store'
import { VAULT_FUNCTIONS, vaultExecutor } from './functions'
import { invokeFunction } from './invoke'
import type { VaultFunction } from './ledger'
import { digestOfSecret, readCredential } from './secret'
import { supabaseDoors } from './supabase-doors'

/**
 * ── The door a consumer calls a Vault function at (`MASTER-PLAN.md` §8) ─────
 *
 * A consumer is known by its own secret and by nothing it says: the organization comes from its row. A server's
 * management credential is not one, so it is refused like any stranger's and leaves no record. An unknown consumer
 * costs what a wrong secret costs and hears the same word.
 */

const BOUNDS: DoorBounds = {
  name: 'vault-call',
  // 120 lines of 200 characters at three bytes each, and their numbers
  maxBytes: 96_000,
  perAddress: { limit: 30, windowMs: 60_000 },
  limiter: ENGINE_LIMITER,
}
const PER_ORGANIZATION = { limit: 30, windowMs: 60_000 }
/** what an unknown consumer's secret is held against, so that it costs the same */
const NOBODY = '0'.repeat(64)

const consumerRow = z.object({ org_id: z.string(), secret_digest: z.string(), revoked_at: z.string().nullable() })
type Consumer = { readonly org: string; readonly consumer: string }

async function consumerOf(authorization: string | null): Promise<Consumer | null> {
  const credential = readCredential(authorization)
  if (!credential) return null
  const admin = createSupabaseAdminClient()
  // nosemgrep: no-admin-client-query-without-org-filter — the organization is what this read finds, by the consumer's id and secret
  const { data, error } = await admin.from('vault_consumers').select('org_id, secret_digest, revoked_at').eq('id', credential.consumer).maybeSingle()
  if (error) throw new VaultUnread(`vault_consumers: ${error.code ?? ''}`)
  const row = data === null ? null : consumerRow.parse(data)
  const matches = sameText(await digestOfSecret(credential.secret), row?.secret_digest ?? NOBODY)
  return row && matches && row.revoked_at === null ? { org: row.org_id, consumer: credential.consumer } : null
}

const KNOCK: Record<number, DoorWhy> = { 400: 'malformed', 411: 'length', 413: 'too-large', 429: 'too-many' }

function parsed(body: Uint8Array): unknown {
  try {
    return JSON.parse(new TextDecoder().decode(body))
  } catch {
    // the call's own schema refuses null, so what is not JSON is answered malformed there
    return null
  }
}

/** A consumer's call answered, for `POST /api/vault/calls`. */
export async function answerVaultCall(request: Request, functions: readonly VaultFunction[] = VAULT_FUNCTIONS): Promise<Response> {
  if (!isVaultDoorOpen()) return shut()
  const knock = await readKnock(request, BOUNDS)
  if (!knock.ok) return refusal(KNOCK[knock.answer.status] ?? 'malformed')
  try {
    const who = await consumerOf(request.headers.get('authorization'))
    if (!who) return refusal('not-a-consumer')
    const allowed = await withinLimits(`${BOUNDS.name}:org:${who.org}`, PER_ORGANIZATION, sharedLimiter(ENGINE_LIMITER))
    if (!allowed) return refusal('too-many')
    const deps = { store: doorStore(supabaseDoors), functions, executor: vaultExecutor(editorFor) }
    return reply(await invokeFunction(deps, { kind: 'consumer', ...who }, parsed(knock.body)))
  } catch (error) {
    reportServerTrouble('vault.door', '[vault] a call could not be read or written', 'error', {}, { cause: error })
    return refusal('unavailable')
  }
}
