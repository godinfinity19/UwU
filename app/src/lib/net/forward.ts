import { NextResponse, type NextRequest } from 'next/server'

/** Headers the middleware adds to the request the page will read. */
export type ForwardedHeaders = Readonly<Record<string, string>>

/**
 * Continue to the page with `forwarded` set on the request's own headers. The
 * headers are read afresh on every call, so whatever was already changed on
 * `request` — a session cookie Supabase just refreshed — goes along too.
 */
export function continueWith(request: NextRequest, forwarded: ForwardedHeaders): NextResponse {
  const headers = new Headers(request.headers)
  for (const [name, value] of Object.entries(forwarded)) headers.set(name, value)
  return NextResponse.next({ request: { headers } })
}
