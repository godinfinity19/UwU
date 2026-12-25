import 'server-only'

import { z } from 'zod'

import { stripQueries } from '@/lib/observability/error-reporting'
import { reportServerTrouble } from '@/lib/observability/server'
import { oneLine } from '@/lib/text'

import { ABSENT_CODES, ANSWERED_BY_NAME, STATEMENT_TIMEOUT } from './sqlstate'

/**
 * ── A request to Supabase that failed, told at the door it left by (ADR-203) ──
 *
 * Every database error the server meets comes back through `supabaseFetch`, so it is told here, once, and the code
 * that asked keeps a note of what it meant to it. A line names the method and the route and never the host, the
 * query, an id or a value of a row.
 */

/** Where PostgREST answers. */
export const DATABASE_PATH = '/rest/v1/'

/** One request, as a line may name it. */
export type Asked = { readonly method: string; readonly url: URL }

/** A write that left once, or a request that went unanswered at every try it is given. */
export type Unanswered = 'sent-once' | 'every-try'

const UNANSWERED: Record<Unanswered, (reason: string) => string> = {
  'sent-once': (reason) => `was sent once and no answer came (${reason}): it may have been carried out`,
  'every-try': (reason) => `went unanswered at every try (${reason})`,
}

export function tellUnanswered(asked: Asked, how: Unanswered, error: unknown): void {
  const reason = error instanceof Error ? oneLine(stripQueries(error.message)) : 'no reason given'
  reportServerTrouble('supabase.unanswered', `${named(asked)} ${UNANSWERED[how](reason)}`, 'warning', { method: asked.method })
}

/** An app built without its database's address and key: every page that needs either says it is unavailable. */
export function tellNotConfigured(): void {
  reportServerTrouble(
    'app.setup',
    '[supabase] not configured: NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY must be set when the app is built (README, "Run locally"), or OWN_DATABASE on the Worker when its database is our own',
    'error',
  )
}

/**
 * An answer that is a fault: any refusal of the database's the application has no words for, and anything of Auth's or
 * Storage's that broke (their own no, a wrong password or a file that is gone, is an answer). A database that is out
 * is one issue whatever was asked of it; a refusal, and a query that ran out of time, is one for each route.
 */
export async function tellRefused(asked: Asked, answer: Response): Promise<void> {
  const broke = answer.status >= 500
  const isDatabase = asked.url.pathname.startsWith(DATABASE_PATH)
  if (!broke && !(isDatabase && answer.status >= 400)) return
  const said = isDatabase ? await databaseSaid(answer) : null
  const code = said?.code ?? `http-${answer.status}`
  if (ANSWERED_BY_NAME.has(code)) return
  const words = said && SPEAKS_OF_THE_SCHEMA.test(code) ? `: ${oneLine(said.message)}` : ''
  reportServerTrouble(
    'supabase.refused',
    `${named(asked)} was refused (${answer.status}, ${code})${words}`,
    MAY_BE_WAITING.has(code) ? 'warning' : 'error',
    broke && code !== STATEMENT_TIMEOUT ? { code } : { code, method: asked.method, route: routeOf(asked.url) },
  )
}

/** A migration the owner has yet to run, and a session that ended while its page was open (PostgREST's token errors). */
const MAY_BE_WAITING: ReadonlySet<string> = new Set([...ABSENT_CODES, 'PGRST301', 'PGRST303'])

/**
 * The codes whose message names tables, constraints and connections alone. The others may quote a value: 22P02 says
 * the text it could not read, PGRST1xx the query it was asked.
 */
const SPEAKS_OF_THE_SCHEMA = /^(PGRST[023]|08|23|40|42|53|57)/

const refusal = z.object({ code: z.string().regex(/^(PGRST\d{3}|[0-9A-Z]{5})$/), message: z.string() })

/** The database's refusal, read off a copy so its caller reads it too; null when something in front of it answered. */
async function databaseSaid(answer: Response): Promise<z.infer<typeof refusal> | null> {
  const body: unknown = await answer.clone().json().catch(() => null)
  return refusal.safeParse(body).data ?? null
}

const named = ({ method, url }: Asked): string => `[supabase] ${method} ${routeOf(url)}`

/**
 * A route as a line names it, never an id: four segments name a table, a function or a bucket (`/rest/v1/rpc/name`,
 * `/storage/v1/object/covers`); Auth's three name its endpoint, since its fourth may be an id (`/auth/v1/factors/{id}`).
 */
const ROUTE_SEGMENTS = 4
const AUTH_ROUTE_SEGMENTS = 3

function routeOf(url: URL): string {
  const segments = url.pathname.split('/')
  return segments.slice(0, (segments[1] === 'auth' ? AUTH_ROUTE_SEGMENTS : ROUTE_SEGMENTS) + 1).join('/')
}
