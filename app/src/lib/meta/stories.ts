import 'server-only';

import { z } from 'zod';

import type { ClipBytes } from '@/lib/publishing/clip-bytes';

import { metaOk, type MetaAuth, type MetaResult } from './graph';
import { startInstagramContainer, throughPageDoor, type InstagramStart } from './reels';

/**
 * ── A clip as a story, on a Facebook Page and on Instagram (StoryX) ──────────
 *
 * As Meta's own pages describe it on 2026-11-27 (the Facebook Stories API guide, the Page Video Stories reference
 * and the IG User Media reference):
 *   · a Page story: `video_stories` with `upload_phase=start`, the bytes to `rupload.facebook.com/video-upload`,
 *     then `video_stories` with `upload_phase=finish` (and `is_ai_generated` when asked); the video's `status` says
 *     when it is up, as a Reel's does (`reels.ts` `pageReelProgress`). No field shares a story as a Reel: that switch
 *     is in Meta's own apps alone, so the window draws it greyed (`not-in-api`).
 *   · an Instagram story: a container with `media_type=STORIES` for a resumable upload, the bytes to
 *     `rupload.facebook.com/ig-api-upload`, then `media_publish` once its `status_code` is `FINISHED`, as a Reel's.
 *     Stickers (a link among them), collaborators and alt text are not taken on a story.
 * The bytes come from the engine as a stream and go on as one; nothing here hands out a URL.
 */

/**
 * A story video's length on both, in seconds: three to sixty (the Stories guide's table says up to 90, and its own
 * limits, beside the IG reference, sixty: the stricter is kept).
 */
export const STORY_VIDEO_SECONDS = { min: 3, max: 60 } as const;

const finishAnswer = z.object({
  success: z.literal(true),
  // the story's post; a finish that said nothing of it still put the story up
  post_id: z
    .union([z.string(), z.number()])
    .transform((id) => String(id))
    .optional(),
});

export type PageStoryInput = {
  readonly pageId: string;
  readonly auth: MetaAuth;
  readonly clip: ClipBytes;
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
  readonly clip: ClipBytes;
  /** the same clip opened again, for a second send when Meta refuses the file (BUG-32) */
  readonly reopen: () => Promise<ClipBytes | null>;
  readonly aiLabel?: boolean;
};

/** A clip into an Instagram story container; publishing it follows once Meta has processed it, as a Reel's. */
export async function startInstagramStory(input: InstagramStoryInput): Promise<MetaResult<InstagramStart>> {
  const params: Record<string, string> = { media_type: 'STORIES', upload_type: 'resumable' };
  if (input.aiLabel) params.is_ai_generated = 'true';
  return startInstagramContainer(input, params);
}
