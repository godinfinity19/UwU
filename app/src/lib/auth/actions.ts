'use server'

import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import { createSupabaseServerClient } from '@/lib/supabase/server'
import { cookieDomain, isProduction } from '@/lib/env'
import { ORG_COOKIE } from '@/lib/org/active'

/** Sign the user out and return to the login page on the dashboard host. */
export async function signOut(): Promise<void> {
  try {
    const supabase = await createSupabaseServerClient()
    await supabase.auth.signOut()
  } catch {
    // Continue to explicit cookie wipe
  }
  try {
    const cookieStore = await cookies()
    const domain = cookieDomain()
    const secure = isProduction()
    for (const c of cookieStore.getAll()) {
      if (c.name.startsWith('sb-') || c.name === ORG_COOKIE) {
        cookieStore.set(c.name, '', { path: '/', maxAge: 0, expires: new Date(0), sameSite: 'lax', secure })
        if (domain) {
          cookieStore.set(c.name, '', { path: '/', domain, maxAge: 0, expires: new Date(0), sameSite: 'lax', secure })
        }
      }
    }
  } catch {
    // Ignore if cookie store is read-only
  }
  redirect('/login')
}
