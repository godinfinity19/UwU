import type { NextRequest, NextResponse } from 'next/server'

import { cookieDomain } from '@/lib/env'

import { TAKEN_BACK } from './dashboard-cookies'

/** The names these cookies had while they were set for the whole zone: the session, its parts and verifier, the organisation. */
const RETIRED = /^(?:sb-tzdrfyzlnicpwawgdtxv-auth-token(?:[.-].*)?|rf_org)$/

/**
 * Takes the retired cookies out of the browser that still sends them, where they were kept: the zone, or the one host
 * of a deployment without a zone. Nothing reads them. The auth library kept them for 400 days, so this file can go
 * in February 2028.
 */
export function retireZoneCookies(request: NextRequest, response: NextResponse): void {
  for (const { name } of request.cookies.getAll()) {
    if (RETIRED.test(name)) {
      response.cookies.set(name, '', { path: '/', domain: cookieDomain(), secure: true, ...TAKEN_BACK })
    }
  }
}
