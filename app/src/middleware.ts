import { NextResponse, type NextRequest } from 'next/server'
import { isSupabaseConfigured } from '@/lib/env'
import { updateSession } from '@/lib/supabase/middleware'

export async function middleware(request: NextRequest) {
  // Degrade gracefully: if Supabase isn't configured yet, let pages render so the
  // owner sees a clear setup message instead of a hard crash.
  if (!isSupabaseConfigured()) {
    return NextResponse.next()
  }
  try {
    return await updateSession(request)
  } catch {
    // Transient network/DNS blip talking to Supabase from the edge runtime.
    // Fail open — the (server-rendered) dashboard layout re-checks auth with the
    // resilient client, so unauthenticated users are still redirected there.
    return NextResponse.next()
  }
}

export const config = {
  // Run on everything except static assets and image files.
  matcher: ['/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)'],
}
