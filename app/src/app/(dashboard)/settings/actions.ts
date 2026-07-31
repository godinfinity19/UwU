'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { createSupabaseServerClient } from '@/lib/supabase/server'
import { getOrgId } from '@/lib/data/org'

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
  try {
    orgId = await getOrgId(supabase)
  } catch {
    return { ok: false, message: 'تعذّر تحديد حسابك، سجّل الدخول من جديد.' }
  }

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
