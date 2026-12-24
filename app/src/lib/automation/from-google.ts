import 'server-only';

import { isFailure, readFailed, type Failure } from '@/lib/action-result';
import { hearingHandoff, type HandedFile } from '@/lib/engine-model/pass';
import { findFile, walkExport } from '@/lib/google-way';
import { publishLive } from '@/lib/live/publish';
import type { MessageKey } from '@/lib/messages';
import { exportAddresses, readGrant } from '@/lib/portability';
import { keepRunFor } from '@/lib/runs/keep-run';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { isDoorOpenFor } from '@/lib/templates/content-repost/door-trials';
import { askToStart } from '@/lib/templates/content-repost/engine';
import { checkOwnership, type OwnedSource } from '@/lib/templates/content-repost/ownership';
import { buildRunRequest } from '@/lib/templates/content-repost/request';
import type { AutomationJobRow, ChannelVideoRow, PortabilityExportRow, SourceChannelRow, WorkflowInstallRow } from '@/types/db';

import type { StepKit, StepValues } from './clips-steps';
import { startOf, type JobPlan } from './settings';
import { markWorked } from './sources';

/**
 * ── The start of a video picked from the channel (ADR-215) ───────────────────
 *
 * The person picked it and has nothing left to do; its file is Google's to hand over, in minutes or in days. So its job
 * waits at `start`, a call to Google at a time, and the engine is started once the file can be fetched: a run holds the
 * server's one turn, and an export must not. Before the start, YouTube is asked whose the video is, as before every
 * other start, and the file is found in the archive. The run is handed where it lies sealed in its pass, and the
 * media service asks for the address itself. Whatever cannot be had ends in a sentence that leads to the upload.
 */

/** How long after its start a run is first looked at (`conductor.ts` waits the same between two looks). */
const FIRST_LOOK_MS = 3 * 60_000;
/** A wait's hour that has just come is still a minute away: the next one that hands out jobs. */
const SOONEST_MS = 60_000;

export type PickedJob = {
  readonly job: AutomationJobRow;
  readonly install: Pick<WorkflowInstallRow, 'id' | 'connection_id'>;
  readonly plan: JobPlan | null;
};
type Kit = Pick<StepKit, 'stop' | 'retryOrStop' | 'passes' | 'door'>;

/** The video as the workspace's list keeps it, and the channel and account it is on. */
type Picked = { readonly videoId: string; readonly publicAt: string; readonly channelId: string; readonly accountId: string };

const at = (ms: number): string => new Date(ms).toISOString();

export async function startFromGoogle({ job, install, plan }: PickedJob, kit: Kit, nowMs: number): Promise<StepValues> {
  if (!isDoorOpenFor(job.org_id, 'automatic')) return kit.stop('google.why.closed');
  if (!plan) return kit.stop('auto.why.settings');
  const passing = (key: MessageKey): StepValues => kit.retryOrStop(job, nowMs, key, true);

  const video = await pickedVideo(job.org_id, job.video_row_id);
  if (video === null) return kit.stop('clips.err.notOnChannel');
  if (isFailure(video)) return passing('auto.why.unexpected');
  const grant = await readGrant(job.org_id, video.channelId);
  if (grant === null) return kit.stop('google.why.grant-ended');
  if (isFailure(grant)) return passing('auto.why.unexpected');

  const walked = await walkExport(job.org_id, grant, { videoPublicAt: video.publicAt, nowMs });
  if (isFailure(walked)) return passing('auto.why.unexpected');
  if (walked.kind === 'again') return passing('google.why.no-answer');
  if (walked.kind === 'give-up') return kit.stop(`google.why.${walked.word}`);
  if (walked.kind === 'wait') return { attempts: 0, last_error: null, next_at: at(Math.max(Date.parse(walked.until), nowMs + SOONEST_MS)) };

  const owned = await checkOwnership(job.org_id, video.accountId, video.videoId);
  if (isFailure(owned)) return MAY_PASS.has(owned.key) ? passing('google.why.no-answer') : kit.stop(owned.key);
  if (owned.record.privacyStatus !== 'public') return kit.stop('google.why.not-public');
  const file = await fileOf(walked.record, owned);
  if (typeof file === 'string') return file === 'unreadable' ? passing('google.why.no-answer') : kit.stop(`google.why.${file}`);
  return startRun({ job, install, plan }, { video, owned, file }, kit, nowMs);
}

/** YouTube's refusals of the ownership check that say nothing of the video. */
const MAY_PASS: ReadonlySet<MessageKey> = new Set(['pub.err.unreachable', 'pub.err.limit']);

async function fileOf(record: PortabilityExportRow, { record: owner, title }: OwnedSource): Promise<HandedFile | Exclude<Awaited<ReturnType<typeof findFile>>, { ok: true }>['why']> {
  const found = await findFile(exportAddresses(record), { title, sizeBytes: owner.fileSizeBytes });
  return found.ok ? { export: record.id, ...found.file } : found.why;
}

async function startRun(
  { job, install, plan }: PickedJob & { readonly plan: JobPlan },
  { video, owned, file }: { readonly video: Picked; readonly owned: OwnedSource; readonly file: HandedFile },
  kit: Kit,
  nowMs: number,
): Promise<StepValues> {
  const door = await kit.door();
  if (isFailure(door)) return kit.stop(door.key);
  const model = hearingHandoff(job.org_id, install.connection_id, nowMs, file);
  if (!model) return kit.stop('clips.err.engine');

  const { choices, destinations } = startOf(plan);
  const { record: owner, title, channel } = owned;
  const started = await askToStart(door, video.videoId, choices, { model, owner, fromGoogle: true });
  if (!started.ok) return kit.retryOrStop(job, nowMs, 'auto.why.engine', kit.passes(started.error));
  const request = buildRunRequest({ videoId: video.videoId, facts: { title, channel }, destinations, owner, fromGoogle: true, ...choices });
  const kept = await keepRunFor(job.org_id, install, started.value.runId, request);
  if (isFailure(kept)) return kit.stop('auto.why.keep');
  await markWorked(job.org_id, video.videoId, kept.id, at(nowMs));
  await publishLive(job.org_id, 'runs');
  // it is a run like any other now: its job must not go with the channel's list when the channel is disconnected
  return { step: 'make', run_id: kept.id, video_row_id: null, attempts: 0, next_at: at(nowMs + FIRST_LOOK_MS), last_error: null };
}

/** A listed video of the organization with its channel, or null when the list no longer holds it. */
async function pickedVideo(orgId: string, rowId: string | null): Promise<Picked | null | Failure> {
  if (rowId === null) return null;
  const admin = createSupabaseAdminClient();
  const { data: video, error } = await admin.from('channel_videos').select('video_id, published_at, source_id').eq('org_id', orgId).eq('id', rowId).maybeSingle();
  if (error) return readFailed('the automation', 'channel_videos', error);
  if (!video) return null;
  const { video_id: videoId, published_at: publicAt, source_id: sourceId } = video as Pick<ChannelVideoRow, 'video_id' | 'published_at' | 'source_id'>;
  const { data: source, error: sourceError } = await admin.from('source_channels').select('channel_id, account_id').eq('org_id', orgId).eq('id', sourceId).maybeSingle();
  if (sourceError) return readFailed('the automation', 'source_channels', sourceError);
  if (!source) return null;
  const { channel_id: channelId, account_id: accountId } = source as Pick<SourceChannelRow, 'channel_id' | 'account_id'>;
  return { videoId, publicAt, channelId, accountId };
}
