import 'server-only';

import { fail, isFailure, readFailed, type Failure } from '@/lib/action-result';
import { tookNothing, type EngineError } from '@/lib/engines/port';
import { publishLive } from '@/lib/live/publish';
import type { MessageKey } from '@/lib/messages';
import { reportServerTrouble } from '@/lib/observability/server';
import { HANDOVER, startFenced, WAIT_HANDOVER_MS } from '@/lib/ops/start-fence';
import { reachAccount } from '@/lib/publishing/accounts';
import { fitsStory } from '@/lib/publishing/options/compose';
import { SCHEDULE_WINDOW } from '@/lib/publishing/options/limits';
import { publishFrom, type Delivery, type Publish } from '@/lib/publishing/publisher';
import { filesRunOf, openConnectionDoor } from '@/lib/publishing/run-door';
import { keepRunFor } from '@/lib/runs/keep-run';
import { tellRunFailed } from '@/lib/runs/run-failed';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { askAboutRun, askToBurn, askToStart, type Door, type RunView } from '@/lib/templates/content-repost/engine';
import { YOUTUBE_TAKES } from '@/lib/templates/content-repost/sources';
import { startKey } from '@/lib/templates/content-repost/start-key';
import { buildHooksRequest } from '@/lib/templates/content-repost/hooks';
import { buildRunRequest } from '@/lib/templates/content-repost/request';
import { STORY_PLATFORMS } from '@/lib/templates/content-repost/stories';
import type { AutomationJobRow, AutomationRow, AutomationStep, ChannelVideoRow, WorkflowInstallRow, WorkflowRunRow } from '@/types/db';

import { burnFailedOf, scheduleClips, writeClips, type Begun, type ClipsJob, type KeptRun, type StepKit, type StepValues } from './clips-steps';
import { startFromGoogle } from './from-google';
import { writeLinesFor } from './hooks';
import { readClipsSettings, readJobPlan, readStoriesSettings, slotsFor, startOf, type JobPlan, type StoriesSettings } from './settings';
import { markWorked } from './sources';

/**
 * ── Full StoryX's conductor: one video, moved one step a minute (ADR-139, ADR-141) ──
 *
 * A job is one video worked on by one automation, once. The Worker's minute hands each due job here, and this moves
 * it one step and says when it moves next: start the stories run on the customer's server, wait for its stories,
 * write and burn their hook lines, set them on the automation's timeline (or leave them as drafts), done. A clips
 * run goes the same way, its hook lines burned before its words are written and its drafts kept (ADR-143, ADR-152),
 * unless its automation turned the hooks off. A video a person picked from their channel waits at `start` until Google has
 * handed over its file (`from-google.ts`). What goes out is always the newest burn's files (`filesOf`). No person
 * is present: every read and write is scoped by the job's own organisation with the service role, and a step that
 * starts something on the server is taken by one delivery at a time (`claimed_until`, with the row's `updated_at`
 * as its version), so a message delivered twice never starts a run twice.
 *
 * The platform's one retry policy (ADR-139 amendment #1): only a passing failure is tried again, after 10 minutes and
 * then with the next batch, an hour on; a third failure, and any refusal that will not change, stops the job with our
 * word for why (`last_error`), which the automation's page shows. The writer is never a lock (ADR-139 #4): its stories
 * take the plain line. Words a writer wrote are handed to the burn and kept nowhere (ADR-138).
 */

/** How long one delivery holds a job: writing a run's lines may take minutes. */
export const CLAIM_MS = 12 * 60_000;
/** How long a run is waited on between two looks, and a burn. */
export const WAIT_RUN_MS = 3 * 60_000;
export const WAIT_BURN_MS = 2 * 60_000;
/** When a passing failure is tried again: after 10 minutes, then with the next batch (ADR-139 amendment #1). */
export const RETRY_AFTER_MS = [10 * 60_000, 60 * 60_000] as const;
/** How soon a timeline another job holds is tried again. */
const TIMELINE_BUSY_MS = 60_000;

type Values = StepValues;

/**
 * A job as a step reads it: its automation and listed video for a job of the loop (none for a pasted link's), its
 * install, and its plan, read again with its schema every time (the automation's settings, or the job's own).
 */
type Loaded = {
  readonly job: AutomationJobRow;
  readonly automation: AutomationRow | null;
  readonly video: ChannelVideoRow | null;
  readonly install: Pick<WorkflowInstallRow, 'id' | 'connection_id'>;
  readonly plan: JobPlan | null;
};

/**
 * Move one job one step. Null when there was nothing to do here: the job is done, failed, not due, or another
 * delivery holds it. Otherwise the step it is at now.
 */
export async function advanceJob(orgId: string, jobId: string, nowMs: number): Promise<AutomationStep | Failure | null> {
  const loaded = await load(orgId, jobId);
  if (loaded === null || isFailure(loaded)) return loaded;
  const { job } = loaded;
  if (job.step === 'done' || job.step === 'failed' || Date.parse(job.next_at) > nowMs) return null;
  const hold = await claim(orgId, job, nowMs);
  if (hold === null) return null;

  let values: Values;
  try {
    values = await STEPS[job.step](loaded, nowMs);
    if (values.step === 'failed' && values.last_error) tellStopped(job, values.last_error);
  } catch (error) {
    reportServerTrouble('automation.job', `[automation] job ${job.id} broke at ${job.step}`, 'error', { step: job.step, why: 'thrown' }, { cause: error });
    values = retryOrStop(job, nowMs, 'auto.why.unexpected', true);
  }
  await moveJob(orgId, job.id, hold, values);
  return values.step ?? job.step;
}

const STEPS: Record<Exclude<AutomationStep, 'done' | 'failed'>, (loaded: Loaded, nowMs: number) => Promise<Values>> = {
  start: startStep,
  make: makeStep,
  write: writeStep,
  burn: burnStep,
  schedule: scheduleStep,
};

// ── reading and holding a job ───────────────────────────────────────────────

async function load(orgId: string, jobId: string): Promise<Loaded | Failure | null> {
  const admin = createSupabaseAdminClient();
  const { data: job, error } = await admin.from('automation_jobs').select('*').eq('org_id', orgId).eq('id', jobId).maybeSingle();
  if (error) return readFailed('the automation', 'automation_jobs', error);
  if (!job) return null;
  const row = job as AutomationJobRow;
  if (row.trigger === 'manual') return loadManual(orgId, row);
  if (!row.automation_id || !row.video_row_id) return null;
  const [automation, video] = await Promise.all([
    admin.from('automations').select('*').eq('org_id', orgId).eq('id', row.automation_id).maybeSingle(),
    admin.from('channel_videos').select('*').eq('org_id', orgId).eq('id', row.video_row_id).maybeSingle(),
  ]);
  if (automation.error) return readFailed('the automation', 'automations', automation.error);
  if (video.error) return readFailed('the automation', 'channel_videos', video.error);
  if (!automation.data || !video.data) return null;
  const { data: install, error: installError } = await admin
    .from('workflow_installs')
    .select('id, connection_id')
    .eq('org_id', orgId)
    .eq('id', (automation.data as AutomationRow).install_id)
    .maybeSingle();
  if (installError) return readFailed('the automation', 'workflow_installs', installError);
  if (!install) return null;
  const found = automation.data as AutomationRow;
  return { job: row, automation: found, video: video.data as ChannelVideoRow, install, plan: planOf(found) };
}

/** A pasted link's job: its own install and plan, no automation and no listed video. */
async function loadManual(orgId: string, job: AutomationJobRow): Promise<Loaded | Failure | null> {
  if (!job.install_id) return null;
  const admin = createSupabaseAdminClient();
  const { data: install, error } = await admin.from('workflow_installs').select('id, connection_id').eq('org_id', orgId).eq('id', job.install_id).maybeSingle();
  if (error) return readFailed('the automation', 'workflow_installs', error);
  if (!install) return null;
  return { job, automation: null, video: null, install, plan: readJobPlan(job.settings) };
}

/** An automation's plan, from its kind and its settings read again; null for settings this version does not take. */
function planOf(automation: AutomationRow): JobPlan | null {
  if (automation.format === 'stories') {
    const stories = readStoriesSettings(automation.settings);
    return stories ? { v: 1, format: 'stories', stories } : null;
  }
  const clips = readClipsSettings(automation.settings);
  return clips ? { v: 1, format: 'clips', clips } : null;
}

/**
 * Take the job for this delivery: nobody holds it, and its row is still the one read. The hold it wrote, which only
 * this delivery knows, or null when the job is not ours.
 */
async function claim(orgId: string, job: AutomationJobRow, nowMs: number): Promise<string | null> {
  if (job.claimed_until !== null && Date.parse(job.claimed_until) > nowMs) return null;
  const hold = new Date(nowMs + CLAIM_MS).toISOString();
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin
    .from('automation_jobs')
    .update({ claimed_until: hold })
    .eq('org_id', orgId)
    .eq('id', job.id)
    .eq('updated_at', job.updated_at)
    .select('id');
  if (error) {
    console.warn(`[automation] job ${job.id} could not be taken: ${error.code ?? ''} ${error.message}`);
    return null;
  }
  return (data ?? []).length === 1 ? hold : null;
}

/**
 * Move the job on, only while it still carries this delivery's hold (BUG-63): a delivery that outlived CLAIM_MS may
 * have lost the job to another, and its step must not write over the newer one's.
 */
async function moveJob(orgId: string, jobId: string, hold: string, values: Values): Promise<void> {
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin
    .from('automation_jobs')
    .update({ ...values, claimed_until: null })
    .eq('org_id', orgId)
    .eq('id', jobId)
    .eq('claimed_until', hold)
    .select('id');
  // the hold ends by itself (CLAIM_MS) and the next minute moves the job from where it was
  if (error) console.warn(`[automation] job ${jobId} could not be moved on: ${error.code ?? ''} ${error.message}`);
  else if ((data ?? []).length === 0) console.warn(`[automation] job ${jobId} was taken by another delivery while this one worked; its step is not written`);
}

const at = (ms: number): string => new Date(ms).toISOString();
const stop = (key: MessageKey): Values => ({ step: 'failed', last_error: key });

/** Why a job stops that is no failure: what its owner turned off, and what the video is or needs. A run that failed is told as the run's own (`tellRunFailed`). */
const EXPECTED_STOPS: ReadonlySet<string> = new Set<MessageKey>(['auto.why.off', 'auto.why.ownerFile', 'auto.why.notEligible', 'auto.why.runFailed']);
/** Why a job stops through a fault of ours. */
const OUR_FAULTS: ReadonlySet<string> = new Set<MessageKey>(['auto.why.unexpected', 'auto.why.settings', 'auto.why.runGone', 'auto.why.keep', 'clips.why.bad-format']);

/** Tell the error tracker of a job that stopped with its video unfinished, unless the reason is an answer (ADR-203). */
function tellStopped(job: AutomationJobRow, why: string): void {
  if (EXPECTED_STOPS.has(why)) return;
  const line = `[automation] job ${job.id} stopped at ${job.step}: ${why}`;
  reportServerTrouble('automation.job', line, OUR_FAULTS.has(why) ? 'error' : 'warning', { step: job.step, why });
}

/** A failure tried again by the policy when it may pass, or the job stopped with our word for why. */
function retryOrStop(job: AutomationJobRow, nowMs: number, key: MessageKey, passing: boolean): Values {
  const attempts = job.attempts + 1;
  const wait = RETRY_AFTER_MS[attempts - 1];
  if (!passing || wait === undefined) return { ...stop(key), attempts };
  return { attempts, next_at: at(nowMs + wait), last_error: key };
}

/**
 * What a job does when its server's lease was not given (ADR-199), with nothing started. Once the server's handover has
 * begun it waits an hour and counts no try, since the handover may be called off; a journal that could not answer is
 * tried again by the policy.
 */
function heldBack(job: AutomationJobRow, nowMs: number, why: MessageKey): Values {
  if (why === HANDOVER) return { next_at: at(nowMs + WAIT_HANDOVER_MS), last_error: HANDOVER };
  return retryOrStop(job, nowMs, 'auto.why.unexpected', true);
}

/** Whether an engine's refusal may pass: a network failure or the engine's own error, never a refused key. */
function passes(error: EngineError): boolean {
  if (error.kind === 'unreachable') return true;
  return error.kind === 'rejected' && error.status >= 500;
}

/** A stories plan's settings; null for a clips plan or none. */
function storiesOf(loaded: Loaded): StoriesSettings | null {
  return loaded.plan?.format === 'stories' ? loaded.plan.stories : null;
}

/** A clips plan, as the clips branch takes it; null for a stories plan or none. */
function clipsOf(loaded: Loaded): ClipsJob | null {
  return loaded.plan?.format === 'clips' ? { job: loaded.job, automation: loaded.automation, settings: loaded.plan.clips } : null;
}

async function doorOf(orgId: string, install: Loaded['install']): Promise<Door | Failure> {
  return openConnectionDoor(orgId, install.connection_id);
}

type RunRow = Pick<WorkflowRunRow, 'id' | 'engine_run_id' | 'status' | 'request'>;

/**
 * A run's row, or null once it is gone. A read the database refused throws, so the job tries again by the policy: a
 * run nobody could read is not a run that is gone (BUG-69).
 */
async function runRow(orgId: string, runId: string | null): Promise<RunRow | null> {
  if (runId === null) return null;
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin.from('workflow_runs').select('id, engine_run_id, status, request').eq('org_id', orgId).eq('id', runId).maybeSingle();
  if (error) throw new Error(`run ${runId} could not be read: ${error.code ?? ''} ${error.message}`);
  return (data as RunRow | null) ?? null;
}

/** What the clips branch shares with the stories branch: the same rules for stopping, trying again and the timeline. */
function kitOf(loaded: Loaded): StepKit {
  const { job, install } = loaded;
  return {
    stop,
    retryOrStop,
    heldBack,
    passes,
    runRow,
    connectionId: install.connection_id,
    door: () => doorOf(job.org_id, install),
    startAndKeep: (nowMs, begin) => startAndKeep(job, install, nowMs, begin),
    holdTimeline,
    filesOf: (run) => filesOf(loaded, run),
  };
}

/** The engine's id for the run whose files go out: the run's newest burn of its hook lines that succeeded, or the run. */
async function filesOf({ job, install }: Loaded, run: Pick<RunRow, 'id' | 'engine_run_id'>): Promise<string> {
  return filesRunOf(job.org_id, run.id, install.connection_id, run.engine_run_id);
}

/** A run's status and end kept on its row when the engine says they changed, so the Processing page shows them. */
async function keepStatus(orgId: string, run: Pick<WorkflowRunRow, 'id' | 'status'>, view: RunView): Promise<void> {
  if (run.status === view.status) return;
  const admin = createSupabaseAdminClient();
  const { error } = await admin
    .from('workflow_runs')
    .update({ status: view.status, finished_at: view.finishedAt, synced_at: new Date().toISOString(), ...(view.error ? { error: view.error } : {}) })
    .eq('org_id', orgId)
    .eq('id', run.id);
  if (error) {
    console.warn(`[automation] run ${run.id}'s status could not be kept: ${error.code ?? ''} ${error.message}`);
    return;
  }
  if (view.status === 'failed') tellRunFailed(run.id, view.error);
  await publishLive(orgId, 'runs');
}

/**
 * Start a run on the customer's server and keep its row, or what the job does instead. On a server the company runs
 * it goes under the server's lease (ADR-199), with whatever is paid for on the way to it: a server held back costs
 * nothing (ADR-200).
 */
async function startAndKeep(job: AutomationJobRow, install: Loaded['install'], nowMs: number, begin: () => Promise<Begun>): Promise<KeptRun> {
  const kept = await startFenced<KeptRun>({ orgId: job.org_id, connectionId: install.connection_id, kind: 'run' }, async () => {
    const { request, started } = await begin();
    if (!started.ok) return { answer: { instead: retryOrStop(job, nowMs, 'auto.why.engine', passes(started.error)) }, known: tookNothing(started.error) };
    const row = await keepRunFor(job.org_id, install, started.value.runId, request);
    return isFailure(row) ? { answer: { instead: stop('auto.why.keep') }, known: false } : { answer: row, known: true };
  });
  return isFailure(kept) ? { instead: heldBack(job, nowMs, kept.key) } : kept;
}

// ── the steps ───────────────────────────────────────────────────────────────

/** Start the run of the video on the customer's server, once: its stories or its clips, as the automation makes. */
async function startStep(loaded: Loaded, nowMs: number): Promise<Values> {
  const { job, automation, video, install, plan } = loaded;
  // a run on a file was started by the person, so its job begins where the run is waited on; one that begins here is
  // a video picked from the channel, whose file Google hands over (ADR-215)
  if (job.trigger === 'manual') return startFromGoogle({ job, install, plan }, kitOf(loaded), nowMs);
  if (!automation || !video) return stop('auto.why.settings');
  if (!automation.enabled) return stop('auto.why.off');
  // a person started it by hand meanwhile: it is not made twice
  if (video.run_id !== null) return { step: 'done', last_error: 'auto.why.byHand' };
  // A YouTube video is made from its owner's file, which an automatic run has no one to send (PRD-59, decided 2026-12-20):
  // it stops here, with its reason, until the channel's files come by themselves (ADR-173's second phase). Every
  // automation watches a YouTube account (`chooseSource` in `sources.ts` takes no other), so every job stops.
  if (YOUTUBE_TAKES === 'owner-file') return stop('auto.why.ownerFile');
  if (video.eligibility !== 'eligible') return stop('auto.why.notEligible');
  if (!plan) return stop('auto.why.settings');
  const door = await doorOf(job.org_id, install);
  if (isFailure(door)) return stop(door.key);

  const { choices, destinations } = startOf(plan);
  const request = buildRunRequest({ videoId: video.video_id, facts: { title: video.title, channel: null }, destinations, ...choices });
  // the same key at every try, so a start whose answer was lost is the run it began, not a second one (ADR-202)
  const key = startKey('job', job.id, 'run', video.video_id, choices);
  const kept = await startAndKeep(job, install, nowMs, async () => ({ request, started: await askToStart(door, key, video.video_id, choices) }));
  if (!('id' in kept)) return kept.instead;
  await markWorked(job.org_id, video.video_id, kept.id, at(nowMs));
  await publishLive(job.org_id, 'runs');
  return { step: 'make', run_id: kept.id, attempts: 0, next_at: at(nowMs + WAIT_RUN_MS), last_error: null };
}

/** Wait for the run's stories or clips. */
async function makeStep({ job, install, plan }: Loaded, nowMs: number): Promise<Values> {
  if (!plan) return stop('auto.why.settings');
  const run = await runRow(job.org_id, job.run_id);
  if (!run) return stop('auto.why.runGone');
  const door = await doorOf(job.org_id, install);
  if (isFailure(door)) return stop(door.key);
  const view = await askAboutRun(door, run.engine_run_id);
  if (!view.ok) return retryOrStop(job, nowMs, 'auto.why.engine', passes(view.error));
  await keepStatus(job.org_id, run, view.value);
  if (view.value.status === 'queued' || view.value.status === 'running') return { next_at: at(nowMs + WAIT_RUN_MS) };
  if (view.value.status === 'failed') return stop('auto.why.runFailed');
  // a server older than stories makes clips of a stories run: they are never published as stories
  if (plan.format === 'stories' && view.value.format !== 'stories') return stop('clips.why.bad-format');
  if (plan.format === 'clips' && view.value.format === 'stories') return stop('clips.why.bad-format');
  if (view.value.clips.length === 0) return stop('auto.why.nothingMade');
  // a clips run's words are always written: a stories run's hook lines only when asked for
  const writes = plan.format === 'clips' || plan.stories.hooks;
  return { step: writes ? 'write' : 'schedule', attempts: 0, next_at: at(nowMs), last_error: null };
}

/**
 * Write each clip's hook line and start the burn. A clips run's lines come first when its automation burns them
 * (ADR-152), so its words are written, and its drafts kept, once the burn has ended (`burnStep` comes back here);
 * without hooks, or once burned, its words and drafts go to the clips branch. A run whose every clip had its line
 * drawn in its render (ADR-166) has nothing to burn, and goes on as if burned.
 */
async function writeStep(loaded: Loaded, nowMs: number): Promise<Values> {
  const clips = clipsOf(loaded);
  if (clips && (!clips.settings.hooks || loaded.job.burn_run_id !== null)) return writeClips(clips, kitOf(loaded), nowMs);
  const { job, install } = loaded;
  const source = clips ? 'clips' : (storiesOf(loaded)?.style ?? null);
  if (source === null) return stop('auto.why.settings');
  const run = await runRow(job.org_id, job.run_id);
  if (!run) return stop('auto.why.runGone');
  const door = await doorOf(job.org_id, install);
  if (isFailure(door)) return stop(door.key);
  const view = await askAboutRun(door, run.engine_run_id);
  if (!view.ok) return retryOrStop(job, nowMs, 'auto.why.engine', passes(view.error));
  if (view.value.clips.every((clip) => clip.hooked === true)) {
    return clips ? writeClips(clips, kitOf(loaded), nowMs) : { step: 'schedule', attempts: 0, next_at: at(nowMs), last_error: null };
  }

  // a job's run is burned once, and its lines are a model's: whatever it writes at the next try, it is the same burn
  const key = startKey('job', 'burn', run.id);
  const kept = await startAndKeep(job, install, nowMs, async () => {
    const { lines } = await writeLinesFor(job.org_id, door, run.engine_run_id, view.value.clips, source);
    const request = buildHooksRequest(run.id, lines.map((line) => ({ written: line.hook !== '' })));
    return { request, started: await askToBurn(door, key, run.engine_run_id, lines) };
  });
  if (!('id' in kept)) return kept.instead;
  await publishLive(job.org_id, 'runs');
  return { step: 'burn', burn_run_id: kept.id, attempts: 0, next_at: at(nowMs + WAIT_BURN_MS), last_error: null };
}

/**
 * Wait for the burn; clips whose burn failed still go out, without their lines. A stories run's stories are then set
 * on the timeline; a clips run's words are written next (`writeStep`), so its drafts send what the burn made.
 */
async function burnStep(loaded: Loaded, nowMs: number): Promise<Values> {
  const { job, install } = loaded;
  const next: AutomationStep = clipsOf(loaded) ? 'write' : 'schedule';
  const burn = await runRow(job.org_id, job.burn_run_id);
  if (!burn) return { step: next, next_at: at(nowMs), last_error: 'auto.why.burnFailed' };
  const door = await doorOf(job.org_id, install);
  if (isFailure(door)) return stop(door.key);
  const view = await askAboutRun(door, burn.engine_run_id);
  if (!view.ok) return retryOrStop(job, nowMs, 'auto.why.engine', passes(view.error));
  await keepStatus(job.org_id, burn, view.value);
  if (view.value.status === 'queued' || view.value.status === 'running') return { next_at: at(nowMs + WAIT_BURN_MS) };
  return { step: next, attempts: 0, next_at: at(nowMs), last_error: view.value.status === 'failed' ? 'auto.why.burnFailed' : null };
}

/** Set the stories on the automation's timeline, or leave them as drafts; a clips run's drafts go to the clips branch. */
async function scheduleStep(loaded: Loaded, nowMs: number): Promise<Values> {
  const clips = clipsOf(loaded);
  if (clips) return scheduleClips(clips, kitOf(loaded), nowMs);
  const { job, automation, install } = loaded;
  const settings = storiesOf(loaded);
  if (!settings) return stop('auto.why.settings');
  // a pasted link's stories, and an automation's on drafts, wait for a person in their gallery
  if (settings.publish.mode === 'drafts' || !automation) return { step: 'done', last_error: burnFailedOf(job) };
  const who = automation.rights_by ?? automation.created_by;
  if (!who) return stop('auto.why.noOwner');

  const run = await runRow(job.org_id, job.run_id);
  if (!run) return stop('auto.why.runGone');
  const door = await doorOf(job.org_id, install);
  if (isFailure(door)) return stop(door.key);
  // what goes out is what the gallery shows: the stories with their lines burned in, when the burn succeeded (BUG-48)
  const files = await filesOf(loaded, run);
  const view = await askAboutRun(door, files);
  if (!view.ok) return retryOrStop(job, nowMs, 'auto.why.engine', passes(view.error));
  const going = [...view.value.clips].filter((clip) => fitsStory(clip.seconds)).sort((a, b) => a.n - b.n);
  if (going.length === 0) return stop('auto.why.nothingMade');

  const slots = slotsFor(going.length, settings.publish, automation.last_slot_at, nowMs);
  const last = slots.at(-1) ?? nowMs;
  // a timeline that reaches past what a platform takes waits until its last story fits
  if (last - nowMs > SCHEDULE_WINDOW.maxAheadMs) return { next_at: at(last - SCHEDULE_WINDOW.maxAheadMs + 5 * 60_000) };
  // the timeline moves under the same lease as what goes on it: a server held back leaves both where they were
  const set = await publishFrom<Values>({ orgId: job.org_id, userId: who, connectionId: install.connection_id }, async (publish) => {
    if (!(await holdTimeline(job.org_id, automation, last))) return { next_at: at(nowMs + TIMELINE_BUSY_MS) };
    const failures = await sendAll(publish, job.org_id, settings, { id: run.id, engine_run_id: files }, door, going, slots, nowMs);
    await publishLive(job.org_id, 'runs');
    return { step: 'done', last_error: failures > 0 ? 'auto.why.somePublishFailed' : burnFailedOf(job) };
  });
  return isFailure(set) ? heldBack(job, nowMs, set.key) : set;
}

/**
 * Move the automation's timeline to its new last time, if no other job moved it since it was read: two videos set
 * at once never take the same times.
 */
async function holdTimeline(orgId: string, automation: AutomationRow, lastMs: number): Promise<boolean> {
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin
    .from('automations')
    .update({ last_slot_at: at(lastMs) })
    .eq('org_id', orgId)
    .eq('id', automation.id)
    .eq('updated_at', automation.updated_at)
    .select('id');
  if (error) {
    console.warn(`[automation] the timeline of automation ${automation.id} could not be moved: ${error.code ?? ''} ${error.message}`);
    return false;
  }
  return (data ?? []).length === 1;
}

/** Each story to each story account, at its time; how many could not be set. `run` names the run and its files' engine id. */
async function sendAll(
  publish: Publish,
  orgId: string,
  settings: StoriesSettings,
  run: Pick<WorkflowRunRow, 'id' | 'engine_run_id'>,
  door: Door,
  going: RunView['clips'],
  slots: readonly number[],
  nowMs: number,
): Promise<number> {
  let failures = 0;
  for (const accountId of settings.destinations) {
    const account = await reachAccount(orgId, accountId, nowMs);
    if (isFailure(account)) {
      failures += going.length;
      continue;
    }
    if (!(STORY_PLATFORMS as readonly string[]).includes(account.platform)) continue;
    for (const [index, story] of going.entries()) {
      const delivery: Delivery = {
        runId: run.id,
        when: { mode: 'schedule', at: at(slots[index] ?? nowMs) },
        alone: true,
        facebook: null,
        instagram: null,
        youtube: null,
        tiktok: null,
        snapchat: null,
        x: null,
        pinterest: null,
        vimeo: null,
        covers: { main: null, versions: [], pinterest: null },
        stories: settings.stories,
      };
      const clip = { door, engineRunId: run.engine_run_id, n: story.n, reportedBytes: story.bytes, seconds: story.seconds };
      const outcome = await publish(account, clip, delivery, nowMs);
      if (outcome.status === 'failed') failures += 1;
    }
  }
  return failures;
}

/** A job's step, for a page: a failure is our word, never an engine's or a platform's. */
export function failureOf(job: Pick<AutomationJobRow, 'step' | 'last_error'>): Failure | null {
  return job.step === 'failed' && job.last_error ? fail(job.last_error as MessageKey) : null;
}
