/** Port: how the application triggers pipeline runs, independent of n8n. */
export type TriggerResult = { ok: boolean; message: string }

export interface PipelineTrigger {
  /** Kick off the clip pipeline for a specific YouTube URL. */
  startClipJob(url: string): Promise<TriggerResult>
  /** Ask the resolver to pick the channel's latest landscape video and process it. */
  processLatest(): Promise<TriggerResult>
  /** Publish an approved clip to the connected platform (YouTube). */
  publishClip(clipId: string): Promise<TriggerResult>
}
