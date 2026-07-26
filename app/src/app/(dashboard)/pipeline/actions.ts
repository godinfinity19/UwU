'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { createSupabaseServerClient } from '@/lib/supabase/server'
import { getOrgId } from '@/lib/data/org'
import { createPipelineTrigger } from '@/lib/n8n'
import type { PipelineTrigger, TriggerResult } from '@/lib/n8n'
import {
  CLIP_ACTIONS,
  setClipStatus,
  setClipStatusIfCurrent,
  deleteClipCompletely,
  getClipPresignedUrl,
} from '@/lib/data/clips'
import { hasActivePost, createScheduledPost } from '@/lib/data/posts'
import { UserFacingError } from '@/lib/errors'

export type ActionState = { ok: boolean; message: string } | null

const youtubeUrl = z
  .string()
  .trim()
  .url()
  .refine((u) => /(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/shorts\/)/.test(u), {
    message: 'رابط يوتيوب غير صالح.',
  })
const clipId = z.string().uuid()
/** Kept in sync with the DB `Platform` union; validated at the form boundary (§5). */
const publishPlatform = z.enum(['youtube', 'tiktok', 'facebook', 'snapchat'])

async function resolveOrg(): Promise<{ orgId: string } | { error: ActionState }> {
  const supabase = createSupabaseServerClient()
  try {
    return { orgId: await getOrgId(supabase) }
  } catch {
    return { error: { ok: false, message: 'سجّل الدخول من جديد.' } }
  }
}

/** Turn an internal error into a safe user message + a server-side log (§6). */
function toUserMessage(e: unknown, fallback: string): string {
  console.error('[pipeline]', e instanceof Error ? e.message : e)
  return e instanceof UserFacingError ? e.message : fallback
}

/** Shared create-trigger → run → revalidate scaffold for the "start" actions. */
async function runTrigger(fn: (t: PipelineTrigger) => Promise<TriggerResult>): Promise<ActionState> {
  const org = await resolveOrg()
  if ('error' in org) return org.error
  try {
    const trigger = await createPipelineTrigger(org.orgId)
    const result = await fn(trigger)
    revalidatePath('/pipeline')
    return result
  } catch (e) {
    return { ok: false, message: toUserMessage(e, 'تعذّر بدء التشغيل — راجع اتصال n8n.') }
  }
}

/** Start the clip pipeline for a pasted YouTube URL. */
export async function startClipJob(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const parsed = youtubeUrl.safeParse(String(formData.get('url') ?? ''))
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? 'رابط غير صالح.' }
  return runTrigger((t) => t.startClipJob(parsed.data))
}

/** Ask the resolver to process the channel's latest landscape video. */
export async function processLatest(_prev: ActionState, _formData: FormData): Promise<ActionState> {
  return runTrigger((t) => t.processLatest())
}

/** Publish an approved clip to the chosen platform via the unified n8n publish webhook. */
export async function publishClip(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const parsed = clipId.safeParse(String(formData.get('id') ?? ''))
  if (!parsed.success) return { ok: false, message: 'مقطع غير صالح.' }
  const platform = publishPlatform.safeParse(String(formData.get('platform') ?? ''))
  if (!platform.success) return { ok: false, message: 'منصة غير صالحة.' }

  const org = await resolveOrg()
  if ('error' in org) return org.error

  try {
    const trigger = await createPipelineTrigger(org.orgId)
    // Publishable straight from a draft (the owner reviews as they publish), or
    // from an already-approved clip. The atomic CAS is still the real gate: a
    // clip that is scheduled/published/rejected can't be (re-)published, so the
    // "no double post" guarantee survives even though the UI now offers publish
    // on drafts (§5/§8 — never trust the UI alone).
    const gated = await setClipStatusIfCurrent(org.orgId, parsed.data, ['draft', 'approved'], 'scheduled')
    if (!gated) {
      revalidatePath('/pipeline')
      return { ok: false, message: 'المقطع ده مش متاح للنشر دلوقتي.' }
    }
    // Presigned media URL: the clip bucket is private, so this is how n8n reads the
    // bytes to push to the platform. The URL itself never leaves n8n.
    const storageUrl = await getClipPresignedUrl(org.orgId, parsed.data)
    const result = await trigger.publishClip({ clipId: parsed.data, platform: platform.data, storageUrl })
    // If n8n rejected/was unreachable, revert so the clip isn't stuck publishing.
    if (!result.ok) await setClipStatus(org.orgId, parsed.data, 'approved')
    revalidatePath('/pipeline')
    return result
  } catch (e) {
    return { ok: false, message: toUserMessage(e, 'تعذّر النشر — راجع اتصال n8n.') }
  }
}

/** One publish target chosen in the modal: a platform + its metadata + optional schedule. */
const publishTargetSchema = z.object({
  platform: publishPlatform,
  title: z.string().trim().max(200).nullable(),
  hashtags: z.array(z.string().trim().max(60)).max(30),
  scheduledAt: z.string().datetime().nullable(),
})

/**
 * Publish a clip to several platforms at once (the publish modal). Each target is
 * published now or scheduled for later; a per-(clip, platform) guard means
 * re-opening the modal never double-posts an already-active target. Publishing
 * from a draft is allowed because that guard — not the clip status — is the real
 * "no double post" gate.
 */
export async function publishClipToTargets(clipId: string, rawTargets: unknown): Promise<ActionState> {
  const id = z.string().uuid().safeParse(clipId)
  if (!id.success) return { ok: false, message: 'مقطع غير صالح.' }
  const parsed = z.array(publishTargetSchema).min(1).max(10).safeParse(rawTargets)
  if (!parsed.success) return { ok: false, message: 'اختار منصة واحدة على الأقل.' }

  const org = await resolveOrg()
  if ('error' in org) return org.error

  const nowMs = Date.now()
  const isFuture = (iso: string | null): boolean => iso != null && new Date(iso).getTime() > nowMs

  try {
    const trigger = await createPipelineTrigger(org.orgId)

    // Scheduled targets → store a row the cron will publish later (skip dupes).
    let scheduled = 0
    for (const t of parsed.data.filter((x) => isFuture(x.scheduledAt))) {
      if (await hasActivePost(org.orgId, id.data, t.platform)) continue
      await createScheduledPost(org.orgId, {
        clipId: id.data,
        platform: t.platform,
        title: t.title,
        hashtags: t.hashtags,
        scheduledAt: t.scheduledAt as string,
      })
      scheduled += 1
    }

    // Now targets → fire immediately (skip any platform that already has a post).
    const nowTargets: typeof parsed.data = []
    for (const t of parsed.data.filter((x) => !isFuture(x.scheduledAt))) {
      if (!(await hasActivePost(org.orgId, id.data, t.platform))) nowTargets.push(t)
    }

    let published = 0
    let failed = 0
    if (nowTargets.length) {
      const gated = await setClipStatusIfCurrent(org.orgId, id.data, ['draft', 'approved'], 'scheduled')
      const storageUrl = await getClipPresignedUrl(org.orgId, id.data)
      for (const t of nowTargets) {
        const res = await trigger.publishClip({
          clipId: id.data,
          platform: t.platform,
          storageUrl,
          title: t.title,
          hashtags: t.hashtags,
        })
        if (res.ok) published += 1
        else failed += 1
      }
      // Nothing actually went out → don't leave the clip stuck on 'scheduled'.
      if (published === 0 && gated) await setClipStatus(org.orgId, id.data, 'approved')
    }

    revalidatePath('/studio')
    revalidatePath('/content')
    revalidatePath('/pipeline')

    if (published === 0 && scheduled === 0 && failed === 0) {
      return { ok: false, message: 'المنصات المختارة كلها منشورة أو مجدولة بالفعل.' }
    }
    const parts: string[] = []
    if (published) parts.push(`نشر على ${published} منصة`)
    if (scheduled) parts.push(`جدولة ${scheduled}`)
    if (failed) parts.push(`فشل ${failed}`)
    return { ok: published + scheduled > 0, message: `${parts.join(' • ')} ✅` }
  } catch (e) {
    return { ok: false, message: toUserMessage(e, 'تعذّر النشر — راجع اتصال n8n.') }
  }
}

/** Delete a clip everywhere: platform + Storage + DB (org-scoped). */
export async function deleteClip(formData: FormData): Promise<void> {
  const parsed = clipId.safeParse(String(formData.get('id') ?? ''))
  if (!parsed.success) return

  const org = await resolveOrg()
  if ('error' in org) return

  await deleteClipCompletely(org.orgId, parsed.data)
  revalidatePath('/pipeline')
}

/** Approve / reject / reset a draft clip (org-scoped, validated at the boundary). */
export async function updateClipStatus(formData: FormData): Promise<void> {
  const parsed = z
    .object({ id: z.string().uuid(), action: z.enum(['approve', 'reject', 'reset']) })
    .safeParse({ id: formData.get('id'), action: formData.get('action') })
  if (!parsed.success) return

  const org = await resolveOrg()
  if ('error' in org) return

  await setClipStatus(org.orgId, parsed.data.id, CLIP_ACTIONS[parsed.data.action])
  revalidatePath('/pipeline')
}
