'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';

import { fail, isFailure, ok, readFailed, saveFailed, type ActionResult, type Failure } from '@/lib/action-result';
import { planForLink, queueManualJob } from '@/lib/automation/jobs';
import { markWorked } from '@/lib/automation/sources';
import { modelHandoff } from '@/lib/engine-model/pass';
import { tookNothing } from '@/lib/engines/port';
import { publishLive } from '@/lib/live/publish';
import { readLocale } from '@/lib/locale-server';
import { reportServerTrouble } from '@/lib/observability/server';
import { keepProgress, progressViewOf, type RunProgress } from '@/lib/progress/model';
import { readRunProgress } from '@/lib/progress/schema';
import { startFenced } from '@/lib/ops/start-fence';
import { listAccounts } from '@/lib/publishing/accounts';
import { tellRunFailed } from '@/lib/runs/run-failed';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { TEMPLATE_REGISTRY } from '@/lib/templates/catalog';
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
import { youtubeVideoId } from '@/lib/templates/content-repost/link';
import { DEFAULT_CLIPS_COUNT, isClipsCount, isClipsSeconds, secondsToAsk } from '@/lib/templates/content-repost/options';
import { DEFAULT_CLIPS_QUALITY, isClipsQuality, type ClipsQuality } from '@/lib/templates/content-repost/quality';
import { DEFAULT_STORY_COUNT, DEFAULT_STORY_STYLE, isStoryCount, isStoryStyle, type RunFormat } from '@/lib/templates/content-repost/stories';
import { buildRunRequest, formatOf, MAX_REQUEST_DESTINATIONS, readRunRequest, type RunRequest } from '@/lib/templates/content-repost/request';
import { checkOwnership } from '@/lib/templates/content-repost/ownership';
import { YOUTUBE_TAKES } from '@/lib/templates/content-repost/sources';
import { isClipsProgress } from '@/lib/templates/content-repost/stages';
import { startKey } from '@/lib/templates/content-repost/start-key';
import { lookUpVideo } from '@/lib/templates/content-repost/video-facts';
import { oneLine } from '@/lib/text';
import type { WorkflowInstallRow, WorkflowRunRow } from '@/types/db';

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

/** The choices a start takes beside the link, as a page sends them: each one is read again here. */
export type StartChoices = {
  /** which picture the run fetches (`quality.ts`): anything but one of its two words is the sharpest */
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
  /** the person's word that the video is theirs to reuse: a start without it, or without a channel, is refused */
  readonly rights?: unknown;
  /**
   * the organization's YouTube account the video is on (ADR-173): YouTube is asked whether that channel owns it, and
   * the person's word is not asked
   */
  readonly channel?: unknown;
};

/**
 * Start a clips run of one YouTube video on an install of this organization. While YouTube takes the owner's file
 * (`YOUTUBE_TAKES`, ADR-173), the run is started only on a video YouTube says the chosen channel owns, and what it
 * said is kept with the run (`owner`) for its file to be checked against; on the link instead, the person says
 * first that the video is theirs to reuse (ADR-114 #7), a word asked of every start and kept nowhere. The engine is
 * sent the video's own address, built from its id, never the pasted text, and nothing at all when it no
 * longer holds the run workflow. The run is kept in the workspace under the engine's id for it, so its
 * reports and a sync land on the same row, with what it was asked to do (`request.ts`): the video's id, its
 * public title, the choices, and the accounts of this organization its clips are meant for.
 * `workflows.manage`: a member may, a viewer may not.
 */
export async function startClips(installId: string, link: string, choices: StartChoices = {}): Promise<ActionResult<{ runId: string }>> {
  const s = await session('workflows.manage');
  if (isFailure(s)) return s;

  const videoId = typeof link === 'string' ? youtubeVideoId(link) : null;
  if (!videoId) return fail('clips.err.badLink');
  // a server action can be called with anything: what is not a set of choices is none
  const asked: StartChoices = typeof choices === 'object' && choices !== null ? choices : {};
  const channel = channelNamed(asked);
  if (typeof channel === 'object' && channel !== null) return channel;

  const install = await findInstall(s, installId);
  if (isFailure(install)) return install;

  const opened = await openDoor(s, install.connection_id);
  if (isFailure(opened)) return opened;

  const missing = await requireRunWorkflow(opened.reached);
  if (missing) return missing;

  const runs = await findVideoRuns(s, install.connection_id, videoId);
  if (isFailure(runs)) return runs;
  const queued = await videoInQueue(opened.door, runs);
  if (queued) return queued;

  const destinations = await meantAccounts(s.orgId, asked.destinations);
  if (isFailure(destinations)) return destinations;

  const owner = channel === null ? undefined : await checkOwnership(s.orgId, channel, videoId);
  if (owner !== undefined && isFailure(owner)) return owner;

  const told = chosen(asked, isClipsQuality(asked.quality) ? asked.quality : DEFAULT_CLIPS_QUALITY);
  // a clips run's hook lines are written by its own workflow and drawn in its render, when the seat has a model
  // (ADR-166); a stories run's lines are burned after it, as before
  const model = told.format === 'stories' ? undefined : modelHandoff(s.orgId, install.connection_id);
  // the start after the last run known of this video, so a press whose answer was lost is the same start when it is
  // pressed again, and one after its run is known is another (ADR-202)
  const key = startKey('page', s.orgId, install.connection_id, 'run', videoId, told, runs[0]?.id ?? null);
  const kept = await startFenced({ orgId: s.orgId, connectionId: install.connection_id, kind: 'run' }, async () => {
    // the video's public title is asked for beside the start: a listing that is slow or gone costs the run only its name
    const [started, facts] = await Promise.all([askToStart(opened.door, key, videoId, told, { model, owner }), lookUpVideo(videoId)]);
    if (!started.ok) return { answer: doorFailure(started.error, 'start'), known: tookNothing(started.error) };
    const row = await keepRun(s, install, started.value.runId, buildRunRequest({ videoId, facts, destinations, owner, ...told }));
    return { answer: row, known: !isFailure(row) };
  });
  if (isFailure(kept)) return kept;
  // the source list and the automation read "already worked on" from one table (ADR-139 amendment #3)
  await markWorked(s.orgId, videoId, kept.id, new Date().toISOString());
  // a pasted link runs every step full automation runs (ADR-143): its job writes the words and keeps the drafts; a
  // job that could not be queued costs the run nothing, and is told
  const queuedJob = await queueManualJob(s.orgId, install.id, kept.id, planForLink(told, destinations, await readLocale(), model !== undefined), Date.now());
  if (queuedJob !== true) {
    reportServerTrouble('automation.job', `[clips] the pipeline's job for run ${kept.id} could not be queued: ${queuedJob.key}`, 'error', { step: 'queue', why: queuedJob.key });
  }
  await publishLive(s.orgId, 'runs');

  revalidatePath('/runs');
  revalidatePath('/overview');
  revalidatePath('/workflows');
  return ok({ runId: kept.id });
}

/**
 * The channel a start names (ADR-173), as an account id; null for a start on the person's word, which only the link
 * path takes (`YOUTUBE_TAKES`); and a failure for a channel that is not an account id, or for no channel where one
 * is needed.
 */
function channelNamed(asked: StartChoices): string | null | Failure {
  if (asked.channel === undefined) {
    if (YOUTUBE_TAKES === 'owner-file') return fail('clips.err.connectChannel');
    return asked.rights === true ? null : fail('clips.err.rights');
  }
  const id = z.guid().safeParse(asked.channel);
  return id.success ? id.data : fail('clips.err.connectChannel');
}

/** An active install of this template in the caller's organization. */
async function findInstall(s: Session, installId: unknown): Promise<InstallRef | Failure> {
  const id = z.guid().safeParse(installId);
  if (!id.success) return fail('clips.err.notSetUp');
  const { data, error } = await s.supabase
    .from('workflow_installs')
    .select('id, connection_id')
    .eq('org_id', s.orgId)
    .eq('id', id.data)
    .eq('template_id', CLIPS_TEMPLATE)
    .eq('status', 'active')
    .maybeSingle();
  if (error) return readFailed('clips start', 'workflow_installs', error);
  return data ?? fail('clips.err.notSetUp');
}

/**
 * A second start of a video whose run still waits or works on this engine is refused (the owner's order,
 * 2026-11-24): the same clips would take the server's hours and the bought address's requests twice. A kept row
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
