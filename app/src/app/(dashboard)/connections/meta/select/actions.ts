'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { z } from 'zod'

import { commitMetaPage, discardPendingMetaSelection } from '@/lib/oauth/meta-pages'
import { denyReason, getActiveOrg } from '@/lib/org/active'
import { createSupabaseServerClient } from '@/lib/supabase/server'

export type SelectState = { ok: boolean; message: string } | null

/* A Facebook page id is a numeric string. Bounded and typed at the boundary
   because it arrives from a form — `commitMetaPage` re-verifies it against a
   live `/me/accounts` anyway, so this is the cheap gate, not the real one. */
const pageIdSchema = z.string().trim().regex(/^\d{5,32}$/, 'Invalid Facebook Page ID.')

async function actor(): Promise<{ orgId: string } | { error: SelectState }> {
  const supabase = createSupabaseServerClient()
  try {
    const { orgId, role } = await getActiveOrg(supabase)
    const denied = denyReason(role, 'settings.write')
    if (denied) return { error: { ok: false, message: denied } }
    return { orgId }
  } catch {
    return { error: { ok: false, message: 'Please sign in again.' } }
  }
}

/**
 * Bind this workspace to the chosen Page.
 *
 * On success it REDIRECTS rather than returning a message: the pending token is
 * gone by then, so this screen has nothing left to show, and leaving the person
 * on a picker whose options no longer exist is worse than moving them on. The
 * connections page reports the result from its own live vault read.
 */
export async function chooseMetaPage(_prev: SelectState, formData: FormData): Promise<SelectState> {
  const parsed = pageIdSchema.safeParse(String(formData.get('pageId') ?? ''))
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? 'Invalid selection.' }

  const who = await actor()
  if ('error' in who) return who.error

  const result = await commitMetaPage(who.orgId, parsed.data)
  if (!result.ok) return result

  revalidatePath('/connections')
  revalidatePath('/', 'layout')
  redirect('/connections?oauth_ok=facebook')
}

/** Walk away without connecting anything — and without leaving the wide user token behind. */
export async function cancelMetaSelection(): Promise<void> {
  const who = await actor()
  if ('error' in who) redirect('/connections')

  await discardPendingMetaSelection(who.orgId)
  revalidatePath('/connections')
  redirect('/connections')
}
