import { NextResponse } from 'next/server'

import { SIGN_IN_ERRORS } from '@/lib/auth/sign-in-errors'
import { mailLinkOf, tradeMailLink, type Traded } from '@/lib/auth/verify-link'
import { AUTH_LIMITER, sharedLimiter } from '@/lib/guardrails/edge-limiter'
import { withinLimits, type RateLimitPolicy } from '@/lib/guardrails/rate-limit'
import { callerAddress } from '@/lib/net/caller-address'
import { dashboardUrl } from '@/lib/urls'

/**
 * Where a mail's link points on our own database (`lib/auth/verify-link.ts`). On success the browser goes to
 * `/auth/callback` with the code; on anything else to the sign-in page, saying what a failed callback says.
 */
export const dynamic = 'force-dynamic'

const VERIFY_POLICY: RateLimitPolicy = { limit: 10, windowMs: 5 * 60 * 1000 }

const sendTo = (location: string): NextResponse => {
  const response = NextResponse.redirect(location)
  response.headers.set('Cache-Control', 'no-store')
  return response
}

const callbackOf = (base: string, { code, next }: Traded): string =>
  `${base}/auth/callback?${new URLSearchParams({ code, ...(next ? { next } : {}) }).toString()}`

export async function GET(request: Request): Promise<NextResponse> {
  const { searchParams, origin } = new URL(request.url)
  const base = dashboardUrl() || origin
  const link = mailLinkOf(searchParams)
  const key = `verify:${callerAddress(request.headers)}` as const
  const traded = link && (await withinLimits(key, VERIFY_POLICY, sharedLimiter(AUTH_LIMITER))) ? await tradeMailLink(link, base) : null
  return sendTo(traded ? callbackOf(base, traded) : `${base}/login?error=${SIGN_IN_ERRORS.callback}`)
}

/** A mail scanner looks before a person does: a HEAD must not spend the link, which the route's GET would. */
export function HEAD(): Response {
  return new Response(null, { status: 200, headers: { 'Cache-Control': 'no-store' } })
}
