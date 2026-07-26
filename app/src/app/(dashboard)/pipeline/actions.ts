'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { createSupabaseServerClient } from '@/lib/supabase/server'
import { getOrgId } from '@/lib/data/org'
import { createPipelineTrigger } from '@/lib/n8n'
import type { PipelineTrigger, TriggerResult } from '@/lib/n8n'
import { PUBLISH_PLATFORMS } from '@/lib/publishing/targets'
import type { Platform } from '@/types/db'
import {
  CLIP_ACTIONS,
  setClipStatus,
  setClipStatusIfCurrent,
  deleteClipCompletely,
  getClipPresignedUrl,
  updateClipMetadata,
} from '@/lib/data/clips'
import { hasActivePost, createScheduledPost } from '@/lib/data/posts'
import { findProcessedSource, youtubeVideoId } from '@/lib/data/sources'
import { UserFacingError } from '@/lib/errors'

export type ActionState = {
  ok: boolean
  message: string
  /** Machine-readable outcome so the UI can offer the right follow-up (not string-matching). */
  code?: 'already_processed'
} | null

const youtubeUrl = z
  .string()
  .trim()
  .url()
  .refine((u) => /(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/shorts\/)/.test(u), {
    message: 'رابط يوتيوب غير صالح.',
  })
const clipId = z.string().uuid()
/** Derived from the publish registry so the boundary can never drift from the
 *  platforms the modal actually offers (§2 one source of truth / §5). */
const publishPlatform = z.enum(PUBLISH_PLATFORMS.map((p) => p.id) as [Platform, ...Platform[]])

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

/**
 * Start the clip pipeline for a pasted YouTube URL.
 *
 * Pre-flight dedup check: the n8n pipeline stops silently at its own dedup gate
 * when a video was already processed — the webhook still 200s, so the dashboard
 * used to answer "started ✅" for work that would never produce a single clip.
 * We now detect that here and say so, offering an explicit re-cut instead
 * (`force`), which the workflow's gate honours.
 */
export async function startClipJob(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const parsed = youtubeUrl.safeParse(String(formData.get('url') ?? ''))
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? 'رابط غير صالح.' }
  const force = String(formData.get('force') ?? '') === 'true'

  if (!force) {
    const org = await resolveOrg()
    if ('error' in org) return org.error
    const videoId = youtubeVideoId(parsed.data)
    if (videoId) {
      const existing = await findProcessedSource(org.orgId, videoId)
      if (existing) {
        return {
          ok: false,
          code: 'already_processed',
          message:
            existing.clip_count > 0
              ? `الفيديو ده اتقطّع قبل كده وطلع منه ${existing.clip_count} مقطع — افتحه من «الاستوديو» تحت. لو عايز تقصّه من جديد اضغط «أعد القص».`
              : 'الفيديو ده مسجّل عندنا قبل كده لكن من غير مقاطع — اضغط «أعد القص» عشان نعيد المحاولة.',
        }
      }
    }
  }

  return runTrigger((t) => t.startClipJob(parsed.data, force))
}

/** Ask the resolver to process the channel's latest landscape video. */
export async function processLatest(_prev: ActionState, _formData: FormData): Promise<ActionState> {
  return runTrigger((t) => t.processLatest())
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

/** "#a #b, c" → ['a','b','c'] (strip '#', dedupe, cap) — matches the publish modal. */
function parseHashtags(raw: string): string[] {
  return [
    ...new Set(
      raw
        .split(/[\s,]+/)
        .map((t) => t.replace(/^#+/, '').trim())
        .filter(Boolean),
    ),
  ].slice(0, 30)
}

/** Edit a clip's title / caption / hashtags from the ⋮ menu (org-scoped, validated). */
export async function saveClipMetadata(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const parsed = z
    .object({
      id: z.string().uuid(),
      title: z.string().trim().max(200),
      caption: z.string().trim().max(2000),
      hashtags: z.string().max(1000),
    })
    .safeParse({
      id: formData.get('id'),
      title: String(formData.get('title') ?? ''),
      caption: String(formData.get('caption') ?? ''),
      hashtags: String(formData.get('hashtags') ?? ''),
    })
  if (!parsed.success) return { ok: false, message: 'بيانات غير صالحة.' }

  const org = await resolveOrg()
  if ('error' in org) return org.error

  try {
    await updateClipMetadata(org.orgId, parsed.data.id, {
      title: parsed.data.title || null,
      caption: parsed.data.caption || null,
      hashtags: parseHashtags(parsed.data.hashtags),
    })
    revalidatePath('/pipeline')
    revalidatePath('/content')
    revalidatePath('/studio')
    return { ok: true, message: 'اتحفظت التعديلات ✅' }
  } catch (e) {
    return { ok: false, message: toUserMessage(e, 'تعذّر حفظ التعديلات.') }
  }
}
