import { NextResponse } from 'next/server'
import { isSupabaseConfigured } from '@/lib/env'

// Public health endpoint (used by Docker healthcheck and load balancers).
export function GET() {
  return NextResponse.json({
    status: 'ok',
    service: 'reels-factory-web',
    supabaseConfigured: isSupabaseConfigured(),
  })
}
