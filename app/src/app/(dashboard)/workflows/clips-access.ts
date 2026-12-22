import 'server-only';

import { z } from 'zod';

import { fail, isFailure, readFailed, type Failure } from '@/lib/action-result';
import { decryptSecret } from '@/lib/crypto/encryption';
import type { EngineError } from '@/lib/engines';
import { reportServerTrouble } from '@/lib/observability/server';
import { readRunProgress } from '@/lib/progress/schema';
import { hasRunWorkflow, type Door } from '@/lib/templates/content-repost/engine';
import { burnsOf, type Burns } from '@/lib/templates/content-repost/hooks';
import { readRunRequest, type RunRequest } from '@/lib/templates/content-repost/request';
import { deriveRunKey } from '@/lib/templates/content-repost/run-key';
import { oneLine } from '@/lib/text';
import type { WorkflowRunRow } from '@/types/db';

import { engineFailure, reachConnection, session, type Pace, type Reached, type Session } from '../engines/access';

import { isClipsProgress } from '@/lib/templates/content-repost/stages';

import { CLIPS_TEMPLATE } from './clips-model';

/**
 * ── The steps the clips actions and the clip route share ────────────────────
 *
 * A run of this template in the caller's organization, and the connection's
 * doors for it. Nothing here writes; the actions that write create the
 * service-role client themselves (`ME-20`). Reads go through the person's own
 * client, scoped by `org_id` besides (row-level security is the second lock).
 */

/** One name for the template on both sides: the page's own, which is client-safe. */
export { CLIPS_TEMPLATE };

const NOT_FOUND = 404;

/** A connection reached for this template: its row and key (`access.ts`), and its doors with the run key. */
export type Opened = { readonly reached: Reached; readonly door: Door };

/** The caller, any member, and whether their role may keep what an engine says of a run. */
export type Reader = Session & { readonly mayKeep: boolean };

/**
 * The caller for a read anyone in the organization may make, and whether they may keep what it finds: writing
 * a run's state is what a sync does, and a sync asks `runs.sync`. A viewer only looks.
 */
export async function readerSession(): Promise<Reader | Failure> {
  const keeper = await session('runs.sync');
  if (!isFailure(keeper)) return { ...keeper, mayKeep: true };
  if (keeper.key !== 'err.forbidden') return keeper;
  const reader = await session();
  return isFailure(reader) ? reader : { ...reader, mayKeep: false };
}

/**
 * A stored run of this template in the caller's organization: the run, and an install of the content-repost
 * template it belongs to. A run of any other workflow is not found here, and neither is a server check: it goes
 * through the same engine workflow, so it is linked to the same install, and its stages tell it apart.
 */
export async function findClipsRun(s: Session, runId: unknown): Promise<WorkflowRunRow | Failure> {
  // any id Postgres accepts: the seeded organisation's ids carry no RFC version (BUG-18)
  const id = z.guid().safeParse(runId);
  if (!id.success) return fail('clips.err.notFound');

  const { data: run, error } = await s.supabase.from('workflow_runs').select('*').eq('org_id', s.orgId).eq('id', id.data).maybeSingle();
  if (error) return readFailed('clips', 'workflow_runs', error);
  if (!run?.install_id || !isClipsProgress(readRunProgress(run.progress))) return fail('clips.err.notFound');

  const { data: install, error: installError } = await s.supabase
    .from('workflow_installs')
    .select('id')
    .eq('org_id', s.orgId)
    .eq('id', run.install_id)
    .eq('template_id', CLIPS_TEMPLATE)
    .maybeSingle();
  if (installError) return readFailed('clips', 'workflow_installs', installError);
  return install ? run : fail('clips.err.notFound');
}

/** The most burns of one stories run read: one a time, each started by a person's press. */
const BURNS_READ = 50;

/**
 * The burns of a stories run's hook lines (ADR-141 #3): the newest, and the newest whose stories are there to be
 * shown and published (`hooks.ts`). One read through the person's own client, by the run each burn names in its
 * request, on the run's own connection.
 */
export async function findBurns(s: Session, run: Pick<WorkflowRunRow, 'id' | 'connection_id'>): Promise<Burns<WorkflowRunRow> | Failure> {
  const { data, error } = await s.supabase
    .from('workflow_runs')
    .select('*')
    .eq('org_id', s.orgId)
    .eq('connection_id', run.connection_id)
    .eq('request->>hooksOf', run.id)
    .limit(BURNS_READ);
  if (error) return readFailed('clips', 'workflow_runs', error);
  return burnsOf(data ?? [], run.id);
}

/** The most runs of one video read before a start: a row can say "running" after its run is gone, so the bound leaves room. */
const VIDEO_RUNS_READ = 50;

/** A run of one video as a start reads it: which it is, and where it stood when it was last written. */
export type VideoRun = Pick<WorkflowRunRow, 'id' | 'engine_run_id' | 'status' | 'request'>;

/** The runs of one video known on one connection of the caller's organization, the newest first. */
export async function findVideoRuns(s: Session, connectionId: string, videoId: string): Promise<VideoRun[] | Failure> {
  const { data, error } = await s.supabase
    .from('workflow_runs')
    .select('id, engine_run_id, status, request')
    .eq('org_id', s.orgId)
    .eq('connection_id', connectionId)
    .eq('request->>videoId', videoId)
    .order('started_at', { ascending: false })
    .limit(VIDEO_RUNS_READ);
  if (error) return readFailed('clips start', 'workflow_runs', error);
  return data ?? [];
}

/**
 * The engine's id for the run whose files a run's clips or stories are: its newest burn of hook lines that succeeded
 * (ADR-141 #3, ADR-152), or the run itself. A burn that cannot be read leaves them as they were made, and the
 * server's log says why.
 */
export async function filesRunOf(s: Session, run: WorkflowRunRow): Promise<string> {
  const burns = await findBurns(s, run);
  if (isFailure(burns)) return run.engine_run_id;
  return burns.done?.engine_run_id ?? run.engine_run_id;
}

/**
 * What a run of the caller's organization kept of its request (`workflow_runs.request`), or null for a run that
 * kept none and for one that is not there. One read, through the person's own client: only `startClips` writes
 * a request, so a run that holds one is a clips run, and no install is looked up for it.
 */
export async function findRunRequest(s: Session, runId: unknown): Promise<RunRequest | null | Failure> {
  const id = z.guid().safeParse(runId);
  if (!id.success) return null;
  const { data: run, error } = await s.supabase.from('workflow_runs').select('request').eq('org_id', s.orgId).eq('id', id.data).maybeSingle();
  if (error) return readFailed('clips', 'workflow_runs', error);
  return readRunRequest(run?.request);
}

/**
 * A connection of the caller's organization reached (`reachConnection`: re-vetted, paced, its key decrypted)
 * with the run key derived from its webhook secret, for the one engine call that follows. Only an n8n engine
 * runs this template, and only a connection with a webhook secret has a run key: one made before connections
 * had one is connected again, since setting it up again would never help.
 */
export async function openDoor(s: Session, connectionId: unknown, pace?: Pace): Promise<Opened | Failure> {
  const reached = await reachConnection(s, connectionId, pace);
  if (isFailure(reached)) return reached;
  const { row } = reached;
  if (row.engine !== 'n8n') return fail('clips.err.notN8n');
  if (!row.webhook_secret_ciphertext) return fail('clips.err.reconnect');
  const runKey = await deriveRunKey(decryptSecret(row.webhook_secret_ciphertext));
  return { reached, door: { baseUrl: row.base_url, runKey } };
}

/**
 * Clips are made only on an engine that holds the run workflow, which the media add-on installs with its
 * service: asked of the engine before a key is written to it or a run is started, so neither is ever done where
 * the template cannot work. Null when it holds it.
 */
export async function requireRunWorkflow(reached: Reached): Promise<Failure | null> {
  const held = await hasRunWorkflow(reached.creds);
  if (!held.ok) return engineFailure(held.error);
  return held.value ? null : fail('clips.err.notInstalled');
}

/**
 * What a person reads when a door refused or failed. A door that refuses the token (401, 403) holds another
 * run key: clips are set up again. The start door missing (404) on an engine that holds the run workflow (it
 * was asked a moment before, `requireRunWorkflow`) is a workflow that is not listening, turned off in the
 * engine: no key cures that, so it is said for what it is. A run the engine does not know is not found. Any
 * other answer is said in words of our own: what the engine or the media service behind it said goes to the
 * server's log and the tracker, never to the page. The network's own failures keep their words (`engineFailure`): they are
 * the transport's, not the engine's.
 */
export function doorFailure(error: EngineError, door: 'start' | 'view'): Failure {
  switch (error.kind) {
    case 'unauthorized':
    case 'forbidden':
      return fail('clips.err.notSetUp');
    case 'rejected':
      if (error.status === NOT_FOUND) return fail(door === 'start' ? 'clips.err.switchedOff' : 'clips.err.notFound');
      return engineSaid(door, `HTTP ${error.status}`, error.detail);
    case 'malformed':
      return engineSaid(door, 'in an unexpected shape', error.detail);
    default:
      return engineFailure(error);
  }
}

/** The door's answer told in one line of its own words; the page reads only that the engine could not. */
function engineSaid(door: 'start' | 'view', answered: string, detail: string): Failure {
  reportServerTrouble('engine.door', `[clips] the ${door} door answered ${answered}: ${oneLine(detail)}`, 'warning', { door, answered });
  return fail('clips.err.engine');
}
