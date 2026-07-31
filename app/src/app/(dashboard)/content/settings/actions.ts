'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'

import { getOrgId } from '@/lib/data/org'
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
 * the authenticated session first (`getOrgId` reads the caller's own profile) and
 * only then uses the service-role client to upsert. A caller cannot name someone
 * else's org.
 */
export async function saveContentSettings(
  _prev: ContentSettingsState,
  formData: FormData,
): Promise<ContentSettingsState> {
  const parsed = schema.safeParse({
    allowPublishWithoutReview: formData.get('allowPublishWithoutReview') === 'on',
  })
  if (!parsed.success) return { ok: false, message: 'قيمة غير صالحة.' }

  let orgId: string
  try {
    orgId = await getOrgId(createSupabaseServerClient())
  } catch {
    return { ok: false, message: 'سجّل الدخول من جديد.' }
  }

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
        ? 'هذا الإعداد يحتاج تطبيق ميجريشن 0011 على قاعدة البيانات أولًا.'
        : 'تعذّر الحفظ — حاول مرة أخرى.',
    }
  }

  revalidatePath('/content')
  revalidatePath('/content/settings')
  revalidatePath('/pipeline')

  return {
    ok: true,
    message: parsed.data.allowPublishWithoutReview
      ? 'تم الحفظ. أصبح النشر متاحًا من المسوّدة مباشرة — دون مراجعة.'
      : 'تم الحفظ. لا نشر إلا بعد أن تراجع وتعتمد بنفسك.',
  }
}
