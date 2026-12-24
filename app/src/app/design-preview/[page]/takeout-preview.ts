import type { TakeoutSource } from '@/app/(dashboard)/workflows/clips-source';
import { fail, ok } from '@/lib/action-result';
import type { ChannelVideo } from '@/lib/templates/content-repost/find';
import { FIXTURE_YOUTUBE_ACCOUNT } from '@/lib/workspace/fixtures';

import { TAKEOUT_FILES as FILES } from './takeout-files';

/**
 * ── The Google Takeout way, answered by the preview ──────────────────────────
 *
 * The window reads a real archive in the browser; only the server is played. The channel holds videos of the very
 * sizes `takeout-files.ts` names, which the UI gate packs into the archive it chooses (`scripts/ui-check.mjs`).
 * How the pull goes follows `?field=`: on its way (the preview never sends a byte), paused, or over.
 */

export type PreviewPull = 'sending' | 'paused' | 'over';

const video = (videoId: string, file: { size: number; title: string }, picture: string, runId: string | null): ChannelVideo => ({
  videoId,
  accountId: FIXTURE_YOUTUBE_ACCOUNT,
  title: file.title,
  picture,
  sizeBytes: file.size,
  durationMs: 60_000,
  runId,
});

export function previewTakeout(picture: string, pull: PreviewPull = 'sending'): TakeoutSource {
  const videos = [
    video('previewTk01', FILES.ready, picture, null),
    video('previewTk02', FILES.readyArabic, picture, null),
    // a run that still waits for its file, except once the pull is over
    video('previewTk03', FILES.waiting, picture, 'preview-takeout-waiting'),
    video('previewTk04', FILES.started, picture, 'preview-takeout-started'),
  ];
  let runs = 0;
  return {
    walk: async () => ok({ videos, cursor: null }),
    needs: async (runId) => (runId === 'preview-takeout-waiting' && pull !== 'over' ? 'yes' : 'no'),
    start: async () => {
      if (pull === 'paused') return fail('clips.err.engine');
      if (pull === 'over') return fail('takeout.err.already');
      runs += 1;
      return ok({ runId: `preview-takeout-${runs}` });
    },
  };
}
