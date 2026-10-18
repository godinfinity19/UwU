'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { createSupabaseServerClient } from '@/lib/supabase/server'
import { denyReason, getActiveOrg } from '@/lib/org/active'

export type FormState = { ok: boolean; message: string } | null

const emptyToNull = (v: FormDataEntryValue | null) => {
  const s = typeof v === 'string' ? v.trim() : ''
  return s === '' ? null : s
}

const schema = z.object({
  niche: z.string().max(200).nullable(),
  content_description: z.string().max(2000).nullable(),
  main_goal: z.string().max(500).nullable(),
  target_audience: z.string().max(500).nullable(),
  budget_monthly: z.number().min(0).max(1_000_000).nullable(),
  device: z.enum(['phone', 'computer', 'both']).nullable(),
  current_plan: z.string().max(1000).nullable(),
  languages: z.string().max(200).nullable(),
  tone: z.string().max(200).nullable(),
  posting_frequency: z.string().max(200).nullable(),
  notes: z.string().max(4000).nullable(),
})

export async function saveContentProfile(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const supabase = createSupabaseServerClient()

  let orgId: string
  let role: Awaited<ReturnType<typeof getActiveOrg>>['role']
  try {
    ;({ orgId, role } = await getActiveOrg(supabase))
  } catch {
    return { ok: false, message: 'Could not verify your account. Please sign in again.' }
  }

  /* The content profile steers what the AI writes for the whole org, so it is
     editorial content rather than a personal preference — `content.edit`, which
     a viewer does not hold. */
  const denied = denyReason(role, 'content.edit')
  if (denied) return { ok: false, message: denied }

  const budgetRaw = emptyToNull(formData.get('budget_monthly'))
  const deviceRaw = emptyToNull(formData.get('device'))

  const parsed = schema.safeParse({
    niche: emptyToNull(formData.get('niche')),
    content_description: emptyToNull(formData.get('content_description')),
    main_goal: emptyToNull(formData.get('main_goal')),
    target_audience: emptyToNull(formData.get('target_audience')),
    budget_monthly: budgetRaw === null ? null : Number(budgetRaw),
    device: deviceRaw,
    current_plan: emptyToNull(formData.get('current_plan')),
    languages: emptyToNull(formData.get('languages')),
    tone: emptyToNull(formData.get('tone')),
    posting_frequency: emptyToNull(formData.get('posting_frequency')),
    notes: emptyToNull(formData.get('notes')),
  })

  if (!parsed.success) {
    return { ok: false, message: 'Invalid data. Please check the fields.' }
  }

  const { error } = await supabase
    .from('content_profile')
    .upsert({ org_id: orgId, ...parsed.data }, { onConflict: 'org_id' })

  if (error) {
    return { ok: false, message: `Save failed: ${error.message}` }
  }

  revalidatePath('/profile')
  revalidatePath('/overview')
  return { ok: true, message: 'Content profile saved ✅' }
}
