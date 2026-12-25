import { NextResponse } from 'next/server'
import { z } from 'zod'

import { editorFor } from '@/lib/editor/router'
import { getEncryptionKey, isVaultDoorOpen } from '@/lib/env'
import { internalBody, isInternalCall } from '@/lib/live/internal'
import { reportServerTrouble } from '@/lib/observability/server'
import { doorStore } from '@/lib/vault-functions/door-store'
import { vaultDue } from '@/lib/vault-functions/due'
import { releasableFunctions, VAULT_FUNCTIONS, vaultExecutor } from '@/lib/vault-functions/functions'
import { reconcileCalls } from '@/lib/vault-functions/reconcile'
import { supabaseDoors } from '@/lib/vault-functions/supabase-doors'

/**
 * The minute's reconciler of Vault calls (`lib/vault-functions/reconcile.ts`), called by the Worker's own cron in
 * process. The Worker's entry answers this path with a 404 from outside; the token is the second lock. It does nothing
 * while the door is shut: the tables are only sure to be there once it was opened.
 */
export const dynamic = 'force-dynamic'

const bodySchema = z.strictObject({ op: z.literal('plan') })

export async function POST(request: Request): Promise<Response> {
  // a 404, not a 401: from outside, this route does not exist
  if (!(await isInternalCall(request, new Uint8Array(getEncryptionKey())))) return new Response('not found', { status: 404 })
  if (!bodySchema.safeParse(await internalBody(request)).success) return NextResponse.json({ error: 'invalid' }, { status: 400 })
  if (!isVaultDoorOpen()) return NextResponse.json({ shut: true })

  const deps = { store: doorStore(supabaseDoors), functions: VAULT_FUNCTIONS, executor: vaultExecutor(editorFor) }
  const done = await reconcileCalls(deps, vaultDue(Date.now()), releasableFunctions())
  if (done.failed === 0) return NextResponse.json(done)
  reportServerTrouble('minute.failed', `[vault] the minute's reconciler left ${done.failed} steps undone`, 'error', { lane: 'vault' })
  return NextResponse.json({ error: 'unavailable' }, { status: 503 })
}
