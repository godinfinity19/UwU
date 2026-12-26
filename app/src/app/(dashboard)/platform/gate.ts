import 'server-only'

import type { Locale } from '@/lib/i18n'
import { readLocale } from '@/lib/locale-server'
import { isPlatformAdmin } from '@/lib/platform/admins'
import { platformCopy, type PlatformCopy } from '@/lib/platform/copy'
import { createSupabaseServerClient } from '@/lib/supabase/server'

import type { PlatformAnswer } from './actions'

type Gate = { readonly copy: PlatformCopy; readonly locale: Locale } & (
  | { readonly refusal: PlatformAnswer }
  | { readonly refusal?: undefined; readonly admin: string }
)

/**
 * Who may press these buttons: a platform administrator, never a role. Every
 * signup owns an organization, so `owner` means nothing outside it (ADR-067).
 * Every action of the platform page asks this first.
 */
export async function gate(): Promise<Gate> {
  const locale = await readLocale()
  const copy = platformCopy(locale)
  const supabase = await createSupabaseServerClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return { copy, locale, refusal: { ok: false, text: copy.signIn } }
  if (!isPlatformAdmin(user.id)) return { copy, locale, refusal: { ok: false, text: copy.notAdmin } }
  return { copy, locale, admin: user.id }
}
