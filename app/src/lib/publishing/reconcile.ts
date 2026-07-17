import { createSupabaseAdminClient } from '@/lib/supabase/admin'
import { setClipStatusIfCurrent } from '@/lib/data/clips'
import type { ActivePipeline, PipelineSnapshot, RecentRun } from '@/lib/pipeline-status/types'

/**
 * Self-healing for publish jobs.
 *
 * WHY THIS EXISTS: publishing flips a clip to 'scheduled' and POSTs n8n's /publish
 * webhook. That webhook returns 200 the moment n8n ACCEPTS the request — it says
 * nothing about whether the upload SUCCEEDED. When the run then dies inside the
 * TikTok/YouTube node, n8n has no way to call us back, so nothing ever moved the
 * clip off 'scheduled': the dashboard showed "جارٍ الرفع" forever, with no error
 * and no way out. This module settles those clips against what n8n actually did.
 *
 * It only ever moves a clip BACKWARD (scheduled → approved), so the worst case of
 * a wrong guess is that the owner can press publish again — never a lost clip and
 * never a double post (the forward transition to 'published' belongs to n8n).
 */

/** A clip 'scheduled' longer than this with no live run is presumed dead. */
const STUCK_AFTER_MS = 15 * 60 * 1000
/** Bound the blast radius of one pass; the next poll picks up any remainder. */
const MAX_PER_PASS = 20
/** This runs off a poll loop — do the DB read at most this often per org. */
const THROTTLE_MS = 20_000
/** Our DB clock and n8n's are not the same clock; don't let a second of drift lie. */
const CLOCK_SKEW_MS = 60_000

/** Last reconcile per org (module-level: Node runtime, single process). */
const lastRunAt = new Map<string, number>()

export type ReconcileReason = 'failed' | 'timeout'

export type Reverted = { clipId: string; reason: ReconcileReason }

export type ReconcileResult = {
  /** Clips moved back to 'approved' this pass, with why. */
  reverted: Reverted[]
}

const NOTHING: ReconcileResult = { reverted: [] }

/** Clip ids with a publish execution n8n is actively running. */
function liveClipIds(active: ActivePipeline[]): Set<string> {
  const ids = active
    .filter((a) => a.kind === 'publish')
    .map((a) => a.clipId)
    .filter((id): id is string => id != null)
  return new Set(ids)
}

/**
 * clipId → when its most recent FAILED publish execution started.
 *
 * WHY the timestamp and not just "has a failure": a clip the owner already retried
 * still has its old failure sitting in the feed. Matching on the id alone would
 * see that corpse and instantly revert the healthy new attempt — publishing would
 * break the moment it was retried. Only a failure that started at-or-after the
 * clip was scheduled can be talking about the current attempt.
 */
function failureStartByClip(recent: RecentRun[]): Map<string, number> {
  const starts = new Map<string, number>()
  for (const r of recent) {
    if (r.kind !== 'publish' || r.outcome !== 'error' || !r.clipId || !r.startedAt) continue
    const t = Date.parse(r.startedAt)
    if (Number.isNaN(t)) continue
    const seen = starts.get(r.clipId)
    if (seen == null || t > seen) starts.set(r.clipId, t)
  }
  return starts
}

/**
 * Decide one clip's fate. Returns null for "leave it alone" — the default, because
 * only positive evidence of death may move a clip.
 *
 * `scheduledAt` is the clip's `updated_at`: publishing writes it in the same guarded
 * update that sets 'scheduled', so it IS the moment this attempt began. If it can't
 * be read we have nothing to correlate against and the clip is left untouched.
 */
function verdict(
  clipId: string,
  scheduledAtIso: string | null,
  live: Set<string>,
  failureStart: Map<string, number>,
  now: number,
): Reverted | null {
  if (live.has(clipId)) return null // (c) a run is still working on it

  const scheduledAt = scheduledAtIso ? Date.parse(scheduledAtIso) : Number.NaN
  if (Number.isNaN(scheduledAt)) return null

  const failedAt = failureStart.get(clipId)
  if (failedAt != null && failedAt >= scheduledAt - CLOCK_SKEW_MS) {
    return { clipId, reason: 'failed' } // (a) this attempt is known dead
  }
  // (b) no live run, no verdict, and far too old: the run died without a trace.
  // A publish that has been going 15 minutes is stuck by our own definition
  // (see TIMING.publish.stuckMaxSec), so reverting only re-offers the button.
  if (now - scheduledAt > STUCK_AFTER_MS) return { clipId, reason: 'timeout' }
  return null
}

/**
 * Settle clips stuck in 'scheduled' against the pipeline snapshot.
 *
 * WHY it takes the snapshot instead of querying n8n itself: the caller has just
 * built one, and it already carries exactly what we need — every recent publish
 * execution's kind, clipId, outcome and error. Re-deriving that here would double
 * the n8n call budget to learn nothing new. This keeps reconciliation at a cost of
 * one indexed SELECT (throttled) plus a guarded UPDATE per genuinely dead clip.
 *
 * Rules, in order:
 *  c) a clip with a RUNNING publish execution is healthy → never touched,
 *  a) a FAILED publish execution from THIS attempt names it → revert it,
 *  b) 'scheduled' for > STUCK_AFTER_MS with no live run → revert it (timeout).
 */
export async function reconcilePublishJobs(
  orgId: string,
  snapshot: PipelineSnapshot,
): Promise<ReconcileResult> {
  const now = Date.now()
  const last = lastRunAt.get(orgId) ?? 0
  if (now - last < THROTTLE_MS) return NOTHING
  lastRunAt.set(orgId, now)

  const admin = createSupabaseAdminClient()
  const { data, error } = await admin
    .from('clips')
    .select('id, updated_at')
    .eq('org_id', orgId)
    .eq('status', 'scheduled')
    .limit(MAX_PER_PASS)
  if (error) throw new Error(`reconcilePublishJobs: reading scheduled clips failed: ${error.message}`)

  const scheduled = data ?? []
  if (!scheduled.length) return NOTHING

  const live = liveClipIds(snapshot.active)
  const failureStart = failureStartByClip(snapshot.recent)

  const doomed = scheduled
    .map((c) => verdict(c.id, c.updated_at, live, failureStart, now))
    .filter((c): c is Reverted => c != null)

  if (!doomed.length) return NOTHING

  // Guarded transition: only flips a clip that is STILL 'scheduled', so a publish
  // that succeeded between our SELECT and now is never clobbered — and re-running
  // this pass is a no-op (idempotent).
  const settled = await Promise.all(
    doomed.map(async (c) => {
      const moved = await setClipStatusIfCurrent(orgId, c.clipId, 'scheduled', 'approved')
      return moved ? c : null
    }),
  )
  const reverted = settled.filter((c): c is Reverted => c != null)

  if (reverted.length) {
    // The n8n error text itself reaches the user through the snapshot's
    // RecentRun.errorMessage (same feed, carrying kind/platform/clipId) — the
    // clips table has no column to park it in and inventing a migration for a
    // transient message would be the wrong trade. Log it so ops can correlate.
    console.warn(
      '[publishing/reconcile] reverted stuck clips →',
      reverted.map((c) => `${c.clipId}(${c.reason})`).join(', '),
    )
  }
  return { reverted }
}
