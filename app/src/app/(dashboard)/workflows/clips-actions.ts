'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';

import { fail, ok, readFailed, saveFailed, type ActionResult, type Failure } from '@/lib/action-result';
import { publishLive } from '@/lib/live/publish';
import { keepProgress, progressViewOf, type RunProgress } from '@/lib/progress/model';
import { readRunProgress } from '@/lib/progress/schema';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { UNIQUE_VIOLATION } from '@/lib/supabase/sqlstate';
import { TEMPLATE_REGISTRY } from '@/lib/templates/catalog';
import {
  askAboutRun,
  askToStart,
  hasRunWorkflow,
  RUN_WORKFLOW_ID,
  RUN_WORKFLOW_NAME,
  setRunKey,
  type ClipsStatus,
  type RunView,
} from '@/lib/templates/content-repost/engine';
import { youtubeVideoId } from '@/lib/templates/content-repost/link';
import { DEFAULT_CLIPS_QUALITY, isClipsQuality } from '@/lib/templates/content-repost/quality';
import { isClipsProgress } from '@/lib/templates/content-repost/stages';
import { oneLine } from '@/lib/text';
import type { WorkflowInstallRow, WorkflowRunRow } from '@/types/db';

import { engineFailure, isFailure, reachConnection, session, type Session } from '../engines/access';

import { CLIPS_TEMPLATE, doorFailure, findClipsRun, openDoor, readerSession, requireRunWorkflow } from './clips-access';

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

/** Where a run is and what it made, as the page draws it. */
export type ClipsRunView = {
  status: ClipsStatus;
  /** the run's kept progress (`RunProgress`) while it waits, runs, or where it stopped; null once it succeeded */
  progress: unknown | null;
  error: string | null;
  /** `preview`: the run kept a small copy of the clip, the one the page plays */
  clips: { n: number; seconds: number | null; bytes: number; checks: string[]; preview: boolean }[];
  dropped: { n: number; stage: string | null; why: string | null }[];
};

type InstallRef = Pick<WorkflowInstallRow, 'id' | 'connection_id'>;

/**
 * Whether clips can be made on one connection: an n8n engine that holds the run workflow the media add-on
 * installs with its service (ADR-058: the template is `soon`, and the card is offered only where it works).
 * Asked of the engine each time the page asks, and never kept: it decides only what the card shows, and
 * setting up and starting ask again for themselves. Any member: the card is for everyone in the organization.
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

  const written = await setRunKey(opened.reached.creds, opened.door.runKey);
  if (!written.ok) return engineFailure(written.error);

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

/**
 * Start a clips run of one YouTube video on an install of this organization. The engine is sent the video's
 * own address, built from its id, never the pasted text, and nothing at all when it no longer holds the run
 * workflow. The run is kept in the workspace under the engine's id for it, so its reports and a sync land on
 * the same row. `quality` is which picture the run fetches (`quality.ts`): anything but one of its two words
 * is the sharpest, as before the choice existed. `workflows.manage`: a member may, a viewer may not.
 */
export async function startClips(installId: string, link: string, quality?: unknown): Promise<ActionResult<{ runId: string }>> {
  const s = await session('workflows.manage');
  if (isFailure(s)) return s;

  const videoId = typeof link === 'string' ? youtubeVideoId(link) : null;
  if (!videoId) return fail('clips.err.badLink');

  const install = await findInstall(s, installId);
  if (isFailure(install)) return install;

  const opened = await openDoor(s, install.connection_id);
  if (isFailure(opened)) return opened;

  const missing = await requireRunWorkflow(opened.reached);
  if (missing) return missing;

  const started = await askToStart(opened.door, videoId, isClipsQuality(quality) ? quality : DEFAULT_CLIPS_QUALITY);
  if (!started.ok) return doorFailure(started.error, 'start');

  const kept = await keepRun(s, install, started.value.runId);
  if (isFailure(kept)) return kept;
  await publishLive(s.orgId, 'runs');

  revalidatePath('/runs');
  revalidatePath('/overview');
  return ok({ runId: kept.id });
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
 * The run the engine started, kept for this organization. Its own first report can reach us before the
 * engine's answer does (the media service reports the moment it accepts a run): then that report's row is
 * this run, and its id is the answer.
 */
async function keepRun(s: Session, install: InstallRef, engineRunId: string): Promise<Pick<WorkflowRunRow, 'id'> | Failure> {
  const now = new Date().toISOString();
  const id = crypto.randomUUID();
  const db = createSupabaseAdminClient();
  const { error } = await db.from('workflow_runs').insert({
    id,
    org_id: s.orgId,
    connection_id: install.connection_id,
    install_id: install.id,
    engine_run_id: engineRunId,
    engine_workflow_id: RUN_WORKFLOW_ID,
    workflow_name: RUN_WORKFLOW_NAME,
    status: 'running',
    started_at: now,
    synced_at: now,
  });
  if (!error) return { id };
  if (error.code !== UNIQUE_VIOLATION) return saveFailed(error);

  const { data: stored, error: storedError } = await s.supabase
    .from('workflow_runs')
    .select('id')
    .eq('org_id', s.orgId)
    .eq('connection_id', install.connection_id)
    .eq('engine_run_id', engineRunId)
    .maybeSingle();
  if (storedError) return readFailed('clips start', 'workflow_runs', storedError);
  return stored ?? saveFailed(error);
}

/**
 * Where a run of this template is now, and once it has ended, its clips: asked of the engine, and kept on the
 * run when its status, error or end changed. Any member may look; only a role that may sync runs keeps what
 * the engine said (`runs.sync`, as a sync asks), and a viewer reads it without a write.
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
  return ok({
    status: view.value.status,
    progress: progressViewOf(view.value.status) ? progress : null,
    error: view.value.error === null ? null : oneLine(view.value.error),
    clips: view.value.clips.map(({ n, seconds, bytes, checks, preview }) => ({ n, seconds, bytes, checks: [...checks], preview: preview === true })),
    dropped: view.value.dropped.map(({ n, stage, why }) => ({ n, stage, why })),
  });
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
  if (writeError) console.error('[clips] keeping what the engine said of a run failed:', writeError.code ?? '', writeError.message);
  else if (count) {
    await publishLive(orgId, 'runs');
    revalidatePath('/runs');
    revalidatePath('/overview');
  }
  return progress;
}
