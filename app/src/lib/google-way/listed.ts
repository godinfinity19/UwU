import 'server-only';

import { readFailed, type Failure } from '@/lib/action-result';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import type { FoundVideo } from '@/lib/templates/content-repost/find';

/** A video of a connected channel as the workspace's list keeps it, with what the automatic way needs of it. */
export type ListedVideo = FoundVideo & {
  readonly rowId: string;
  readonly channelId: string;
  /** when it was made public: an export asked for before that does not hold it */
  readonly publicAt: string;
  readonly seconds: number | null;
};

const VIDEO = 'id, video_id, title, published_at, seconds, source_id';

/** A listed video of the organization by its row, or null when its lists hold none. */
export async function readListed(orgId: string, rowId: string): Promise<ListedVideo | null | Failure> {
  const admin = createSupabaseAdminClient();
  const { data: video, error } = await admin.from('channel_videos').select(VIDEO).eq('org_id', orgId).eq('id', rowId).maybeSingle();
  if (error) return readFailed('the automatic way', 'channel_videos', error);
  if (!video) return null;
  const { data: source, error: sourceError } = await admin.from('source_channels').select('channel_id, account_id').eq('org_id', orgId).eq('id', video.source_id).maybeSingle();
  if (sourceError) return readFailed('the automatic way', 'source_channels', sourceError);
  if (!source) return null;
  return {
    rowId,
    videoId: video.video_id,
    accountId: source.account_id,
    channelId: source.channel_id,
    title: video.title,
    picture: pictureOf(rowId),
    publicAt: video.published_at,
    seconds: video.seconds,
  };
}

/** Where a page reads a listed video's picture: on this origin, by its row. */
export const pictureOf = (rowId: string): string => `/api/channel-videos/${encodeURIComponent(rowId)}/picture`;
