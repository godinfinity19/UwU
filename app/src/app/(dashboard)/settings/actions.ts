'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { createSupabaseServerClient } from '@/lib/supabase/server'
import { denyReason, getActiveOrg } from '@/lib/org/active'
import { rotateEncryptedColumns } from '@/lib/crypto/rotate'

export type FormState = { ok: boolean; message: string } | null

const schema = z.object({
  automation_level: z.enum(['manual', 'review', 'auto']),
  daily_post_limit: z.number().int().min(0).max(100),
  default_platforms: z.array(z.enum(['youtube', 'tiktok', 'facebook'])),
  timezone: z.string().min(1).max(64),
  ai_primary_provider: z.enum(['nim', 'ollama', 'gemini']),
  ai_fallback_provider: z.enum(['nim', 'ollama', 'gemini']),
  require_publish_confirmation: z.boolean(),
})

export async function saveSettings(_prev: FormState, formData: FormData): Promise<FormState> {
  const supabase = createSupabaseServerClient()

  let orgId: string
  let role: Awaited<ReturnType<typeof getActiveOrg>>['role']
  try {
    ;({ orgId, role } = await getActiveOrg(supabase))
  } catch {
    return { ok: false, message: 'تعذّر تحديد حسابك، سجّل الدخول من جديد.' }
  }

  /* `daily_post_limit` and `require_publish_confirmation` are the two values the
     publish guard reads, so this form edits safety policy, not preferences. RLS
     covers the write; this covers the decision, and says so in Arabic instead of
     surfacing a Postgres refusal. */
  const denied = denyReason(role, 'settings.write')
  if (denied) return { ok: false, message: denied }

  const parsed = schema.safeParse({
    automation_level: formData.get('automation_level'),
    daily_post_limit: Number(formData.get('daily_post_limit') ?? 0),
    default_platforms: formData.getAll('default_platforms'),
    timezone: formData.get('timezone'),
    ai_primary_provider: formData.get('ai_primary_provider'),
    ai_fallback_provider: formData.get('ai_fallback_provider'),
    // Unchecked checkbox → absent in FormData.
    require_publish_confirmation: formData.get('require_publish_confirmation') === 'on',
  })

  if (!parsed.success) {
    return { ok: false, message: 'توجد إعدادات غير صحيحة، راجع الحقول.' }
  }

  const { error } = await supabase
    .from('settings')
    .upsert({ org_id: orgId, ...parsed.data }, { onConflict: 'org_id' })

  if (error) {
    return { ok: false, message: `فشل الحفظ: ${error.message}` }
  }

  revalidatePath('/settings')
  return { ok: true, message: 'تم حفظ الإعدادات ✅' }
}

/**
 * Re-seal every stored secret under the active encryption key.
 *
 * ## Why this is gated on `owner` rather than on a capability
 *
 * The encryption key belongs to the DEPLOYMENT, not to a tenant: this pass
 * rewrites `org_secrets` and `n8n_connections` for every organisation on the
 * box, not only the one the caller is acting as. There is no capability for
 * "may act on the whole installation", because the capability table describes
 * what a role may do INSIDE an org — so `settings.write` would be wrong here in
 * a way that reads correct, since `admin` holds it.
 *
 * `owner` is the honest interim while this installation has one real tenant.
 * **When a second paying agency exists, this control has to move off the tenant
 * settings page onto a platform-admin surface**, or one customer's owner is
 * pressing a button that rewrites another customer's secrets.
 */
export async function rotateEncryptionKeyAction(
  _prev: FormState,
  _formData: FormData,
): Promise<FormState> {
  const supabase = createSupabaseServerClient()

  let role: Awaited<ReturnType<typeof getActiveOrg>>['role']
  try {
    ;({ role } = await getActiveOrg(supabase))
  } catch {
    return { ok: false, message: 'تعذّر تحديد حسابك، سجّل الدخول من جديد.' }
  }
  if (role !== 'owner') {
    return { ok: false, message: 'تدوير مفتاح التشفير متاح للمالك وحده.' }
  }

  try {
    const report = await rotateEncryptedColumns()

    if (report.failures.length > 0) {
      console.error('[rotate] failures:', report.failures)
      return {
        ok: false,
        message:
          `أُعيد تشفير ${report.rewritten} قيمة، لكن ${report.failures.length} فشلت — ` +
          'لم يُكتب أي صف فاشل، وبياناته كما هي. الغالب أن المفتاح السابق غير مضبوط: ' +
          'ضع المفتاح القديم في TOKEN_ENCRYPTION_KEY_PREVIOUS ثم أعِد المحاولة.',
      }
    }

    if (report.rewritten === 0) {
      return {
        ok: true,
        message:
          `لا شيء ليُدوَّر — كل الأسرار (${report.alreadyCurrent}) مشفّرة بالمفتاح الحالي ` +
          `«${report.activeKeyId}» بالفعل.`,
      }
    }

    /* The last step is a human one and the screen has to say so: while
       TOKEN_ENCRYPTION_KEY_PREVIOUS is still set, the retired key can still open
       everything, which is the state rotation exists to leave. */
    const tail = report.previousKeyConfigured
      ? ' لم يبقَ إلا حذف TOKEN_ENCRYPTION_KEY_PREVIOUS من إعدادات الخادم وإعادة النشر — قبلها يظل المفتاح القديم صالحًا.'
      : ''

    return {
      ok: true,
      message:
        `أُعيد تشفير ${report.rewritten} قيمة بالمفتاح «${report.activeKeyId}»` +
        (report.alreadyCurrent ? ` (و${report.alreadyCurrent} كانت محدَّثة)` : '') +
        '.' +
        tail,
    }
  } catch (e) {
    console.error('[rotate] failed:', e instanceof Error ? e.message : e)
    return { ok: false, message: 'تعذّر تنفيذ التدوير — راجع سجل الخادم.' }
  }
}
