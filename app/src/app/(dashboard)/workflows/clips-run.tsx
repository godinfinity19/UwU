'use client';

import type { Failure } from '@/lib/action-result';
import { cn } from '@/lib/cn';
import type { MessageKey } from '@/lib/messages';
import { useT } from '@/lib/prefs';
import { drawProgress, progressViewOf, type RunProgress, type StageState } from '@/lib/progress/model';
import { stoppedWords } from '@/lib/progress/words';
import { useSteadyId } from '@/lib/steady-id';
import { isClipNumber } from '@/lib/templates/content-repost/limits';
import { failureOf } from '@/lib/templates/content-repost/plain-words';
import type { RunFormat } from '@/lib/templates/content-repost/stories';
import type { RunStatus } from '@/lib/workspace/types';
import { RunProgressBar } from '@/components/runs/RunProgress';
import { Button } from '@/components/ui/Button';
import { Icon, type IconName } from '@/components/ui/Icon';
import { StatusPill, type Tone } from '@/components/ui/Pill';

import { ClipCard, LeftOut, SEPARATOR } from './clip-card';
import type { ClipsRunView, HooksView } from './clips-actions';
import { HookLines } from './clips-hooks';
import { curedBySetUp, galleryOf, plainWords, stageNamed, type Clip, type ClipsRead, type DroppedClip } from './clips-model';
import { useRunPublishing } from './clips-publish';
import { SetUpControl } from './clips-set-up';
import { PublishStories } from './clips-stories';
import { undrawn } from './hooks-model';

/**
 * ── What one run of clips made, and how it went ──────────────────────────────
 *
 * The parts of a video's details (ADR-113, redrawn on 2026-11-18, ADR-122): the clips a run made as a gallery of
 * cards at the clip's own shape, each with its still (or the cover chosen for it), a look at it in place under a
 * pointer, its length, what its checks found, where it went (its platforms' logos and one check, ADR-148), "Publish"
 * and its file; a clip the run left out keeps its place in the gallery and says why; and the run's stages, each with
 * how it stands.
 */

/**
 * The clips a run made, as its server last said: "asking" until it first answers; its bar while it waits or
 * works; where it stopped once it failed; its clips once it made them. A read that fails keeps the last answer
 * on screen and says why under it.
 */
export function RunOutcome({
  runId,
  name,
  status,
  known,
  progress,
  reading,
  onAgain,
  onSetUp,
  waitingFile = false,
}: {
  runId: string;
  name: string;
  status: RunStatus;
  known: ClipsRead;
  progress: RunProgress | null;
  reading: boolean;
  onAgain: () => void;
  onSetUp: () => void;
  /** the run waits for its video's file: its bar and its waiting line say so */
  waitingFile?: boolean;
}) {
  const t = useT();
  const { view, failure } = known;
  const refused = failure ? <ReadFailure failure={failure} reading={reading} onAgain={onAgain} onSetUp={onSetUp} /> : null;
  // a run a person stopped has nothing to show and nothing to read again: no bar, and no alarm
  if (status === 'cancelled' || view?.status === 'cancelled') {
    return (
      <p role="status" className="text-body text-ink-700">
        {t('clips.run.cancelled')}
      </p>
    );
  }
  if (!view) {
    if (refused) return refused;
    if (progress && progressViewOf(status) === 'bar') return <RunProgressBar progress={progress} name={name} waitingFile={waitingFile} />;
    return (
      <p role="status" className="text-body text-ink-600">
        {t('clips.run.reading')}
      </p>
    );
  }
  return (
    <div className="flex flex-col gap-4">
      {view.status === 'succeeded' ? (
        // a clip left out keeps its place in the gallery, so it is not listed again under it
        <ClipsMade runId={runId} clips={view.clips} dropped={view.dropped} format={view.format} madeAsAsked={view.madeAsAsked} hooks={view.hooks} reload={onAgain} />
      ) : view.status === 'failed' ? (
        <ClipsStopped view={view} progress={progress} />
      ) : progress ? (
        <RunProgressBar progress={progress} name={name} waitingFile={waitingFile} />
      ) : (
        <p className="text-body text-ink-600">
          {t(waitingFile ? 'runs.progress.waitingFile' : view.status === 'queued' ? 'runs.progress.queued' : 'clips.run.starting')}
        </p>
      )}
      {view.status !== 'succeeded' && view.dropped.length > 0 ? <ClipsDropped dropped={view.dropped} /> : null}
      {refused}
    </div>
  );
}

/**
 * Why the run could not be read, and "Try again". Where the engine no longer takes the run key, the control
 * that sets clips up again is offered right there too (`SetUpControl`): reading again alone would not help.
 */
function ReadFailure({ failure, reading, onAgain, onSetUp }: { failure: Failure; reading: boolean; onAgain: () => void; onSetUp: () => void }) {
  const t = useT();
  return (
    <div className="flex flex-col items-start gap-2">
      <div role="alert" className="flex w-full flex-wrap items-center gap-2">
        <p className="min-w-0 flex-1 text-body text-critical-ink">{t(failure.key, failure.params)}</p>
        {/* `aria-disabled`, not `disabled`: a button that disables itself under the finger drops focus to the page */}
        <Button size="sm" variant="paper" icon="refresh" aria-disabled={reading || undefined} onClick={onAgain}>
          {t('action.retry')}
        </Button>
      </div>
      {curedBySetUp(failure) ? <SetUpControl again onSetUp={onSetUp} /> : null}
    </div>
  );
}

/** Where a failed run stopped, from its last report (`lib/progress/words.ts`), and why, in plain words. */
function ClipsStopped({ view, progress }: { view: ClipsRunView; progress: RunProgress | null }) {
  const t = useT();
  const { stage, word } = failureOf(view.error);
  const reported = progress ? stoppedWords(t, drawProgress(progress, Date.parse(progress.receivedAt))) : [];
  const named = stage ? stageNamed(t, stage) : null;
  const where = reported.length > 0 ? reported : named ? [named] : [];
  return (
    <div className="flex flex-col gap-1">
      {where.length > 0 ? <p className="text-xs text-ink-600">{where.join(SEPARATOR)}</p> : null}
      <p className="flex items-start gap-1.5 text-body text-critical-ink">
        <Icon name="x-circle" size={14} className="mt-[3px] shrink-0" />
        {word ? plainWords(t, word) : t('clips.why.unexpected')}
      </p>
    </div>
  );
}

/** A clip the run made, or one it left out, in the order the run numbered them. */
type Slot = { readonly n: number; readonly clip: Clip | null; readonly dropped: DroppedClip | null };

/**
 * What a run made, as a gallery, with "Add the hooks" above it (ADR-152). A stories run's (StoryX) are stories: named
 * so, published as stories alone, and all of them on one timeline from the button above them; a stories run whose
 * server, older than stories, made clips says so, and offers none of them to publish or to burn a line into.
 */
function ClipsMade({
  runId,
  clips,
  dropped,
  format,
  madeAsAsked,
  hooks,
  reload,
}: {
  runId: string;
  clips: readonly Clip[];
  dropped: readonly DroppedClip[];
  format: RunFormat;
  madeAsAsked: boolean;
  /** the run's newest burn of its hook lines (ADR-141 #3, ADR-152): its files are the ones shown once it succeeded */
  hooks: HooksView | null;
  /** read the run again: a burn at work is followed this way */
  reload: () => void;
}) {
  const t = useT();
  const countId = useSteadyId();
  const publishing = useRunPublishing(runId);
  // named by what the server made: a server older than stories makes clips of a stories run (BUG-43)
  const { stories, publishable, cameAsClips } = galleryOf(format, madeAsAsked);
  const version = hooks?.shown ?? null;
  // the clips route serves clip-1 to clip-9; a number outside them has no file to show
  const shown = clips.filter((clip) => isClipNumber(clip.n));
  const toHook = undrawn(shown);
  if (shown.length === 0 && dropped.length === 0) return <p className="text-body text-ink-600">{t('clips.run.none')}</p>;
  const slots: Slot[] = [...shown.map((clip) => ({ n: clip.n, clip, dropped: null })), ...dropped.map((left) => ({ n: left.n, clip: null, dropped: left }))].sort(
    (a, b) => a.n - b.n,
  );
  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <p id={countId} className="eyebrow">
          {shown.length === 0 ? t('clips.run.none') : t(stories ? 'clips.run.storyCount' : 'clips.run.count', { n: shown.length })}
        </p>
        {publishable && shown.length > 0 ? (
          <div className="flex flex-wrap items-center justify-end gap-2">
            {/* a clip whose workflow drew its hook in the render is offered no second line (ADR-166) */}
            {toHook.length === 0 ? null : <HookLines runId={runId} noun={stories ? 'story' : 'clip'} made={toHook} hooks={hooks} reload={reload} />}
            {stories ? <PublishStories runId={runId} clips={shown} publishing={publishing} version={version} /> : null}
          </div>
        ) : null}
      </div>
      {cameAsClips ? (
        <p className="sheet-note mt-2 flex items-start gap-2 px-3.5 py-3 text-body text-ink-700">
          <Icon name="info" size={14} className="mt-[3px] shrink-0 text-ink-500" />
          {t('clips.story.asClips')}
        </p>
      ) : null}
      <ul aria-labelledby={countId} className="mt-2 grid grid-cols-[repeat(auto-fill,minmax(12.5rem,1fr))] gap-3">
        {slots.map((slot) =>
          slot.clip ? (
            <ClipCard
              key={`clip-${slot.n}`}
              runId={runId}
              clip={slot.clip}
              publishing={publishing}
              story={stories}
              publishable={publishable}
              total={shown.length}
              version={version}
            />
          ) : slot.dropped ? (
            <LeftOut key={`left-${slot.n}`} clip={slot.dropped} />
          ) : null,
        )}
      </ul>
    </div>
  );
}

/** The clips a run left out: which, at which stage, and why, in plain words. */
export function ClipsDropped({ dropped }: { dropped: readonly DroppedClip[] }) {
  const t = useT();
  const titleId = useSteadyId();
  return (
    <div>
      <p id={titleId} className="eyebrow">
        {t('clips.run.dropped')}
      </p>
      <ul aria-labelledby={titleId} className="mt-1 flex flex-col gap-1">
        {dropped.map((clip) => {
          const parts = [
            t('clips.clip.title', { n: clip.n }),
            clip.stage ? stageNamed(t, clip.stage) : null,
            clip.why ? plainWords(t, clip.why) : null,
          ].filter((part): part is string => part !== null);
          return (
            <li key={clip.n} className="text-xs text-ink-600">
              {parts.join(SEPARATOR)}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/* ── a run's stages ─────────────────────────────────────────────────────── */

const STEP_LOOK: Record<StageState, { readonly icon: IconName; readonly words: MessageKey; readonly tone: Tone }> = {
  done: { icon: 'check', words: 'clips.step.done', tone: 'ok' },
  running: { icon: 'spinner', words: 'clips.step.running', tone: 'info' },
  failed: { icon: 'x-circle', words: 'clips.step.failed', tone: 'bad' },
  pending: { icon: 'clock', words: 'clips.step.pending', tone: 'muted' },
  skipped: { icon: 'minus', words: 'clips.step.skipped', tone: 'neutral' },
};

/**
 * Each stage's mark beside its number, and publishing's after them. A `Map`, since a stage's id can come from the
 * engine's report: an object's index would read its prototype for an id such as `constructor` (BUG-6). A stage this
 * does not know keeps its number alone.
 */
const STAGE_ICON = new Map<string, IconName>([
  ['fetch-info', 'search'],
  ['receive', 'upload'],
  ['hear', 'volume'],
  ['pick', 'sparkles'],
  ['fetch', 'download'],
  ['words', 'captions'],
  ['frame', 'user'],
  ['render', 'film'],
  ['inspect', 'gauge'],
  ['store', 'save'],
  ['burn', 'wand'],
  ['publish', 'send'],
]);

/**
 * Stages as a row of numbered steps, which wraps on a narrow screen, each with its mark. With `steps` carrying
 * states, each says how it stands, in a badge under its name (never by colour alone); without, it is the order a run
 * goes in. `last` is one more step after the run's own: publishing, which happens when the person chooses. On a page
 * the steps are panes of glass on a band of glass; in a window they are blocks of the sheet (`surface`).
 */
export function ClipsSteps({
  steps,
  last,
  label,
  surface = 'glass',
}: {
  steps: readonly { id: string; state?: StageState }[];
  last?: string;
  label: string;
  surface?: 'glass' | 'sheet';
}) {
  const t = useT();
  const all: { id: string; name: string; state?: StageState }[] = [
    ...steps.map((step) => ({ id: step.id, name: stageNamed(t, step.id) ?? step.id, state: step.state })),
    ...(last ? [{ id: 'publish', name: last }] : []),
  ];
  return (
    <ol aria-label={label} className="grid grid-cols-[repeat(auto-fit,minmax(8.5rem,1fr))] gap-2">
      {all.map((step, i) => {
        const look = step.state ? STEP_LOOK[step.state] : null;
        const icon = STAGE_ICON.get(step.id);
        return (
          <li key={step.id} className={cn('flex min-w-0 flex-col items-start gap-1.5 p-3', surface === 'sheet' ? 'sheet-tile' : 'glass-tile rounded-in')}>
            <span className="flex w-full items-center justify-between gap-2">
              <span className="ltr-num tnum font-mono text-mono-lg text-ink-600">{String(i + 1).padStart(2, '0')}</span>
              {icon ? (
                <span aria-hidden className="grid size-7 shrink-0 place-items-center rounded-full bg-white text-ink-700 ring-1 ring-inset ring-ink-150">
                  <Icon name={icon} size={13} />
                </span>
              ) : null}
            </span>
            <span className="text-sm font-medium text-ink-900">{step.name}</span>
            {look ? (
              <StatusPill tone={look.tone} icon={look.icon} live={step.state === 'running'}>
                {t(look.words)}
              </StatusPill>
            ) : null}
          </li>
        );
      })}
    </ol>
  );
}
