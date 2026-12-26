import 'server-only';

import { fail, isFailure, readFailed, type Failure } from '@/lib/action-result';
import { pictureOf } from '@/lib/google-way/listed';
import { listAccounts } from '@/lib/publishing/accounts';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';

import { sourceChoicesOf, type SourceChoice } from './automations';
import { listSource, openSource, type SourceVideo } from './sources';

/**
 * ── A channel's videos, as their tab shows them (the owner's critique of 2026-11-29) ──
 *
 * The YouTube channels an organisation connected, the one shown, a page of its videos newest first, and since when
 * full automation has watched it, so a video published after that is marked new. The list is `listSource`'s: what is
 * kept answers first, and YouTube is asked only for a page never loaded and for the first page at most every six
 * hours. The page never talks to YouTube: a video's picture is read through the control plane by its row
 * (`channelVideoIdOf`), in the organisation that asks. Scoped by the organisation it is handed, after the action's
 * own check.
 */

export type ChannelPage = {
  readonly channels: readonly SourceChoice[];
  /** the channel shown: the one asked for, else the one full automation watches, else the first; null when none */
  readonly accountId: string | null;
  readonly videos: readonly SourceVideo[];
  readonly cursor: string | null;
  readonly more: boolean;
  /** when the earliest automation still on for this channel was turned on; a video published after it is new */
  readonly watchedSince: string | null;
};

/** What a page asks for: a channel (null for the one shown by default), and where its list goes on (null for the top). */
export type ChannelAsk = { readonly accountId: string | null; readonly after: string | null };

export async function readChannelPage(orgId: string, ask: ChannelAsk, nowMs: number): Promise<ChannelPage | Failure> {
  const accounts = await listAccounts(orgId);
  if (isFailure(accounts)) return accounts;
  const channels = sourceChoicesOf(accounts);
  if (ask.accountId !== null && !channels.some((channel) => channel.id === ask.accountId)) return fail('err.notFound');
  if (channels.length === 0) return { channels, accountId: null, videos: [], cursor: null, more: false, watchedSince: null };

  const watched = await watchedChannels(orgId);
  if (isFailure(watched)) return watched;
  const accountId = ask.accountId ?? channels.find((channel) => watched.has(channel.id))?.id ?? channels[0]!.id;

  const source = await openSource(orgId, accountId);
  if (isFailure(source)) return source;
  const page = await listSource(orgId, source.sourceId, ask.after, nowMs);
  if (isFailure(page)) return page;
  return { channels, accountId, ...page, watchedSince: watched.get(accountId) ?? null };
}

/**
 * The channels an automation still on watches, each with when the earliest of them was turned on: the account a
 * source is read through is the channel a page names.
 */
async function watchedChannels(orgId: string): Promise<Map<string, string> | Failure> {
  const admin = createSupabaseAdminClient();
  const { data: automations, error } = await admin.from('automations').select('source_id, enabled_at').eq('org_id', orgId).eq('enabled', true);
  if (error) return readFailed('the channel', 'automations', error);
  const since = new Map<string, string>();
  for (const row of automations ?? []) {
    const sourceId = row.source_id as string | null;
    const enabledAt = row.enabled_at as string | null;
    if (!sourceId || !enabledAt) continue;
    const before = since.get(sourceId);
    if (before === undefined || Date.parse(enabledAt) < Date.parse(before)) since.set(sourceId, enabledAt);
  }
  if (since.size === 0) return new Map();
  const { data: sources, error: sourceError } = await admin.from('source_channels').select('id, account_id').eq('org_id', orgId).in('id', [...since.keys()]);
  if (sourceError) return readFailed('the channel', 'source_channels', sourceError);
  return new Map((sources ?? []).map((row) => [row.account_id as string, since.get(row.id as string) as string]));
}

/** The YouTube id of a listed video, by its row in the organisation that asks; null for a row that is not its own. */
export async function channelVideoIdOf(orgId: string, rowId: string): Promise<string | null | Failure> {
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin.from('channel_videos').select('video_id').eq('org_id', orgId).eq('id', rowId).maybeSingle();
  if (error) return readFailed('a video picture', 'channel_videos', error);
  return (data?.video_id as string | undefined) ?? null;
}

/**
 * A video's title and picture on the lists the organisation keeps, or null when none holds it. They only dress what a
 * caller already knows, so a read that failed costs those two, and the server's log says why.
 */
export async function listedVideo(orgId: string, videoId: string): Promise<{ readonly title: string; readonly picture: string } | null> {
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin.from('channel_videos').select('id, title').eq('org_id', orgId).eq('video_id', videoId).limit(1).maybeSingle();
  if (error) readFailed('a listed video', 'channel_videos', error);
  return data ? { title: data.title as string, picture: pictureOf(data.id as string) } : null;
}
