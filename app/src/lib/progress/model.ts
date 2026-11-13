/**
 * ── A run's progress (ADR-098) ───────────────────────────────────────────────
 *
 * A producer (the media service) reports facts: the run's stages in order, the
 * seconds each is expected to take on that server, and how far the running one
 * is. Every report is the whole state, so the newest one is all there is to
 * keep. This module turns what is kept into the one picture every surface
 * draws: how much of the run is done, which stage it is in, how long is left.
 *
 * Three rules make the bar honest:
 *   - it never moves back: a revised plan cannot take the run below the
 *     highest share it has reached (`floor`);
 *   - it moves on its own only for a few seconds after a report, at the pace
 *     the running stage has kept so far, and it never finishes a stage itself;
 *   - when reports stop, it stops, and the picture says the run has gone quiet.
 *
 * Time is the control plane's: `receivedAt` is stamped when a report arrives,
 * and `now` is that same clock as the page heard it (`lib/now.ts`). The
 * producer's clock appears only as durations (`elapsed`).
 *
 * Framework-free and free of zod, so the browser can import it; the boundary
 * schemas are in `schema.ts`.
 */

export const STAGE_STATES = ['pending', 'running', 'done', 'failed', 'skipped'] as const;
export type StageState = (typeof STAGE_STATES)[number];

/** One stage of a run, as its producer last described it. */
export type Stage = {
  /** from the template's own list of stages; a name this build does not know still draws */
  readonly id: string;
  /** seconds this stage is expected to take on this server */
  readonly expected: number;
  readonly state: StageState;
  /** how far a running stage is, 0 to 1; absent when the stage cannot measure itself */
  readonly fraction?: number;
  /** seconds spent in the stage, by the producer's own clock */
  readonly elapsed?: number;
  /** which item of several this stage works on: clip 2 of 3 */
  readonly n?: number;
  readonly of?: number;
};

/** What a producer sends: the whole state of the run's stages, every time. */
export type ProgressReport = {
  /** rises with every report of a run; the newest is the one kept */
  readonly seq: number;
  readonly stages: readonly Stage[];
};

/** What the control plane keeps for a run. */
export type RunProgress = ProgressReport & {
  /** when the report arrived, by the control plane's clock */
  readonly receivedAt: string;
  /** the highest share of the run any report has shown, 0 to 1 */
  readonly floor: number;
};

export type ProgressPhase = 'queued' | 'running' | 'quiet' | 'finished' | 'failed';

/** What to draw for a run at a moment. */
export type ProgressPicture = {
  /** how much of the run is done, 0 to 1 */
  readonly share: number;
  readonly phase: ProgressPhase;
  /** the stage to name: the running one, the failed one, the next one, or the last */
  readonly stage: Stage | null;
  /** that stage's place among the stages that run, from 1; 0 when there is none */
  readonly position: number;
  /** how many stages run (a skipped one does not count) */
  readonly count: number;
  /** null when it cannot be told: before the run starts, after it ends, or while it is quiet */
  readonly secondsLeft: number | null;
};

/** What a run shows of its progress: the bar, or where it stopped. */
export type ProgressView = 'bar' | 'stopped';

/**
 * What a run in this status shows of its progress: the bar while it waits or runs, where it stopped once it
 * failed, and nothing once it succeeded or was cancelled, so its report is not sent to a page at all.
 */
export function progressViewOf(status: string): ProgressView | null {
  if (status === 'queued' || status === 'running') return 'bar';
  return status === 'failed' ? 'stopped' : null;
}

/** How long the bar may move on its own after a report: a little over two of the producer's five-second beats. */
export const LEAD_SECONDS = 12;
/** A running stage that has said nothing for this long has gone quiet. */
export const QUIET_AFTER_SECONDS = 30;

/** A stage is finished by its producer, never by the clock. */
const HOLD = 0.99;
/** A stage that cannot measure itself waits here until it says it is done. */
const BLIND_HOLD = 0.9;
/** A stage's own pace is noise before it has come this far. */
const PACE_FROM = 0.05;
/** How far a measured pace may stray from the plan before it is taken for an error in the plan itself. */
const PACE_MIN = 0.1;
const PACE_MAX = 10;
/** An unfinished run is never drawn whole. */
const ALMOST = 0.999;

const clamp = (n: number, low: number, high: number): number => Math.min(high, Math.max(low, n));
const runs = (stage: Stage): boolean => stage.state !== 'skipped';

function isFinished(stages: readonly Stage[]): boolean {
  return stages.length > 0 && stages.every((stage) => stage.state === 'done' || stage.state === 'skipped');
}

/** The share done when each unfinished stage is taken as far as `fractionOf` says. */
function shareOf(stages: readonly Stage[], fractionOf: (stage: Stage) => number): number {
  let whole = 0;
  let done = 0;
  for (const stage of stages) {
    if (!runs(stage)) continue;
    whole += stage.expected;
    if (stage.state === 'done') done += stage.expected;
    else if (stage.state !== 'pending') done += stage.expected * clamp(fractionOf(stage), 0, 1);
  }
  return whole > 0 ? clamp(done / whole, 0, 1) : 0;
}

/** How much of the run a report says is done, weighed by expected seconds. No clock is read. */
export function reportedShare(stages: readonly Stage[]): number {
  return isFinished(stages) ? 1 : shareOf(stages, (stage) => stage.fraction ?? 0);
}

/**
 * Fold a report into what is kept. A report that is not newer (a repeat, or one
 * that arrived late) changes nothing and the same object comes back, so a
 * caller can tell there is nothing to store.
 */
export function keepProgress(previous: RunProgress | null, report: ProgressReport, receivedAt: string): RunProgress {
  if (previous && report.seq <= previous.seq) return previous;
  return {
    seq: report.seq,
    stages: report.stages,
    receivedAt,
    floor: Math.max(previous?.floor ?? 0, reportedShare(report.stages)),
  };
}

/** Where a running stage is `sinceReport` seconds after it last spoke, and how it is doing against its plan. */
function liveStage(stage: Stage, sinceReport: number): { fraction: number; pace: number } {
  const lead = Math.min(sinceReport, LEAD_SECONDS);
  if (stage.expected <= 0) return { fraction: stage.fraction ?? 0, pace: 1 };
  if (stage.fraction === undefined) {
    return { fraction: Math.min(BLIND_HOLD, ((stage.elapsed ?? 0) + lead) / stage.expected), pace: 1 };
  }
  const measured = stage.fraction >= PACE_FROM && stage.elapsed !== undefined;
  const pace = measured ? clamp((stage.elapsed ?? 0) / (stage.fraction * stage.expected), PACE_MIN, PACE_MAX) : 1;
  const moved = Math.min(HOLD, stage.fraction + lead / (stage.expected * pace));
  return { fraction: Math.max(stage.fraction, moved), pace };
}

/** The picture of a run at `nowMs`, a reading of the control plane's clock. */
export function drawProgress(progress: RunProgress, nowMs: number): ProgressPicture {
  const { stages, floor } = progress;
  const counted = stages.filter(runs);
  const place = (stage: Stage | undefined): Pick<ProgressPicture, 'stage' | 'position' | 'count'> => ({
    stage: stage ?? null,
    position: stage ? counted.indexOf(stage) + 1 : 0,
    count: counted.length,
  });
  const still = (share: number, phase: ProgressPhase, stage: Stage | undefined): ProgressPicture => ({
    share,
    phase,
    secondsLeft: null,
    ...place(stage),
  });

  if (isFinished(stages)) return still(1, 'finished', counted.at(-1));
  const failed = counted.find((stage) => stage.state === 'failed');
  if (failed) return still(Math.max(floor, reportedShare(stages)), 'failed', failed);
  const running = counted.find((stage) => stage.state === 'running');
  const next = counted.find((stage) => stage.state === 'pending');
  // waiting its turn only while nothing has begun
  if (!running && counted.every((stage) => stage.state === 'pending')) return still(Math.min(ALMOST, floor), 'queued', next);

  const received = Date.parse(progress.receivedAt);
  // a time of receipt that cannot be read is taken as now: the report is drawn as it stands
  const sinceReport = Number.isFinite(received) ? Math.max(0, (nowMs - received) / 1000) : 0;
  const quiet = sinceReport > QUIET_AFTER_SECONDS;
  const ahead = counted.reduce((sum, stage) => (stage.state === 'pending' ? sum + stage.expected : sum), 0);
  // With no stage running the run is between two: one has ended, and the next has not been said to begin.
  // It is still running, and is drawn as the report stands.
  const live = running ? liveStage(running, sinceReport) : null;
  const share = running && live ? shareOf(stages, (stage) => (stage === running ? live.fraction : (stage.fraction ?? 0))) : reportedShare(stages);
  const ofRunning = running && live ? (1 - live.fraction) * running.expected * live.pace : 0;
  return {
    share: Math.min(ALMOST, Math.max(floor, share)),
    phase: quiet ? 'quiet' : 'running',
    secondsLeft: quiet ? null : ofRunning + ahead,
    ...place(running ?? next),
  };
}
