import { verifyLiveTicket } from './ticket'

export type LiveAdmission =
  | { ok: true; orgId: string; userId: string }
  | { ok: false; status: 401 | 403 | 405 | 426; reason: string }

export type LiveGateOptions = {
  /** the vault key the ticket's signing key is derived from */
  secret: Uint8Array
  /** the dashboard's origin: the only page that may open a live socket */
  allowedOrigin: string
  now?: number
}

const refuse = (status: 401 | 403 | 405 | 426, reason: string): LiveAdmission => ({ ok: false, status, reason })

/**
 * Whether a request may open a live socket: the Worker's half of the gate
 * (ADR-091). The page's half is `/api/live/ticket`, which checks the session
 * and the membership; this checks that the ticket is ours and fresh. The
 * origin check is depth, not the gate: a browser cannot lie about `Origin`, so
 * a ticket that leaked into a log is useless from another site's page, while
 * any other client can send what it likes, which is why the ticket decides.
 */
export async function admitLiveSocket(request: Request, options: LiveGateOptions): Promise<LiveAdmission> {
  if (request.method !== 'GET') return refuse(405, 'a live socket is opened with GET')
  if (request.headers.get('upgrade')?.toLowerCase() !== 'websocket') return refuse(426, 'expected a websocket')
  if (request.headers.get('origin') !== options.allowedOrigin) return refuse(403, 'not our page')
  const ticket = new URL(request.url).searchParams.get('ticket')
  const claims = ticket ? await verifyLiveTicket(options.secret, ticket, options.now) : null
  if (!claims) return refuse(401, 'no valid ticket')
  return { ok: true, orgId: claims.orgId, userId: claims.userId }
}
