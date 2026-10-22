import type { Platform } from '@/types/db'
import type { TikTokPostInfo } from '@/lib/publishing/tiktok-options'

/** Port: how the application triggers pipeline runs, independent of n8n. */
export type TriggerResult = { ok: boolean; message: string }

/**
 * A publish request for one approved clip to one platform. `storageUrl` is a
 * presigned read link to the clip's media — platforms that ingest by URL
 * (e.g. TikTok's Content Posting API, PULL_FROM_URL) need it; it may be null
 * when the media isn't ready yet, letting the workflow decide how to react.
 */
export type PublishRequest = {
  clipId: string
  platform: Platform
  storageUrl: string | null
  /** Per-platform title override (else the workflow derives it from the clip caption). */
  title?: string | null
  /** Per-platform hashtags (rendered into the platform description). */
  hashtags?: string[]
  /**
   * TikTok's `post_info` — the audience, interaction and disclosure choices the
   * creator made in the sheet, already validated server-side (PRD-1). Only ever
   * present for `platform: 'tiktok'`.
   */
  tiktokPostInfo?: TikTokPostInfo | null
}

/**
 * The n8n side of the publish payload. It carries the decrypted platform access
 * token because the vault stores it AES-256-GCM encrypted and n8n cannot decrypt
 * inline — the dashboard (which holds the key) is the only place that can hand
 * n8n a usable token. Null for platforms whose token lives in n8n's own
 * credential vault (e.g. YouTube's OAuth credential).
 */
export type PublishPayload = PublishRequest & { platformToken: string | null }

export interface PipelineTrigger {
  /**
   * Kick off the clip pipeline for a specific YouTube URL. `force` re-cuts a
   * video the pipeline already processed (it otherwise stops at its dedup gate).
   */
  startClipJob(url: string, force?: boolean): Promise<TriggerResult>
  /** Ask the resolver to pick the channel's latest landscape video and process it. */
  processLatest(): Promise<TriggerResult>
  /** Publish an approved clip to the given platform via the unified publish webhook. */
  publishClip(request: PublishRequest): Promise<TriggerResult>
}
