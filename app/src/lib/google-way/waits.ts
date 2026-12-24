import 'server-only';

import { isFailure, readFailed, type Failure } from '@/lib/action-result';
import type { MessageKey } from '@/lib/messages';
import { DAY_MS, iso, JOB_LASTS_MS } from '@/lib/portability/limits';
import { grantHolds, readExportFor, readGrants, serves } from '@/lib/portability';
import { listAccounts } from '@/lib/publishing/accounts';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import type { AutomationJobRow, ChannelVideoRow, PortabilityExportRow, PortabilityGrantRow, SourceChannelRow } from '@/types/db';

import { pictureOf } from './listed';
import type { GoogleView, GoogleWait, WaitKind } from './view';

/**
 * ── What the page says of the videos that wait for Google ────────────────────
 *
 * Read from what is kept: nothing here asks Google or moves anything. One line a video, its newest job's, and one that
 * will not come stays for three days, so whoever closed the page still learns why. One whose run has started is no
 * longer here: it is a run like any other.
 */

const OF = 'the automatic way';
const SHOWN = 10;
/** The newest jobs read to find the ones shown: a video may have been picked more than once. */
const JOBS_READ = 40;
const STOPPED_STAYS_MS = 3 * DAY_MS;

type Job = Pick<AutomationJobRow, 'id' | 'step' | 'last_error' | 'updated_at'> & { readonly video_row_id: string };
type Video = Pick<ChannelVideoRow, 'id' | 'title' | 'published_at' | 'source_id' | 'run_id'>;
type Source = Pick<SourceChannelRow, 'id' | 'channel_id' | 'account_id'>;

export async function readGoogleView(orgId: string, nowMs: number): Promise<GoogleView | Failure> {
  const [grants, accounts, sources, jobs] = await Promise.all([readGrants(orgId), listAccounts(orgId), channelsOf(orgId), pickedJobs(orgId, nowMs)]);
  if (isFailure(grants)) return grants;
  if (isFailure(accounts)) return accounts;
  if (isFailure(sources)) return sources;
  if (isFailure(jobs)) return jobs;
  const held = grants.filter((grant) => grantHolds(grant, nowMs));
  const waits = await waitsOf(orgId, { grants: held, sources, jobs }, nowMs);
  if (isFailure(waits)) return waits;
  const nameOf = (channelId: string): string => {
    const accountId = sources.find((source) => source.channel_id === channelId)?.account_id;
    return accounts.find((account) => account.id === accountId)?.name ?? 'YouTube';
  };
  return { grants: held.map((grant) => ({ channelId: grant.channel_id, channel: nameOf(grant.channel_id), until: grant.grant_ends_at })), waits };
}

async function channelsOf(orgId: string): Promise<readonly Source[] | Failure> {
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin.from('source_channels').select('id, channel_id, account_id').eq('org_id', orgId);
  return error ? readFailed(OF, 'source_channels', error) : ((data ?? []) as Source[]);
}

/** The newest job of each picked video that waits, or stopped lately. */
async function pickedJobs(orgId: string, nowMs: number): Promise<readonly Job[] | Failure> {
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin
    .from('automation_jobs')
    .select('id, step, video_row_id, last_error, updated_at')
    .eq('org_id', orgId)
    .eq('trigger', 'manual')
    .in('step', ['start', 'failed'])
    .not('video_row_id', 'is', null)
    .order('created_at', { ascending: false })
    .limit(JOBS_READ);
  if (error) return readFailed(OF, 'automation_jobs', error);
  const newest = new Map<string, Job>();
  for (const job of (data ?? []) as Job[]) if (!newest.has(job.video_row_id)) newest.set(job.video_row_id, job);
  return [...newest.values()].filter((job) => job.step === 'start' || Date.parse(job.updated_at) > nowMs - STOPPED_STAYS_MS).slice(0, SHOWN);
}

type Kept = { readonly grants: readonly PortabilityGrantRow[]; readonly sources: readonly Source[]; readonly jobs: readonly Job[] };

async function waitsOf(orgId: string, { grants, sources, jobs }: Kept, nowMs: number): Promise<readonly GoogleWait[] | Failure> {
  if (jobs.length === 0) return [];
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin.from('channel_videos').select('id, title, published_at, source_id, run_id').eq('org_id', orgId).in('id', jobs.map((job) => job.video_row_id));
  if (error) return readFailed(OF, 'channel_videos', error);
  const videos = new Map(((data ?? []) as Video[]).map((video) => [video.id, video]));

  const waits: GoogleWait[] = [];
  for (const job of jobs) {
    const video = videos.get(job.video_row_id);
    // a video that was made since, from a file the person added, needs no word about Google any more
    if (!video || (job.step === 'failed' && video.run_id !== null)) continue;
    const shown = { jobId: job.id, title: video.title, picture: pictureOf(video.id) };
    if (job.step === 'failed') {
      waits.push({ ...shown, standing: { kind: 'stopped', why: (job.last_error ?? 'google.why.no-answer') as MessageKey } });
      continue;
    }
    const channelId = sources.find((source) => source.id === video.source_id)?.channel_id;
    const grant = grants.find((held) => held.channel_id === channelId);
    const record = grant ? await readExportFor(orgId, grant.id, { videoPublicAt: video.published_at, nowMs }) : null;
    if (record !== null && isFailure(record)) return record;
    waits.push({ ...shown, standing: standingOf(record, video.published_at, nowMs) });
  }
  return waits;
}

/** What a video waits for, from its export's record and the hour. */
function standingOf(record: PortabilityExportRow | null, videoPublicAt: string, nowMs: number): { readonly kind: WaitKind; readonly until: string | null } {
  if (record === null) return { kind: 'soon', until: null };
  if (record.state === 'in-progress') return { kind: 'preparing', until: iso(Date.parse(record.job_at ?? record.asked_at) + JOB_LASTS_MS) };
  if (serves(record, videoPublicAt, nowMs)) return { kind: 'ready', until: null };
  // a failed one is tried again within minutes, whatever day the next copy is for
  const isLater = record.state !== 'failed' && Date.parse(record.next_start_at) > nowMs;
  return isLater ? { kind: 'next-day', until: record.next_start_at } : { kind: 'soon', until: null };
}
