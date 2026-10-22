'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { createSupabaseServerClient } from '@/lib/supabase/server'
import { denyReason, getActiveOrg, require_ } from '@/lib/org/active'
import type { Capability, MemberRole } from '@/lib/org/types'
import { createPipelineTrigger } from '@/lib/n8n'
import type { PipelineTrigger, TriggerResult } from '@/lib/n8n'
import { PUBLISH_PLATFORMS } from '@/lib/publishing/targets'
import type { ClipStatus, Platform } from '@/types/db'
import {
  CLIP_ACTIONS,
  getClipStatus,
  setClipStatus,
  setClipStatusIfCurrent,
  deleteClipCompletely,
  getClipPresignedUrl,
  updateClipMetadata,
} from '@/lib/data/clips'
import {
  countPublishedToday,
  createScheduledPost,
  getPublishPolicy,
  hasActivePost,
} from '@/lib/data/posts'
import { evaluatePublishGuard } from '@/lib/guardrails/policy'
import { findProcessedSource, youtubeVideoId } from '@/lib/data/sources'
import { assertMonthlyQuota } from '@/lib/plans/quota'
import { UserFacingError } from '@/lib/errors'
import { judgeTikTokTargetForOrg } from '@/lib/publishing/tiktok-target'
import type { TikTokPostInfo } from '@/lib/publishing/tiktok-options'

export type ActionState = { ok: boolean; message: string } | null

const youtubeUrl = z
  .string()
  .trim()
  .url()
  .refine((u) => /(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/shorts\/)/.test(u), {
    message: 'Invalid YouTube URL.',
  })
const clipId = z.string().uuid()
/** Derived from the publish registry so the boundary can never drift from the
 *  platforms the modal actually offers (§2 one source of truth / §5). */
const publishPlatform = z.enum(PUBLISH_PLATFORMS.map((p) => p.id) as [Platform, ...Platform[]])

/**
 * The actor: which org, and what they may do in it.
 *
 * It used to return the org id alone, which is why every action in this file
 * knew WHERE it was writing and not WHETHER the caller was allowed to. A Server
 * Action is a public HTTP endpoint — hiding the button hides nothing — so the
 * role travels with the org from here on.
 */
async function resolveOrg(): Promise<{ orgId: string; role: MemberRole } | { error: ActionState }> {
  const supabase = createSupabaseServerClient()
  try {
    const { orgId, role } = await getActiveOrg(supabase)
    return { orgId, role }
  } catch {
    return { error: { ok: false, message: 'Please sign in again.' } }
  }
}

/** The capability gate in this file's return shape: `null` means allowed. */
function deny(role: MemberRole, capability: Capability): ActionState | null {
  const reason = denyReason(role, capability)
  return reason ? { ok: false, message: reason } : null
}

/** Turn an internal error into a safe user message + a server-side log (§6). */
function toUserMessage(e: unknown, fallback: string): string {
  console.error('[pipeline]', e instanceof Error ? e.message : e)
  return e instanceof UserFacingError ? e.message : fallback
}

/**
 * Shared create-trigger → run → revalidate scaffold for the "start" actions.
 *
 * The plan quota is asserted HERE rather than inside `createPipelineTrigger`,
 * because `publishClipToTargets` and the publish-due cron build the same trigger:
 * a spent allowance must refuse a NEW source video, never strand clips that were
 * already cut and paid for.
 */
async function runTrigger(fn: (t: PipelineTrigger) => Promise<TriggerResult>): Promise<ActionState> {
  const org = await resolveOrg()
  if ('error' in org) return org.error
  // Cutting a source video spends the org's monthly quota — an edit, not a read.
  const denied = deny(org.role, 'content.edit')
  if (denied) return denied
  try {
    await assertMonthlyQuota(org.orgId)
    const trigger = await createPipelineTrigger(org.orgId)
    const result = await fn(trigger)
    revalidatePath('/pipeline')
    return result
  } catch (e) {
    return { ok: false, message: toUserMessage(e, 'Could not start run — check your n8n connection.') }
  }
}

/**
 * Start the clip pipeline for a pasted YouTube URL.
 *
 * Pasting a link by hand is an explicit human intent, so it ALWAYS runs — even
 * for a video that was cut before (`force`). Only the automatic "process latest"
 * path keeps the dedup, so the channel watcher can't re-cut the same upload on
 * every pass.
 *
 * WHY the pre-flight lookup remains: the pipeline used to stop silently at its
 * dedup gate while the webhook still 200'd, so the dashboard answered "started ✅"
 * for work that could never produce a clip. We now look the video up purely to
 * tell the truth in the response — a repeat is announced, not blocked.
 */
export async function startClipJob(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const parsed = youtubeUrl.safeParse(String(formData.get('url') ?? ''))
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? 'Invalid URL.' }

  const org = await resolveOrg()
  if ('error' in org) return org.error

  const videoId = youtubeVideoId(parsed.data)
  const existing = videoId ? await findProcessedSource(org.orgId, videoId) : null

  const result = await runTrigger((t) => t.startClipJob(parsed.data, true))
  if (result?.ok && existing) {
    return {
      ...result,
      message: `This video was already clipped (${existing.clip_count} clips) — re-clipping now ✅ New clips will be added alongside the existing ones in ~15 minutes.`,
    }
  }
  return result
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
  /** TikTok's required publish choices; parsed and judged by `lib/publishing/tiktok-target` (PRD-1). */
  tiktok: z.unknown().optional(),
})

/**
 * Publish a clip to several platforms at once (the publish modal). Each target is
 * published now or scheduled for later; a per-(clip, platform) guard means
 * re-opening the modal never double-posts an already-active target. Publishing
 * from a draft is allowed because that guard — not the clip status — is the real
 * "no double post" gate.
 */
export async function publishClipToTargets(
  clipId: string,
  rawTargets: unknown,
  /**
   * Did a HUMAN review this fan-out and ask for it?
   *
   * This is what `settings.require_publish_confirmation` actually guards. Its
   * purpose (SECURITY.md) is to stop the AI agent publishing on its own, not to
   * make a person click twice — so a UI where the owner saw the platforms, the
   * per-platform title and the schedule and then pressed "publish" passes `true`.
   *
   * Any autonomous caller — the agent tools, a future automation — must pass
   * `false` (the default), and will be refused while the setting is on. Defaulting
   * to false is the safe direction: a caller that does not think about this is
   * treated as not having asked.
   */
  confirmed = false,
): Promise<ActionState> {
  const id = z.string().uuid().safeParse(clipId)
  if (!id.success) return { ok: false, message: 'Invalid clip.' }
  const parsed = z.array(publishTargetSchema).min(1).max(10).safeParse(rawTargets)
  if (!parsed.success) return { ok: false, message: 'Select at least one platform.' }

  const org = await resolveOrg()
  if ('error' in org) return org.error

  /* Publishing is the one irreversible act in the product: it puts the org's
     name on somebody else's platform. `content.publish` is held by owner and
     admin only — a `member` may cut and edit clips, and still cannot send one
     out. Checked before the guard below, because "you may not publish at all"
     outranks "not right now". */
  const denied = deny(org.role, 'content.publish')
  if (denied) return denied

  /**
   * The guardrail, enforced SERVER-SIDE — which it previously was not.
   *
   * `evaluatePublishGuard` has existed in `lib/guardrails/policy.ts` since the
   * first phase, its own doc comment claims "no action bypasses these", and it had
   * **no call site**: the transplanted capability registry documents the gap
   * verbatim ("daily limit is saved, but nothing enforces it"). So `daily_post_limit` and
   * `require_publish_confirmation` were settings the owner could change that
   * changed nothing — a lie told by the settings page.
   *
   * The publish sheet computes the same verdict client-side to grey out rows, but
   * a client-side check is a hint, not a guard: this action is directly callable.
   */
  const policy = await getPublishPolicy(org.orgId)
  const guard = evaluatePublishGuard(policy, await countPublishedToday(org.orgId, policy.timezone))
  if (guard.status === 'blocked') return { ok: false, message: guard.reason }
  if (guard.status === 'needs_confirmation' && !confirmed) {
    return { ok: false, message: guard.reason }
  }

  /**
   * Human review, enforced on THIS side of the wire.
   *
   * The UI's guard (`evaluatePublishGuard` in lib/studio/derive.ts) reads the same
   * setting to grey out rows, but this action is directly callable, so the answer
   * cannot live only in the sheet. Until now the two disagreed outright: the guard
   * refused every draft while this action let one through, so whether a draft could
   * publish depended on which door you came in by. `/content/settings` owns the
   * switch and both doors read it.
   */
  const status = await getClipStatus(org.orgId, id.data)
  if (status === null) return { ok: false, message: 'Clip not found.' }
  const reviewed = status === 'approved' || (policy.allow_publish_without_review && status === 'draft')
  if (!reviewed) {
    return {
      ok: false,
      message:
        status === 'draft'
          ? 'This clip is still a draft and requires review. Approve it on the Content page, or enable "Publish without review" in Content Settings.'
          : 'This clip is not in a publishable state.',
    }
  }

  const nowMs = Date.now()
  const isFuture = (iso: string | null): boolean => iso != null && new Date(iso).getTime() > nowMs

  /**
   * TikTok's publish controls are a condition of its App Review, and this action
   * is a public endpoint — so the choices the sheet collected are judged HERE,
   * against a fresh `creator_info`, before anything is scheduled or sent (PRD-1).
   * A refusal names the unmet rule, exactly as the sheet would have.
   */
  const tiktokPostInfoByTarget = new Map<number, TikTokPostInfo>()
  for (const [index, t] of parsed.data.entries()) {
    if (t.platform !== 'tiktok') continue
    const verdict = await judgeTikTokTargetForOrg(org.orgId, t.tiktok)
    if (!verdict.ok) return { ok: false, message: `TikTok: ${verdict.message}` }
    tiktokPostInfoByTarget.set(index, verdict.postInfo)
  }
  const tiktokPostInfoFor = (t: (typeof parsed.data)[number]): TikTokPostInfo | undefined =>
    tiktokPostInfoByTarget.get(parsed.data.indexOf(t))

  try {
    const trigger = await createPipelineTrigger(org.orgId)

    // Scheduled targets → store a row the cron will publish later (skip dupes).
    let scheduled = 0
    for (const t of parsed.data.filter((x) => isFuture(x.scheduledAt))) {
      if (await hasActivePost(org.orgId, id.data, t.platform)) continue
      const tiktok = tiktokPostInfoFor(t)
      await createScheduledPost(org.orgId, {
        clipId: id.data,
        platform: t.platform,
        title: t.title,
        hashtags: t.hashtags,
        scheduledAt: t.scheduledAt as string,
        options: tiktok ? { tiktok } : {},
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
      /**
       * The atomic claim. `from` is narrowed by the review setting, so a draft can
       * only be claimed when publishing-without-review is on — the same rule as
       * above, but enforced by the WHERE clause, which is what makes two
       * simultaneous clicks safe.
       *
       * If the claim fails the clip was not in a publishable state (someone else
       * got there first, or it moved), and we stop. It previously fired the
       * publish webhook anyway and only used `gated` to decide whether to roll the
       * status back — so a lost race still published.
       */
      const claimable: ClipStatus[] = policy.allow_publish_without_review ? ['draft', 'approved'] : ['approved']
      const gated = await setClipStatusIfCurrent(org.orgId, id.data, claimable, 'scheduled')
      if (!gated) {
        return { ok: false, message: 'Clip status changed before publishing started — refresh the page and try again.' }
      }
      const storageUrl = await getClipPresignedUrl(org.orgId, id.data)
      for (const t of nowTargets) {
        const res = await trigger.publishClip({
          clipId: id.data,
          platform: t.platform,
          storageUrl,
          title: t.title,
          hashtags: t.hashtags,
          tiktokPostInfo: tiktokPostInfoFor(t) ?? null,
        })
        if (res.ok) published += 1
        else failed += 1
      }
      // Nothing actually went out → don't leave the clip stuck on 'scheduled'.
      // `gated` is necessarily true here — we returned above if the claim failed.
      if (published === 0) await setClipStatus(org.orgId, id.data, 'approved')
    }

    revalidatePath('/studio')
    revalidatePath('/content')
    revalidatePath('/pipeline')

    if (published === 0 && scheduled === 0 && failed === 0) {
      return { ok: false, message: 'All selected platforms are already published or scheduled.' }
    }
    const parts: string[] = []
    if (published) parts.push(`Published to ${published} platform${published === 1 ? '' : 's'}`)
    if (scheduled) parts.push(`Scheduled ${scheduled}`)
    if (failed) parts.push(`Failed ${failed}`)
    return { ok: published + scheduled > 0, message: `${parts.join(' • ')} ✅` }
  } catch (e) {
    return { ok: false, message: toUserMessage(e, 'Could not publish — check your n8n connection.') }
  }
}

/** Delete a clip everywhere: platform + Storage + DB (org-scoped). */
export async function deleteClip(formData: FormData): Promise<void> {
  const parsed = clipId.safeParse(String(formData.get('id') ?? ''))
  if (!parsed.success) return

  const org = await resolveOrg()
  if ('error' in org) return

  /* These two actions return void, so there is no state to refuse into — and a
     silent no-op would be worse than an error, because the row would still be on
     screen and the caller would believe it was gone. `require_` throws into the
     dashboard's error boundary, which is the honest outcome for a request that
     should never have been made from a UI that hides the control. */
  require_(org.role, 'content.edit')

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
  require_(org.role, 'content.edit')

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
  if (!parsed.success) return { ok: false, message: 'Invalid data.' }

  const org = await resolveOrg()
  if ('error' in org) return org.error
  const denied = deny(org.role, 'content.edit')
  if (denied) return denied

  try {
    await updateClipMetadata(org.orgId, parsed.data.id, {
      title: parsed.data.title || null,
      caption: parsed.data.caption || null,
      hashtags: parseHashtags(parsed.data.hashtags),
    })
    revalidatePath('/pipeline')
    revalidatePath('/content')
    revalidatePath('/studio')
    return { ok: true, message: 'Changes saved ✅' }
  } catch (e) {
    return { ok: false, message: toUserMessage(e, 'Could not save changes.') }
  }
}
