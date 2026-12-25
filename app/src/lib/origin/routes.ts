/**
 * What our own server is asked while the API runs there: the whole dashboard host, and on the
 * public site's host only the doors that belong to the API. The rest stays on the Worker: the
 * public pages, and what only it can answer. Which host serves which page is still the
 * middleware's (`middleware.ts`, `site-paths.ts`), the same in both homes.
 *
 * Framework-free: the Worker's entry bundles it.
 */
import { INTERNAL_PATH_PREFIX } from '../live/internal'
import { LIVE_SOCKET_PATH } from '../live/protocol'
import {
  CLIP_FETCH_PATH,
  EDGE_DOOR_PATH,
  ERROR_TUNNEL_PATH,
  isDashboardHostName,
} from '../site-paths'

/**
 * Answered by the Worker on every host: the live socket and the door to what Cloudflare holds; the
 * error tunnel, so a report still leaves while our server is down; and pictures, which the Worker
 * hands on from its own files.
 */
const WORKER_PATHS: ReadonlySet<string> = new Set([
  LIVE_SOCKET_PATH,
  EDGE_DOOR_PATH,
  ERROR_TUNNEL_PATH,
  '/_next/image',
])

/**
 * On the public site's host: every sign-in's return, an invitation, and a clip a platform fetches; and a
 * static file, which reaches the Worker's code only when its own files lack it (no `run_worker_first` in
 * the Wrangler files): the invitation page may come from a release the Worker does not hold.
 */
const APEX_DOORS = ['/auth/', '/invite/', `${CLIP_FETCH_PATH}/`, '/_next/static/'] as const

/** GET asks what our server says of itself, POST whether a body comes to it whole (`proof-body.ts`). */
const HEALTH_METHODS: ReadonlySet<string> = new Set(['GET', 'POST'])

/**
 * The one health question that goes to our own server whatever `API_HOME` says, so that the way to it is
 * proven before the API is sent there (`scripts/switch-setting.mjs`).
 */
export function asksOurServersHealth(method: string, { pathname, searchParams }: URL): boolean {
  return (
    HEALTH_METHODS.has(method) && pathname === '/api/health' && searchParams.get('home') === 'ovh'
  )
}

/** Whether a request for `pathname` on `host` goes to our own server; both as the Worker received them. */
export function belongsToOrigin(host: string, pathname: string): boolean {
  if (WORKER_PATHS.has(pathname) || pathname.startsWith(INTERNAL_PATH_PREFIX)) return false
  if (isDashboardHostName(host)) return true
  if (host.toLowerCase().startsWith('www.')) return false
  return pathname === '/api/auth/signout' || APEX_DOORS.some((door) => pathname.startsWith(door))
}
