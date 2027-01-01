import 'server-only';

import { z } from 'zod';

import { metaOk, type MetaAuth, type MetaResult } from './graph';
import { startInstagramContainer, throughPageDoor, type InstagramStart, type PageDoorClip } from './reels';
import type { MetaSource } from './rupload';

/**
 * ── A clip as a story, on a Facebook Page and on Instagram (StoryX) ──────────
 *
 * As Meta's own pages describe it on 2026-11-27 (the Facebook Stories API guide, the Page Video Stories reference
 * and the IG User Media reference):
 *   · a Page story: `video_stories` with `upload_phase=start`, the bytes to `rupload.facebook.com/video-upload`,
 *     then `video_stories` with `upload_phase=finish` (and `is_ai_generated` when asked); the video's `status` says
 *     when it is up, as a Reel's does (`reels.ts` `pageReelProgress`). No field shares a story as a Reel: that switch
 *     is in Meta's own apps alone, so the window draws it greyed (`not-in-api`).
 *   · an Instagram story: a container with `media_type=STORIES`, its clip sent as a Reel's is (`containerForm`: the
 *     bytes to `rupload.facebook.com/ig-api-upload`, or the address in `video_url`), then `media_publish` once its
 *     `status_code` is `FINISHED`.
 *     Stickers (a link among them), collaborators and alt text are not taken on a story.
 * The clip goes as Meta's upload takes it (`rupload.ts`): its bytes from the engine as a stream, or, for one no request
 * may carry, an address Meta fetches it from (ADR-172). How long a story may run is written once, with every
 * platform's limits (`publishing/options/limits.ts` `STORY`).
 */

const finishAnswer = z.object({
  success: z.literal(true),
  // the story's post; a finish that said nothing of it still put the story up
  post_id: z
    .union([z.string(), z.number()])
    .transform((id) => String(id))
    .optional(),
});

export type PageStoryInput = PageDoorClip & {
  /** the story says it was made or edited with AI (`is_ai_generated`) */
  readonly aiLabel?: boolean;
};

/** A clip as a story on a Page: start, upload, finish. Its video's status says when it is up. */
export async function publishPageStory(input: PageStoryInput): Promise<MetaResult<{ videoId: string; postId: string | null }>> {
  const finish = (videoId: string): Record<string, string> => ({
    upload_phase: 'finish',
    video_id: videoId,
    ...(input.aiLabel ? { is_ai_generated: 'true' } : {}),
  });
  const done = await throughPageDoor(input, 'video_stories', finish, finishAnswer);
  return done.ok ? metaOk({ videoId: done.value.videoId, postId: done.value.finished.post_id ?? null }) : done;
}

export type InstagramStoryInput = {
  readonly instagramId: string;
  readonly auth: MetaAuth;
  /** the clip as Meta's upload takes it; sent once more, in a new container, when Meta refuses the file (BUG-32) */
  readonly source: MetaSource;
  readonly aiLabel?: boolean;
};

/** A clip into an Instagram story container; publishing it follows once Meta has processed it, as a Reel's. */
export async function startInstagramStory(input: InstagramStoryInput): Promise<MetaResult<InstagramStart>> {
  const params: Record<string, string> = { media_type: 'STORIES' };
  if (input.aiLabel) params.is_ai_generated = 'true';
  return startInstagramContainer(input, params);
}
