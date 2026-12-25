'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';

import { fail, isFailure, ok, readFailed, saveFailed, type ActionResult, type Failure } from '@/lib/action-result';
import { isPickedWaiting, planForLink, queueManualJob, queuePickedVideo } from '@/lib/automation/jobs';
import { markWorked } from '@/lib/automation/sources';
import { editorReady } from '@/lib/editor/router';
import { hearingHandoff } from '@/lib/engine-model/pass';
import { tookNothing, type EngineError } from '@/lib/engines/port';
import { readListed } from '@/lib/google-way';
import { publishLive } from '@/lib/live/publish';
import { readLocale } from '@/lib/locale-server';
import { reportServerTrouble } from '@/lib/observability/server';
import { grantHolds, readGrant } from '@/lib/portability';
import { keepProgress, progressViewOf, type RunProgress } from '@/lib/progress/model';
import { readRunProgress } from '@/lib/progress/schema';
import { startFenced } from '@/lib/ops/start-fence';
import { listAccounts } from '@/lib/publishing/accounts';
import { tellRunFailed } from '@/lib/runs/run-failed';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { TEMPLATE_REGISTRY } from '@/lib/templates/catalog';
import { isDoorOpenFor } from '@/lib/templates/content-repost/door-trials';
import {
  askAboutRun,
  askToStart,
  CLIPS_STATUSES,
  hasRunWorkflow,
  RUN_WORKFLOW_ID,
  setRunKey,
  type ClipsStatus,
  type Door,
  type RunView,
  type StartChoices as EngineStartChoices,
} from '@/lib/templates/content-repost/engine';
import type { FileFacts, StartVideo, VideoChoices } from '@/lib/templates/content-repost/find';
import { DEFAULT_CLIPS_COUNT, isClipsCount, isClipsSeconds, secondsToAsk } from '@/lib/templates/content-repost/options';
import { DEFAULT_CLIPS_QUALITY, isClipsQuality, type ClipsQuality } from '@/lib/templates/content-repost/quality';
import { DEFAULT_STORY_COUNT, DEFAULT_STORY_STYLE, isStoryCount, isStoryStyle, type RunFormat } from '@/lib/templates/content-repost/stories';
import { buildRunRequest, formatOf, MAX_REQUEST_DESTINATIONS, readRunRequest } from '@/lib/templates/content-repost/request';
import { checkOwnership } from '@/lib/templates/content-repost/ownership';
import { sampleOf } from '@/lib/templates/content-repost/sample';
import { isClipsProgress } from '@/lib/templates/content-repost/stages';
import { startKey } from '@/lib/templates/content-repost/start-key';
import { oneLine } from '@/lib/text';
import { VIDEO_ID } from '@/lib/youtube/ids';
import { DURATION_TOLERANCE_MS, fileTitleKeys, matchKind, titleKey } from '@/lib/youtube/match';
import type { OwnerRecord } from '@/lib/youtube/ownership';
import type { ChannelVideoRow, WorkflowInstallRow, WorkflowRunRow } from '@/types/db';

import { engineFailure, reachConnection, session, type Session } from '../engines/access';

import { CLIPS_TEMPLATE, doorFailure, findBurns, findClipsRun, findVideoRuns, openDoor, readerSession, requireRunWorkflow, type Reader, type VideoRun } from './clips-access';
import { keepRun, type InstallRef } from './keep-run';

/**
 * ── Clips by hand: the content-repost template tried from the dashboard ────
 *
 * Ask whether an n8n connection can make clips, set the template up on it,
 * start a run of one YouTube video, and read where the run is and what it
 * made. The engine and the media service beside it do the work
 * (`lib/templates/content-repost/`); these actions ask, keep the install and
 * the run in the workspace, and answer with what the engine said. Every query
 * carries `org_id`; reads go through the person's own client, writes through
 * the service role created in the function that writes (`ME-20`), and every
 * write that changes what a page shows is told to the organization's open
 * pages (`publishLive`).
 */

const CLIPS_VERSION = TEMPLATE_REGISTRY[CLIPS_TEMPLATE].version;

/** The stored report's number, as a PostgREST filter reads it (`run-ingest.ts`). */
const STORED_SEQ = 'progress->seq';

/** The statuses of a run that still holds the media service's queue: waiting for its turn, or being worked on. */
const IN_QUEUE = ['queued', 'running'] as const;

/** Whether a status, kept or told by the engine, is one of a run still in the queue. */
function isInQueue(status: string): boolean {
  return (IN_QUEUE as readonly string[]).includes(status);
}

/** Where a run is and what it made, as the page draws it. */
export type ClipsRunView = {
  status: ClipsStatus;
  /** the run's kept progress (`RunProgress`) while it waits, runs, or where it stopped; null once it succeeded */
  progress: unknown | null;
  error: string | null;
  /**
   * `preview`: the run kept a small copy of the clip, the one the page plays; `hooked`: its render drew the hook
   * line its workflow wrote (ADR-166), so no second line is burned over it
   */
  clips: { n: number; seconds: number | null; bytes: number; checks: string[]; preview: boolean; hooked?: true }[];
  dropped: { n: number; stage: string | null; why: string | null }[];
  /** what the run was asked to make (StoryX): its clips are published as Reels and posts, or as stories alone */
  format: RunFormat;
  /** false only for a stories run whose server, older than stories, made clips: those are not published as stories */
  madeAsAsked: boolean;
  /** the run's newest burn of its hook lines (ADR-141 #3, ADR-152); null for a run never burned */
  hooks: HooksView | null;
};

/** Where a run's newest burn of its hook lines is, as the gallery draws it. */
export type HooksView = {
  status: ClipsStatus;
  /** the burn's kept progress while it waits or runs; null once it ended */
  progress: unknown | null;
  error: string | null;
  /** the burn whose clips are shown and published, by its row: the page adds it to a clip's address, so a browser never plays the one it kept before */
  shown: string | null;
};

/**
 * Whether clips can be made on one connection: an n8n engine that holds the run workflow the media add-on
 * installs with its service (ADR-058: the template is `soon`, and the card is offered only where it works).
 * Asked of the engine each time the page asks, and never kept: it decides only what the card shows, and
 * setting up and starting ask again for themselves. Any member: the card is for everyone in the organization. The page
 * asks through its route: an engine that does not answer takes its whole time limit, and held every action (ADR-169).
 */
export async function checkClipsReady(connectionId: string): Promise<ActionResult<{ ready: boolean }>> {
  const s = await session();
  if (isFailure(s)) return s;

  const reached = await reachConnection(s, connectionId);
  if (isFailure(reached)) return reached;
  if (reached.row.engine !== 'n8n') return fail('clips.err.notN8n');

  const held = await hasRunWorkflow(reached.creds);
  return held.ok ? ok({ ready: held.value }) : engineFailure(held.error);
}

/**
 * Set the clips template up on one n8n connection: the run key, derived from the connection's webhook secret,
 * written into the engine's credential, then one install of the template kept for the connection. Doing it
 * again writes the key again and keeps the same install. Nothing is written to an engine without the run
 * workflow. `engines.manage`: it changes a credential on the engine.
 */
export async function setUpClips(connectionId: string): Promise<ActionResult<{ installId: string }>> {
  const s = await session('engines.manage');
  if (isFailure(s)) return s;

  const opened = await openDoor(s, connectionId);
  if (isFailure(opened)) return opened;

  const missing = await requireRunWorkflow(opened.reached);
  if (missing) return missing;

  const refused = await startFenced({ orgId: s.orgId, connectionId: opened.reached.row.id, kind: 'change' }, async () => {
    const written = await setRunKey(opened.reached.creds, opened.door.runKey);
    return written.ok ? { answer: null, known: true } : { answer: engineFailure(written.error), known: tookNothing(written.error) };
  });
  if (refused) return refused;

  const kept = await keepInstall(s, opened.reached.row.id);
  if (isFailure(kept)) return kept;
  await publishLive(s.orgId, 'installs');

  revalidatePath('/workflows');
  revalidatePath('/overview');
  return ok({ installId: kept.id });
}

/** The connection's one install of the template, made or brought back to active. */
async function keepInstall(s: Session, connectionId: string): Promise<Pick<WorkflowInstallRow, 'id'> | Failure> {
  const { data: kept, error: keptError } = await s.supabase
    .from('workflow_installs')
    .select('id')
    .eq('org_id', s.orgId)
    .eq('connection_id', connectionId)
    .eq('template_id', CLIPS_TEMPLATE)
    .order('installed_at', { ascending: true })
    .limit(1)
    .maybeSingle();
  // without it, a second install would be made beside the one kept
  if (keptError) return readFailed('clips set-up', 'workflow_installs', keptError);

  const values = { template_version: CLIPS_VERSION, engine_workflow_id: RUN_WORKFLOW_ID, status: 'active', last_error: null } as const;
  const db = createSupabaseAdminClient();
  if (kept) {
    const { error } = await db.from('workflow_installs').update(values).eq('org_id', s.orgId).eq('id', kept.id);
    return error ? saveFailed(error) : kept;
  }
  const id = crypto.randomUUID();
  const { error } = await db
    .from('workflow_installs')
    .insert({ id, org_id: s.orgId, connection_id: connectionId, template_id: CLIPS_TEMPLATE, installed_by: s.userId, ...values });
  return error ? saveFailed(error) : { id };
}

/** The choices a start takes beside its video, as a page sends them: each one is read again here. */
type StartChoices = {
  /** which picture the run fetches (`quality.ts`): anything but one of its words is the sharpest */
  readonly quality?: unknown;
  /** how many clips the run makes (`options.ts`): anything but a count it takes is three; for stories, eight */
  readonly count?: unknown;
  /** how long a clips run's clips last at least (`options.ts`): anything but a length it makes is the service's own */
  readonly seconds?: unknown;
  /** what the run makes (`stories.ts`): `stories`, or clips for anything else */
  readonly format?: unknown;
  /** how a stories run chooses its stories: anything but a style it takes is highlights */
  readonly style?: unknown;
  /** the publishing accounts the clips are meant for, by id */
  readonly destinations?: unknown;
  /** the person's word that a run of the video already there does not stop this one: only the boolean `true` is it */
  readonly evenIfRunning?: unknown;
};

/** The longest name of a brought file that is read; the run keeps its first 200 characters (`request.ts`). */
const FILE_NAME_MAX = 1024;

/** A start's video as a page sends it: anything of another shape names none, and what else is sent with it is dropped. */
const startVideoSchema = z.discriminatedUnion('from', [
  z.object({
    from: z.literal('file'),
    videoId: z.string().regex(VIDEO_ID),
    accountId: z.guid(),
    file: z.object({
      name: z.string().min(1).max(FILE_NAME_MAX),
      sizeBytes: z.number().int().positive(),
      // a browser reads a length with a fraction
      durationMs: z.number().positive().nullable(),
    }),
  }),
  z.object({ from: z.literal('sample') }),
]) satisfies z.ZodType<StartVideo>;

/** What a start is made on: a video, the account and the file it is said to be, and whether the server holds that file. */
type Brought = { readonly videoId: string; readonly accountId: string; readonly file: FileFacts; readonly ready: boolean };

/** A brought video that is what it was said to be: the record its file is held to, and the names its run is kept under. */
type Proven = { readonly record: OwnerRecord; readonly facts: { readonly title: string; readonly channel: string | null } };

/** What the media service answers a start on a sample it no longer keeps (`api.py`, `no-sample`). */
const SAMPLE_GONE = 410;

/**
 * Start a clips or stories run on the file a person brought, found to be a video of theirs, or on the workspace's
 * sample, through an install of this organization. The search's answer is a claim that passed through the browser, so
 * it is decided again here from YouTube's own answer (ADR-173): the channel owns the video, and the file is that video
 * (`provenVideo`). What YouTube said is kept with the run (`owner`) for its file to be checked against. YouTube is
 * asked once, and the run is named by the title in that answer. Of a sample the browser says only the word: its video,
 * its account and its file are read from the install, and pass the same checks. Nothing is sent to an engine that no
 * longer holds the run workflow. The run is kept in the workspace under the engine's id for it, so its reports and a
 * sync land on the same row, with what it was asked to do (`request.ts`).
 * `workflows.manage`: a member may, a viewer may not.
 */
export async function startFromVideo(installId: string, video: unknown, choices: VideoChoices): Promise<ActionResult<{ runId: string }>> {
  const s = await session('workflows.manage');
  if (isFailure(s)) return s;

  const named = startVideoSchema.safeParse(video);
  if (!named.success) return fail('err.invalid');
  // a server action can be called with anything: what is not a set of choices is none
  const asked: StartChoices = typeof choices === 'object' && choices !== null ? choices : {};

  const install = await findInstall(s, installId);
  if (isFailure(install)) return install;
  const brought = broughtVideo(named.data, install.config);
  if (!brought) return fail('lts.sample.gone');

  const opened = await openDoor(s, install.connection_id);
  if (isFailure(opened)) return opened;

  const missing = await requireRunWorkflow(opened.reached);
  if (missing) return missing;

  const runs = await findVideoRuns(s, install.connection_id, brought.videoId);
  if (isFailure(runs)) return runs;
  if (asked.evenIfRunning !== true) {
    const queued = (await videoInQueue(opened.door, runs)) ?? (await videoWaiting(s.orgId, brought.videoId));
    if (queued) return queued;
  }

  const destinations = await meantAccounts(s.orgId, asked.destinations);
  if (isFailure(destinations)) return destinations;

  const proven = await provenVideo(s.orgId, brought);
  if (isFailure(proven)) return proven;

  // the run hears its file through the gateway: where no engine can be given an address for it, nothing is asked for
  const model = hearingHandoff(s.orgId, install.connection_id);
  if (!model) return fail('clips.err.engine');

  const { videoId, file, ready } = brought;
  const { record: owner, facts } = proven;
  const told = chosen(asked, isClipsQuality(asked.quality) ? asked.quality : DEFAULT_CLIPS_QUALITY);
  const request = buildRunRequest({ videoId, facts, destinations, owner, file: { name: file.name, sizeBytes: file.sizeBytes }, ready, ...told });
  // the start after the last run known of this video, so a press whose answer was lost is the same start when it is
  // pressed again, and one after its run is known is another (ADR-202)
  const key = startKey('page', s.orgId, install.connection_id, 'run', videoId, told, runs[0]?.id ?? null);
  const kept = await startFenced({ orgId: s.orgId, connectionId: install.connection_id, kind: 'run' }, async () => {
    const started = await askToStart(opened.door, key, videoId, told, { model, owner, ...(ready ? { ready: videoId } : {}) });
    if (!started.ok) return { answer: startFailure(started.error, ready), known: tookNothing(started.error) };
    const row = await keepRun(s, install, started.value.runId, request);
    return { answer: row, known: !isFailure(row) };
  });
  if (isFailure(kept)) return kept;
  return followStarted(s, install, kept.id, videoId, planForLink(told, destinations, await readLocale(), editorReady()));
}

/** Why a start was refused: only one on the sample is answered so by the media service, and a brought file is never called the sample. */
function startFailure(error: EngineError, ready: boolean): Failure {
  if (ready && error.kind === 'rejected' && error.status === SAMPLE_GONE) return fail('lts.sample.gone');
  return doorFailure(error, 'start');
}

/**
 * Wait for Google to hand over a video picked from the channel, and start its run then (ADR-215): the same questions
 * before it as before every start, asked now so a start that cannot be is refused while the person is here, and the
 * ones that may change meanwhile asked again before the run (`lib/automation/from-google.ts`). Only a video that is
 * public is taken, since Google hands over no other. Without a grant that still holds, the page asks for the consent.
 */
export async function startFromChannel(installId: string, videoRowId: string, choices: VideoChoices): Promise<ActionResult<{ jobId: string }>> {
  const s = await session('workflows.manage');
  if (isFailure(s)) return s;
  if (!isDoorOpenFor(s.orgId, 'automatic')) return fail('google.why.closed');

  const row = z.guid().safeParse(videoRowId);
  if (!row.success) return fail('err.invalid');
  const asked: StartChoices = typeof choices === 'object' && choices !== null ? choices : {};
  const evenIfRunning = asked.evenIfRunning === true;

  const install = await findInstall(s, installId);
  if (isFailure(install)) return install;
  const video = await readListed(s.orgId, row.data);
  if (video === null) return fail('clips.err.notOnChannel');
  if (isFailure(video)) return video;
  const opened = await openDoor(s, install.connection_id);
  if (isFailure(opened)) return opened;
  const missing = await requireRunWorkflow(opened.reached);
  if (missing) return missing;

  if (!evenIfRunning) {
    const runs = await findVideoRuns(s, install.connection_id, video.videoId);
    if (isFailure(runs)) return runs;
    const queued = (await videoInQueue(opened.door, runs)) ?? (await videoWaiting(s.orgId, video.videoId));
    if (queued) return queued;
  }
  const destinations = await meantAccounts(s.orgId, asked.destinations);
  if (isFailure(destinations)) return destinations;

  const grant = await readGrant(s.orgId, video.channelId);
  if (grant !== null && isFailure(grant)) return grant;
  if (grant === null || !grantHolds(grant, Date.now())) return fail('google.why.grant-ended');
  const owned = await checkOwnership(s.orgId, video.accountId, video.videoId);
  if (isFailure(owned)) return owned;
  if (owned.record.privacyStatus !== 'public') return fail('google.why.not-public');

  const told = chosen(asked, isClipsQuality(asked.quality) ? asked.quality : DEFAULT_CLIPS_QUALITY);
  const plan = planForLink(told, destinations, await readLocale(), editorReady());
  const queued = await queuePickedVideo(s.orgId, { installId: install.id, videoRowId: row.data, plan, evenIfRunning }, Date.now());
  return isFailure(queued) ? queued : ok(queued);
}

/** The refusal of a video that already waits for Google: the same question as for one whose run waits. */
async function videoWaiting(orgId: string, videoId: string): Promise<Failure | null> {
  const waits = await isPickedWaiting(orgId, videoId);
  if (waits !== true) return waits === false ? null : waits;
  return fail('clips.err.alreadyRunning');
}

/** The video a start is made on: the one the browser named, or the install's sample; null when it keeps none. */
function broughtVideo(video: StartVideo, config: unknown): Brought | null {
  if (video.from === 'file') return { videoId: video.videoId, accountId: video.accountId, file: video.file, ready: false };
  const sample = sampleOf(config);
  if (!sample) return null;
  const { videoId, accountId, fileName, fileSizeBytes, durationMs } = sample;
  return { videoId, accountId, file: { name: fileName, sizeBytes: fileSizeBytes, durationMs }, ready: true };
}

/**
 * What YouTube and the workspace say of a brought video, or what stops it: the channel owns it (`checkOwnership`), the
 * file is it, by its very size or as Studio's download of it (`matchKind`; a length alone never is), and for a Studio
 * download no second video of the organization fits it as well. The title and the channel's name are that answer's own,
 * never the account's, which may be 15 days old already: a run keeps both for 29 days, and YouTube's words may be kept
 * for 30 (`lib/automation/kept-facts.ts`).
 */
async function provenVideo(orgId: string, { videoId, accountId, file }: Brought): Promise<Proven | Failure> {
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
 * read refuses the start, since a twin could be on it. Null when there is no twin.
 */
async function refuseTwin(orgId: string, channels: readonly string[], videoId: string, file: FileFacts): Promise<Failure | null> {
  if (file.durationMs === null) return null;
  const admin = createSupabaseAdminClient();
  const { data: sources, error: sourcesError } = await admin.from('source_channels').select('id').eq('org_id', orgId).in('account_id', [...channels]);
  if (sourcesError) return readFailed('clips start', 'source_channels', sourcesError);
  const lists = (sources ?? []).map((source) => source.id);
  const seconds = secondsNear(file.durationMs);
  const titles = fileTitleKeys(file.name);

  for (let after: string | null = null; ; ) {
    let query = admin.from('channel_videos').select('id, title, eligibility').eq('org_id', orgId).in('source_id', lists).neq('video_id', videoId).in('seconds', seconds);
    if (after !== null) query = query.gt('id', after);
    const { data, error } = await query.order('id').limit(TWINS_PER_READ);
    if (error) return readFailed('clips start', 'channel_videos', error);
    const page = (data ?? []) as Array<Pick<ChannelVideoRow, 'id' | 'title' | 'eligibility'>>;
    if (page.some((other) => other.eligibility !== 'gone' && titles.includes(titleKey(other.title)))) return fail('lts.refuse.many');
    const last = page.at(-1);
    if (!last) return null;
    after = last.id;
  }
}

/**
 * What follows a run started and kept: its video marked worked on, so the source list and the automation read that from
 * one table (ADR-139 amendment #3), its job queued (ADR-143: it writes the words and keeps the drafts) and the open
 * pages told. A job that could not be queued costs the run nothing, and is told.
 */
async function followStarted(s: Session, install: InstallRef, runId: string, videoId: string, plan: ReturnType<typeof planForLink>): Promise<ActionResult<{ runId: string }>> {
  await markWorked(s.orgId, videoId, runId, new Date().toISOString());
  const queuedJob = await queueManualJob(s.orgId, install.id, runId, plan, Date.now());
  if (queuedJob !== true) {
    reportServerTrouble('automation.job', `[clips] the pipeline's job for run ${runId} could not be queued: ${queuedJob.key}`, 'error', { step: 'queue', why: queuedJob.key });
  }
  await publishLive(s.orgId, 'runs');

  revalidatePath('/runs');
  revalidatePath('/overview');
  revalidatePath('/workflows');
  return ok({ runId });
}

/** An active install of this template in the caller's organization, with the config its sample is kept in. */
async function findInstall(s: Session, installId: unknown): Promise<(InstallRef & Pick<WorkflowInstallRow, 'config'>) | Failure> {
  const id = z.guid().safeParse(installId);
  if (!id.success) return fail('clips.err.notSetUp');
  const { data, error } = await s.supabase
    .from('workflow_installs')
    .select('id, connection_id, config')
    .eq('org_id', s.orgId)
    .eq('id', id.data)
    .eq('template_id', CLIPS_TEMPLATE)
    .eq('status', 'active')
    .maybeSingle();
  if (error) return readFailed('clips start', 'workflow_installs', error);
  return data ?? fail('clips.err.notSetUp');
}

/**
 * A second start of a video whose run still waits or works on this engine is refused until the person says to start it
 * anyway (`evenIfRunning`, the owner's order, 2026-12-24): it takes the server's hours a second time, so it is never
 * started by surprise. Said, nothing is asked here and the media service works the two in turn. A kept row
 * is a claim and the engine is the truth: it is asked about each run of the video kept as waiting or working, and
 * a run it says ended, or no longer knows, refuses nothing. One it cannot be asked about refuses the start with
 * what it said, since a second run could otherwise start beside the first. Null when the video is in no queue.
 */
async function videoInQueue(door: Door, runs: readonly VideoRun[]): Promise<Failure | null> {
  for (const row of runs) {
    if (!isInQueue(row.status) || !readRunRequest(row.request)) continue;
    const asked = await askAboutRun(door, row.engine_run_id);
    if (!asked.ok) {
      const failure = doorFailure(asked.error, 'view');
      // the engine does not know the run: its queue went with a server set up again, and nothing of it waits
      if (failure.key === 'clips.err.notFound') continue;
      return failure;
    }
    if (isInQueue(asked.value.status)) return fail('clips.err.alreadyRunning');
  }
  return null;
}

/**
 * A start's choices read again: a stories run (StoryX) takes its own count and style, each falling back to its
 * default; anything but `stories` is a clips run, told exactly what a run was told before stories existed.
 */
function chosen(asked: StartChoices, quality: ClipsQuality): EngineStartChoices {
  if (asked.format !== 'stories') {
    const seconds = isClipsSeconds(asked.seconds) ? secondsToAsk(asked.seconds) : undefined;
    return { quality, count: isClipsCount(asked.count) ? asked.count : DEFAULT_CLIPS_COUNT, ...(seconds !== undefined ? { seconds } : {}) };
  }
  return {
    format: 'stories',
    style: isStoryStyle(asked.style) ? asked.style : DEFAULT_STORY_STYLE,
    quality,
    count: isStoryCount(asked.count) ? asked.count : DEFAULT_STORY_COUNT,
  };
}

/**
 * The accounts of this organization among the ones a start names, in the order they were named, each once.
 * An id that is not one of them is dropped, never refused: an account can be removed between the choice and
 * the start, and a run that makes clips for nobody is still a run. Nothing is read when none is named.
 */
async function meantAccounts(orgId: string, named: unknown): Promise<string[] | Failure> {
  if (!Array.isArray(named) || named.length === 0) return [];
  const accounts = await listAccounts(orgId);
  if (isFailure(accounts)) return accounts;
  const own = new Set(accounts.map((account) => account.id));
  const meant: string[] = [];
  for (const id of named) {
    if (meant.length === MAX_REQUEST_DESTINATIONS) break;
    if (typeof id === 'string' && own.has(id) && !meant.includes(id)) meant.push(id);
  }
  return meant;
}

/**
 * Where a run of this template is now, and once it has ended, its clips: asked of the engine, and kept on the
 * run when its status, error or end changed. Any member may look; only a role that may sync runs keeps what
 * the engine said (`runs.sync`, as a sync asks), and a viewer reads it without a write. A page reads it through
 * the run's route (`app/api/clips/[run]/route.ts`), never as a server action (ADR-169).
 */
export async function readClips(runId: string): Promise<ActionResult<ClipsRunView>> {
  const s = await readerSession();
  if (isFailure(s)) return s;

  const run = await findClipsRun(s, runId);
  if (isFailure(run)) return run;

  const opened = await openDoor(s, run.connection_id);
  if (isFailure(opened)) return opened;

  const view = await askAboutRun(opened.door, run.engine_run_id);
  if (!view.ok) return doorFailure(view.error, 'view');
  // a server check whose first report was not kept yet: the engine's own word says what it is
  if (!isClipsProgress(view.value.progress)) return fail('clips.err.notFound');

  // a viewer gets the same answer, kept nowhere
  const progress = s.mayKeep
    ? await keepRunView(s.orgId, run, view.value)
    : foldedProgress(run, view.value, new Date().toISOString()).progress;
  const asked = readRunRequest(run.request);
  const format = asked ? formatOf(asked) : 'clips';
  return ok({
    status: view.value.status,
    progress: progressViewOf(view.value.status) ? progress : null,
    error: view.value.error === null ? null : oneLine(view.value.error),
    clips: view.value.clips.map(({ n, seconds, bytes, checks, preview, hooked }) => ({
      n,
      seconds,
      bytes,
      checks: [...checks],
      preview: preview === true,
      ...(hooked === true ? { hooked: true as const } : {}),
    })),
    dropped: view.value.dropped.map(({ n, stage, why }) => ({ n, stage, why })),
    format,
    // a server older than stories says nothing of what it made, and makes clips
    madeAsAsked: (view.value.format ?? 'clips') === format,
    // a clips run's clips take hook lines as a stories run's stories do (ADR-152)
    hooks: await hooksView(s, run, opened.door),
  });
}

/** A status a burn's row keeps, as the page reads a run's: one it has no word for ended. */
function burnStatus(status: string): ClipsStatus {
  return (CLIPS_STATUSES as readonly string[]).includes(status) ? (status as ClipsStatus) : 'failed';
}

/**
 * A run's newest burn of its hook lines (ADR-141 #3, ADR-152), or null for a run never burned and for burns that
 * cannot be read (the clips are then shown as they were made). A burn still in the queue is asked of the engine
 * and kept like any run; an ended one is read from its row. `shown` is the burn whose clips the page shows.
 */
async function hooksView(s: Reader, run: WorkflowRunRow, door: Door): Promise<HooksView | null> {
  const burns = await findBurns(s, run);
  if (isFailure(burns) || !burns.latest) return null;
  const { latest, done } = burns;
  if (!isInQueue(latest.status)) {
    return { status: burnStatus(latest.status), progress: null, error: latest.error ? oneLine(latest.error) : null, shown: done?.id ?? null };
  }
  const asked = await askAboutRun(door, latest.engine_run_id);
  if (!asked.ok) return { status: burnStatus(latest.status), progress: readRunProgress(latest.progress), error: null, shown: done?.id ?? null };
  const progress = s.mayKeep ? await keepRunView(s.orgId, latest, asked.value) : foldedProgress(latest, asked.value, new Date().toISOString()).progress;
  return {
    status: asked.value.status,
    progress: progressViewOf(asked.value.status) ? progress : null,
    error: asked.value.error === null ? null : oneLine(asked.value.error),
    shown: asked.value.status === 'succeeded' ? latest.id : (done?.id ?? null),
  };
}

/** Two moments as the same instant: Postgres writes `+00:00` where the engine writes `Z`. */
function sameMoment(a: string | null, b: string | null): boolean {
  return a === null || b === null ? a === b : Date.parse(a) === Date.parse(b);
}

/** The number of the report a run holds, as stored, or null (`run-ingest.ts` writes it the same way). */
function storedSeq(progress: unknown): number | null {
  const seq = typeof progress === 'object' && progress !== null && 'seq' in progress ? progress.seq : null;
  return typeof seq === 'number' ? seq : null;
}

/**
 * The progress a run holds, and that with the engine's newest report folded in as the run events fold it
 * (`keepProgress`): the newest report by its number, never below the highest share the run has reached.
 */
function foldedProgress(run: WorkflowRunRow, view: RunView, now: string): { readonly kept: RunProgress | null; readonly progress: RunProgress | null } {
  const kept = 'progress' in run ? readRunProgress(run.progress) : null;
  return { kept, progress: view.progress ? keepProgress(kept, view.progress, now) : kept };
}

/**
 * Keep what the engine said of a run, when its status, error or end changed, and answer the run's progress
 * as kept (`foldedProgress`). A finished run is never taken back to unfinished. The report is written only
 * where the database has the column (`0019`, read with the row), and only while the stored report is the one
 * read; a write that lost to a run event changes nothing, and the page still gets the engine's word. A write
 * the database refuses is logged and the page still gets the engine's word: the run itself is unaffected.
 */
async function keepRunView(orgId: string, run: WorkflowRunRow, view: RunView): Promise<RunProgress | null> {
  const now = new Date().toISOString();
  const hasProgress = 'progress' in run;
  const { kept, progress } = foldedProgress(run, view, now);

  const error = view.error === null ? null : oneLine(view.error);
  const changed = run.status !== view.status || run.error !== error || !sameMoment(run.finished_at, view.finishedAt);
  if (!changed || (run.finished_at && !view.finishedAt)) return progress;
  const newlyFailed = view.status === 'failed' && run.status !== 'failed';

  const writesProgress = hasProgress && progress !== null && progress !== kept;
  const values = { status: view.status, finished_at: view.finishedAt, error, synced_at: now, ...(writesProgress ? { progress } : {}) };
  const db = createSupabaseAdminClient();
  let update = db.from('workflow_runs').update(values, { count: 'exact' }).eq('org_id', orgId).eq('id', run.id);
  if (!view.finishedAt) update = update.is('finished_at', null);
  if (writesProgress) {
    const seq = storedSeq(run.progress);
    update = seq === null ? update.is(STORED_SEQ, null) : update.filter(STORED_SEQ, 'eq', seq);
  }
  const { error: writeError, count } = await update;
  if (writeError) console.warn('[clips] keeping what the engine said of a run failed:', writeError.code ?? '', writeError.message);
  else if (count) {
    if (newlyFailed) tellRunFailed(run.id, view.error);
    await publishLive(orgId, 'runs');
    revalidatePath('/runs');
    revalidatePath('/overview');
  }
  return progress;
}
