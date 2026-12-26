import 'server-only';

import { fail, isFailure, readFailed, type Failure } from '@/lib/action-result';
import { listAccounts } from '@/lib/publishing/accounts';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { DURATION_TOLERANCE_MS, fileTitleKeys, matchKind, titleKey } from '@/lib/youtube/match';
import type { OwnerRecord } from '@/lib/youtube/ownership';
import type { ChannelVideoRow } from '@/types/db';

import type { FileFacts } from './find';
import { checkOwnership } from './ownership';

/**
 * ── Whether a file is the video it is said to be ─────────────────────────────
 *
 * One rule, asked in two places: before every start (`startFromVideo`), and when the field holds a file against a video
 * the person chose first (`checkOwnFile`). What a page says of either is a claim: YouTube is asked again each time.
 */

/** A video, the organization's account it is said to be on, and the file said to be it. */
export type NamedVideo = { readonly videoId: string; readonly accountId: string; readonly file: FileFacts };

/** A file that is what it was said to be: the record it is held to, and the names its run is kept under. */
export type ProvenVideo = { readonly record: OwnerRecord; readonly facts: { readonly title: string; readonly channel: string | null } };

/**
 * What YouTube and the workspace say of a brought video, or what stops it: the channel owns it (`checkOwnership`), the
 * file is it, by its very size or as Studio's download of it (`matchKind`; a length alone never is), and for a Studio
 * download no second video of the organization fits it as well. The title and the channel's name are that answer's own,
 * never the account's, which may be 15 days old already: a run keeps both for 29 days, and YouTube's words may be kept
 * for 30 (`lib/automation/kept-facts.ts`).
 */
export async function provenVideo(orgId: string, { videoId, accountId, file }: NamedVideo): Promise<ProvenVideo | Failure> {
  const owned = await checkOwnership(orgId, accountId, videoId);
  if (isFailure(owned)) return owned;
  const { record, title, channel } = owned;

  const kind = matchKind(file, { title, sizeBytes: record.fileSizeBytes, durationMs: record.durationMs });
  if (kind !== 'size' && kind !== 'studio') return fail('clips.err.fileMismatch');

  if (kind === 'studio') {
    const accounts = await listAccounts(orgId);
    if (isFailure(accounts)) return accounts;
    const channels = accounts.filter((account) => account.platform === 'youtube' && account.status === 'connected').map((account) => account.id);
    const twin = await refuseTwin(orgId, channels, videoId, file);
    if (twin) return twin;
  }
  return { record, facts: { title, channel } };
}

/**
 * The whole seconds within the search's tolerance of a file's length, two or three of them. The workspace keeps the
 * seconds YouTube lists and the search reads its milliseconds, so near the tolerance's edge the two may differ by the
 * part of a second that was not kept.
 */
function secondsNear(durationMs: number): number[] {
  const first = Math.ceil((durationMs - DURATION_TOLERANCE_MS) / 1000);
  const last = Math.floor((durationMs + DURATION_TOLERANCE_MS) / 1000);
  return Array.from({ length: last - first + 1 }, (_, i) => first + i);
}

/** Rows asked for in one read; an answer may hold fewer (Supabase's "Max rows"), so only an empty one is the last. */
const TWINS_PER_READ = 1000;

/**
 * A Studio download is told by its title and length alone, so a second video of that title, as long, on any of the
 * organization's connected channels refuses it: nobody can say which of the two it is. Read from the kept lists as they
 * are, page after page in order of id, and YouTube is not asked. A video gone from YouTube is no twin, and that is
 * judged here, never by the query: Postgres would leave a row with no word for it out as well. A list that cannot be
 * read refuses the file, since a twin could be on it. Null when there is no twin.
 */
async function refuseTwin(orgId: string, channels: readonly string[], videoId: string, file: FileFacts): Promise<Failure | null> {
  if (file.durationMs === null) return null;
  const admin = createSupabaseAdminClient();
  const { data: sources, error: sourcesError } = await admin.from('source_channels').select('id').eq('org_id', orgId).in('account_id', [...channels]);
  if (sourcesError) return readFailed('clips file', 'source_channels', sourcesError);
  const lists = (sources ?? []).map((source) => source.id);
  const seconds = secondsNear(file.durationMs);
  const titles = fileTitleKeys(file.name);

  for (let after: string | null = null; ; ) {
    let query = admin.from('channel_videos').select('id, title, eligibility').eq('org_id', orgId).in('source_id', lists).neq('video_id', videoId).in('seconds', seconds);
    if (after !== null) query = query.gt('id', after);
    const { data, error } = await query.order('id').limit(TWINS_PER_READ);
    if (error) return readFailed('clips file', 'channel_videos', error);
    const page = (data ?? []) as Array<Pick<ChannelVideoRow, 'id' | 'title' | 'eligibility'>>;
    if (page.some((other) => other.eligibility !== 'gone' && titles.includes(titleKey(other.title)))) return fail('lts.refuse.many');
    const last = page.at(-1);
    if (!last) return null;
    after = last.id;
  }
}
