'use server'

import { redirect } from 'next/navigation'
import { createSupabaseServerClient } from '@/lib/supabase/server'
import { appUrl } from '@/lib/urls'

/** Sign the user out and return to the login page. */
export async function signOut(): Promise<void> {
  const supabase = createSupabaseServerClient()
  await supabase.auth.signOut()
  // Absolute: sign-out happens on the dashboard host, /login lives on the apex.
  redirect(`${appUrl()}/login`)
}
