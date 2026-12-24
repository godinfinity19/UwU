import { NextResponse } from 'next/server'

import { getEncryptionKey } from '@/lib/env'
import { LIVE_SOCKET_PATH } from '@/lib/live/protocol'
import { mintLiveTicket } from '@/lib/live/ticket'
import { reportServerTrouble } from '@/lib/observability/server'
import { getActiveOrg, type ActiveOrg } from '@/lib/org/active'
import { createSupabaseServerClient } from '@/lib/supabase/server'

/**
 * The page's half of the live gate (ADR-091, rule 2 as amended): the session
 * and membership check every page passes, then a ticket for one socket to one
 * organisation's room. The Worker checks the ticket (`lib/live/gate.ts`); the
 * browser never holds a Supabase token, and the session is refreshed here, by
 * the middleware, where its cookies can be written.
 */
export const dynamic = 'force-dynamic'

const NO_STORE = { 'Cache-Control': 'no-store' }

function answer(body: object, status: number): Response {
  return NextResponse.json(body, { status, headers: NO_STORE })
}

export async function GET(request: Request): Promise<Response> {
  let active: ActiveOrg
  try {
    active = await getActiveOrg(await createSupabaseServerClient())
  } catch (error) {
    // `getActiveOrg` says 'unauthenticated' when there is no session; anything else is a failure to read
    if (error instanceof Error && error.message === 'unauthenticated') return answer({ error: 'unauthenticated' }, 401)
    reportServerTrouble('live.ticket', '[live] the ticket route could not read the memberships', 'error', {}, { cause: error })
    return answer({ error: 'unavailable' }, 503)
  }

  const named = new URL(request.url).searchParams.get('org')
  // THE GATE: an organisation chosen FROM the membership list, never the parameter itself
  const org = named ? active.orgs.find((candidate) => candidate.id === named) : active.org
  if (!org) return answer({ error: 'forbidden' }, 403)

  const ticket = await mintLiveTicket(new Uint8Array(getEncryptionKey()), { orgId: org.id, userId: active.userId })
  return answer({ ticket, path: LIVE_SOCKET_PATH, orgId: org.id }, 200)
}
