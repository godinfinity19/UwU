import 'server-only';

import { isFailure, type Failure } from '@/lib/action-result';
import type { EngineError } from '@/lib/engines/port';
import { publishLive } from '@/lib/live/publish';
import type { MessageKey } from '@/lib/messages';
import { readCappedBytes } from '@/lib/net/capped-body';
import { listAccounts, reachAccount } from '@/lib/publishing/accounts';
import { SCHEDULE_WINDOW } from '@/lib/publishing/options/limits';
import { publishTo, type Delivery } from '@/lib/publishing/publisher';
import { askAboutRun, askForClip, type Door, type RunView } from '@/lib/templates/content-repost/engine';
import { readRunRequest } from '@/lib/templates/content-repost/request';
import type { AutomationJobRow, AutomationRow, PublishingPlatform, WorkflowRunRow } from '@/types/db';

import { keepDrafts, listDrafts, settleDraft, type ClipDraft, type DraftToKeep } from './clip-drafts';
import { writeClipsFor } from './clip-words';
import { composeClip } from './compose-clip';
import { slotsFor, type ClipsSettings } from './settings';

/**
 * ── The clips branch of the pipeline (ADR-143) ───────────────────────────────
 *
 * Two steps of the conductor for a clips run, whoever started it. `write`: each clip's words for the platforms its
 * clips go to (the writer with no page open, `clip-words.ts`), composed into each clip's publish request
 * (`compose-clip.ts`), every clip kept as a draft. `schedule`, for an automation on a timeline only: the drafts that
 * may go alone (every platform's words the writer's, nothing sensitive) go out on the automation's timeline through
 * `publishTo`, each then marked sent; the rest wait for a person. A pasted link's job ends at its drafts. The
 * conductor hands in what it shares with the stories branch (`StepKit`), so the two read the same rules.
 */

export type StepValues = Partial<Pick<AutomationJobRow, 'step' | 'run_id' | 'burn_run_id' | 'attempts' | 'next_at' | 'last_error'>>;
export type RunRowOf = Pick<WorkflowRunRow, 'id' | 'engine_run_id' | 'status' | 'request'>;

export type StepKit = {
  readonly stop: (key: MessageKey) => StepValues;
  readonly retryOrStop: (job: AutomationJobRow, nowMs: number, key: MessageKey, passing: boolean) => StepValues;
  readonly passes: (error: EngineError) => boolean;
  readonly runRow: (orgId: string, runId: string | null) => Promise<RunRowOf | null>;
  readonly door: () => Promise<Door | Failure>;
  readonly holdTimeline: (orgId: string, automation: AutomationRow, lastMs: number) => Promise<boolean>;
  /** the engine's id for the run whose files go out: its newest burn of hook lines that succeeded, or the run itself */
  readonly filesOf: (run: RunRowOf) => Promise<string>;
};

export type ClipsJob = {
  readonly job: AutomationJobRow;
  readonly automation: AutomationRow | null;
  readonly settings: ClipsSettings;
};

/** The largest poster read for a Pin's cover. */
const POSTER_MAX_BYTES = 2 * 1024 * 1024;
const TIMELINE_BUSY_MS = 60_000;
const at = (ms: number): string => new Date(ms).toISOString();

/** A run, its door, the engine's id for the files read, and what the engine says of them now. */
type Seen = { readonly run: RunRowOf; readonly door: Door; readonly files: string; readonly view: RunView };

/**
 * The run, its door and what the engine says of it now; a value of the step when one of them cannot be had. With
 * `files`, what is read is the run whose files go out: its newest burn of hook lines (ADR-152), so a clip sent is the
 * clip the gallery shows (BUG-48).
 */
async function seeRun(clips: ClipsJob, kit: StepKit, nowMs: number, files = false): Promise<Seen | StepValues> {
  const run = await kit.runRow(clips.job.org_id, clips.job.run_id);
  if (!run) return kit.stop('auto.why.runGone');
  const door = await kit.door();
  if (isFailure(door)) return kit.stop(door.key);
  const read = files ? await kit.filesOf(run) : run.engine_run_id;
  const view = await askAboutRun(door, read);
  if (!view.ok) return kit.retryOrStop(clips.job, nowMs, 'auto.why.engine', kit.passes(view.error));
  return { run, door, files: read, view: view.value };
}

const isSeen = (value: Seen | StepValues): value is Seen => 'view' in value;

/** The destination accounts that are still connected, each with its platform. */
async function destinationsOf(orgId: string, ids: readonly string[]): Promise<{ id: string; platform: PublishingPlatform }[] | Failure> {
  const accounts = await listAccounts(orgId);
  if (isFailure(accounts)) return accounts;
  return ids.flatMap((id) => {
    const account = accounts.find((candidate) => candidate.id === id && candidate.status === 'connected');
    return account ? [{ id: account.id, platform: account.platform }] : [];
  });
}

/** Each clip's words written and composed, every clip kept as a draft; a timeline then sends those that may go alone. */
export async function writeClips(clips: ClipsJob, kit: StepKit, nowMs: number): Promise<StepValues> {
  const seen = await seeRun(clips, kit, nowMs);
  if (!isSeen(seen)) return seen;
  const { run, door, view } = seen;
  const accounts = await destinationsOf(clips.job.org_id, clips.settings.destinations);
  if (isFailure(accounts)) return kit.retryOrStop(clips.job, nowMs, 'auto.why.unexpected', true);
  if (accounts.length === 0) return kit.stop('auto.why.noDestination');

  const platforms = [...new Set(accounts.map((account) => account.platform))];
  const { byClip } = await writeClipsFor(clips.job.org_id, door, run.engine_run_id, view.clips, platforms);
  const title = readRunRequest(run.request)?.title ?? '';
  const drafts: DraftToKeep[] = [];
  for (const made of [...view.clips].sort((a, b) => a.n - b.n)) {
    const written = byClip.get(made.n) ?? null;
    const composed = composeClip({ runId: run.id, clip: made.n, accounts, written, plain: { title }, choices: clips.settings, when: { mode: 'now' } });
    if (composed.request.accountIds.length === 0) continue;
    drafts.push({ clip: made.n, request: composed.request, written: composed.written, sensitive: written?.sensitive ?? [] });
  }
  const kept = await keepDrafts(clips.job.org_id, run.id, clips.job.id, drafts);
  if (isFailure(kept)) return kit.retryOrStop(clips.job, nowMs, 'auto.why.keep', true);
  await publishLive(clips.job.org_id, 'runs');
  const onTimeline = clips.job.trigger === 'loop' && clips.settings.publish.mode === 'timeline';
  // a failed burn is still the job's to say once its drafts are kept: they go out without their lines
  const burnFailed = clips.job.last_error === 'auto.why.burnFailed' ? clips.job.last_error : null;
  return { step: onTimeline ? 'schedule' : 'done', attempts: 0, next_at: at(nowMs), last_error: drafts.length === 0 ? 'auto.why.nothingMade' : burnFailed };
}

const mayGoAlone = (draft: ClipDraft): draft is ClipDraft & { request: NonNullable<ClipDraft['request']> } =>
  draft.status === 'ready' && draft.request !== null && draft.written && draft.sensitive.length === 0;

/** The drafts that may go alone, on the automation's timeline; the rest wait for a person. */
export async function scheduleClips(clips: ClipsJob, kit: StepKit, nowMs: number): Promise<StepValues> {
  const { job, automation, settings } = clips;
  if (!automation || settings.publish.mode !== 'timeline') return { step: 'done', last_error: job.last_error };
  const who = automation.rights_by ?? automation.created_by;
  if (!who) return kit.stop('auto.why.noOwner');
  const seen = await seeRun(clips, kit, nowMs, true);
  if (!isSeen(seen)) return seen;
  const drafts = await listDrafts(job.org_id, seen.run.id);
  if (isFailure(drafts)) return kit.retryOrStop(job, nowMs, 'auto.why.unexpected', true);
  const going = drafts.filter(mayGoAlone);
  if (going.length === 0) return { step: 'done', last_error: drafts.length > 0 ? 'auto.why.waitsForYou' : job.last_error };

  const slots = slotsFor(going.length, settings.publish, automation.last_slot_at, nowMs);
  const last = slots.at(-1) ?? nowMs;
  // a timeline that reaches past what a platform takes waits until its last clip fits
  if (last - nowMs > SCHEDULE_WINDOW.maxAheadMs) return { next_at: at(last - SCHEDULE_WINDOW.maxAheadMs + 5 * 60_000) };
  if (!(await kit.holdTimeline(job.org_id, automation, last))) return { next_at: at(nowMs + TIMELINE_BUSY_MS) };

  let failures = 0;
  for (const [index, draft] of going.entries()) {
    const facts = seen.view.clips.find((made) => made.n === draft.clip);
    if (!facts) continue;
    const poster = draft.request.pinterest ? await posterOf(seen.door, seen.files, draft.clip) : null;
    const { runId, when: _when, accountIds, clip: _clip, stories: _stories, ...platforms } = draft.request;
    const delivery: Delivery = {
      runId,
      when: { mode: 'schedule', at: at(slots[index] ?? nowMs) },
      // the timeline sends this clip: nobody chose this publication
      alone: true,
      ...platforms,
      stories: null,
      covers: { main: null, versions: [], pinterest: poster },
    };
    const clip = { door: seen.door, engineRunId: seen.files, n: draft.clip, reportedBytes: facts.bytes, seconds: facts.seconds };
    for (const accountId of accountIds) {
      const account = await reachAccount(job.org_id, accountId, nowMs);
      const outcome = isFailure(account) ? null : await publishTo({ orgId: job.org_id, userId: who }, account, clip, delivery, nowMs);
      if (!outcome || outcome.status === 'failed') failures += 1;
    }
    await settleDraft(job.org_id, draft.id, 'sent', at(nowMs));
  }
  await publishLive(job.org_id, 'runs');
  const waiting = drafts.length > going.length;
  return { step: 'done', last_error: failures > 0 ? 'auto.why.somePublishFailed' : waiting ? 'auto.why.waitsForYou' : job.last_error };
}

/** A clip's own poster, the cover a Pin is refused without until the cinematic cover is built; null when it cannot be read. */
async function posterOf(door: Door, engineRunId: string, n: number): Promise<Uint8Array | null> {
  const file = await askForClip(door, engineRunId, `clip-${n}.jpg`);
  if (!file.ok) return null;
  const bytes = await readCappedBytes({ headers: new Headers(), body: file.value.body }, POSTER_MAX_BYTES);
  return bytes === null || bytes.byteLength === 0 ? null : bytes;
}
