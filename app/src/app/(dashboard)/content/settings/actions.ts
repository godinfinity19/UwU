'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'

import { denyReason, getActiveOrg } from '@/lib/org/active'
import { createSupabaseAdminClient } from '@/lib/supabase/admin'
import { createSupabaseServerClient } from '@/lib/supabase/server'

export type ContentSettingsState = { ok: boolean; message: string } | null

const schema = z.object({
  /** an HTML checkbox sends 'on' or nothing at all — absence is the false case */
  allowPublishWithoutReview: z.boolean(),
})

/**
 * Write the review policy.
 *
 * This is the ONE switch behind "can a clip go out without a person looking at
 * it". Two independent paths read it — `evaluatePublishGuard` in the UI to grey
 * out rows, and `publishClipToTargets` server-side to actually refuse — so it must
 * have exactly one home. That home is `settings.allow_publish_without_review`.
 *
 * Turning it ON is the permissive direction, so the write is org-scoped through
 * the authenticated session first and only then uses the service-role client to
 * upsert. A caller cannot name someone else's org.
 *
 * ## Org scope was not enough, and the reason is worth keeping
 *
 * This originally checked only the org, and reasoned carefully about it — while
 * never mentioning the ROLE. That reads as an oversight and is actually a trap:
 * choosing the service-role client (for a legitimate reason — the RLS policy on
 * `settings` would refuse the user's own client here) ALSO steps outside the
 * `can_write_org` policy that was the only thing enforcing roles on this table.
 *
 * The result was that a `viewer` — somebody invited purely to look — could switch
 * off the review gate for the whole organisation. Whenever this file reaches for
 * the admin client, it owes the check that the client just bypassed.
 */
export async function saveContentSettings(
  _prev: ContentSettingsState,
  formData: FormData,
): Promise<ContentSettingsState> {
  const parsed = schema.safeParse({
    allowPublishWithoutReview: formData.get('allowPublishWithoutReview') === 'on',
  })
  if (!parsed.success) return { ok: false, message: 'Invalid value.' }

  let orgId: string
  let role: Awaited<ReturnType<typeof getActiveOrg>>['role']
  try {
    ;({ orgId, role } = await getActiveOrg(createSupabaseServerClient()))
  } catch {
    return { ok: false, message: 'Please sign in again.' }
  }

  const denied = denyReason(role, 'settings.write')
  if (denied) return { ok: false, message: denied }

  const admin = createSupabaseAdminClient()
  const { error } = await admin
    .from('settings')
    .upsert(
      { org_id: orgId, allow_publish_without_review: parsed.data.allowPublishWithoutReview },
      { onConflict: 'org_id' },
    )

  if (error) {
    // The column arrives with migration 0011. Say so plainly instead of failing
    // with a Postgres error string the owner cannot act on.
    const missingColumn = error.code === '42703' || error.code === 'PGRST204'
    console.error('[content-settings] save failed:', error.message)
    return {
      ok: false,
      message: missingColumn
        ? 'This setting requires database migration 0011 to be applied first.'
        : 'Could not save settings — please try again.',
    }
  }

  revalidatePath('/content')
  revalidatePath('/content/settings')
  revalidatePath('/pipeline')

  return {
    ok: true,
    message: parsed.data.allowPublishWithoutReview
      ? 'Saved. Direct publishing from drafts is now enabled — without manual review.'
      : 'Saved. Clips now require manual review and approval before publishing.',
  }
}
