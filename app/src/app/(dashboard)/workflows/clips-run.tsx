'use client';

import { useId, useState } from 'react';

import type { Failure } from '@/lib/action-result';
import { cn } from '@/lib/cn';
import { fileSize, lengthInWords } from '@/lib/format';
import type { MessageKey } from '@/lib/messages';
import { useLocale, useT } from '@/lib/prefs';
import { drawProgress, progressViewOf, type RunProgress, type StageState } from '@/lib/progress/model';
import { stoppedWords } from '@/lib/progress/words';
import type { RunStatus } from '@/lib/workspace/types';
import { RunProgressBar } from '@/components/runs/RunProgress';
import { Button } from '@/components/ui/Button';
import { Icon, type IconName } from '@/components/ui/Icon';
import { Modal } from '@/components/ui/Modal';

import type { ClipsRunView } from './clips-actions';
import {
  curedBySetUp,
  failureOf,
  isClipNumber,
  plainWords,
  stageNamed,
  type Clip,
  type ClipFiles,
  type ClipsRead,
  type DroppedClip,
} from './clips-model';
import { ClipPublishing, useRunPublishing } from './clips-publish';
import { SetUpControl } from './clips-set-up';
import { useClipsSource } from './clips-source';

/**
 * ── What one run of clips made, and how it went ──────────────────────────────
 *
 * The parts of a video's details (ADR-113, the owner's Miro board, frame 03):
 * the clips a run made, each with its still, its length and size, what its
 * checks found, "Watch" (its small copy, in a window over the details),
 * "Download" (the clip itself) and where it was published; the clips it left
 * out and why; and its stages, each with how it stands.
 */

const SEPARATOR = ' · ';

/**
 * A link that reads as a quiet button, as "Open in n8n" does on the Engines page: a clip's files open in the
 * browser itself, never through the page's router, so they are anchors and not `ButtonLink`s.
 */
const FILE_LINK =
  'inline-flex h-[30px] items-center gap-1.5 rounded-full px-2.5 text-sm font-medium text-ink-600 transition-colors duration-150 ease-brand hover:text-ink-900';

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
}: {
  runId: string;
  name: string;
  status: RunStatus;
  known: ClipsRead;
  progress: RunProgress | null;
  reading: boolean;
  onAgain: () => void;
  onSetUp: () => void;
}) {
  const t = useT();
  const { view, failure } = known;
  const refused = failure ? <ReadFailure failure={failure} reading={reading} onAgain={onAgain} onSetUp={onSetUp} /> : null;
  if (!view) {
    if (refused) return refused;
    if (progress && progressViewOf(status) === 'bar') return <RunProgressBar progress={progress} name={name} />;
    return (
      <p role="status" className="text-body text-ink-600">
        {t('clips.run.reading')}
      </p>
    );
  }
  return (
    <div className="flex flex-col gap-4">
      {view.status === 'succeeded' ? (
        <ClipsMade runId={runId} clips={view.clips} />
      ) : view.status === 'failed' ? (
        <ClipsStopped view={view} progress={progress} />
      ) : progress ? (
        <RunProgressBar progress={progress} name={name} />
      ) : (
        <p className="text-body text-ink-600">{view.status === 'queued' ? t('runs.progress.queued') : t('clips.run.starting')}</p>
      )}
      {view.dropped.length > 0 ? <ClipsDropped dropped={view.dropped} /> : null}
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
        <Button size="sm" icon="refresh" aria-disabled={reading || undefined} onClick={onAgain}>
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

function ClipsMade({ runId, clips }: { runId: string; clips: readonly Clip[] }) {
  const t = useT();
  const countId = useId();
  const publishing = useRunPublishing(runId);
  // the clips route serves clip-1 to clip-9; a number outside them has no file to show
  const shown = clips.filter((clip) => isClipNumber(clip.n));
  if (shown.length === 0) return <p className="text-body text-ink-600">{t('clips.run.none')}</p>;
  return (
    <div>
      <p id={countId} className="eyebrow">
        {t('clips.run.count', { n: shown.length })}
      </p>
      <ul aria-labelledby={countId} className="mt-2 flex flex-col gap-2">
        {shown.map((clip) => (
          <ClipRow key={clip.n} runId={runId} clip={clip} publishing={publishing} />
        ))}
      </ul>
    </div>
  );
}

/**
 * One finished clip, as a row: its still, its length and size in words, what its checks found, its two files,
 * and where it was published. "Watch" plays the clip's small copy in a window over the details (`ClipPlayer`);
 * a clip of a run that kept none opens the clip itself in a new tab, as every clip did before small copies.
 */
function ClipRow({ runId, clip, publishing }: { runId: string; clip: Clip; publishing: ReturnType<typeof useRunPublishing> }) {
  const t = useT();
  const locale = useLocale();
  const { files } = useClipsSource();
  const [playing, setPlaying] = useState(false);
  const file = files(runId, clip.n);
  const facts = [clip.seconds === null ? null : lengthInWords(clip.seconds, locale), fileSize(clip.bytes, locale)].filter(
    (part): part is string => part !== null,
  );
  const which = t('clips.clip.which', { n: clip.n });
  return (
    <li className="glass-tile flex flex-wrap items-start gap-x-4 gap-y-3 rounded-in p-3">
      {/* eslint-disable-next-line @next/next/no-img-element -- reason: a still served as it is by the clips route; `/_next/image` returns the original file on Workers */}
      <img
        src={file.poster}
        alt={t('clips.clip.still', { n: clip.n })}
        width={540}
        height={960}
        loading="lazy"
        decoding="async"
        className="aspect-[9/16] h-auto w-16 shrink-0 rounded-lg border border-ink-150 bg-ink-50 object-cover"
      />
      <div className="min-w-[min(100%,12rem)] flex-1">
        <p className="text-body font-semibold text-ink-900">{t('clips.clip.title', { n: clip.n })}</p>
        <p className="text-xs text-ink-600">{facts.join(SEPARATOR)}</p>
        {clip.checks.length === 0 ? (
          <p className="mt-1 flex items-start gap-1.5 text-xs text-ink-600">
            <Icon name="check" size={12} className="mt-[2px] shrink-0" />
            {t('clips.clip.checked')}
          </p>
        ) : (
          <ul className="mt-1 flex flex-col gap-1">
            {clip.checks.map((check) => (
              <li key={check} className="flex items-start gap-1.5 text-xs text-warning-ink">
                <Icon name="alert" size={12} className="mt-[2px] shrink-0" />
                {plainWords(t, check)}
              </li>
            ))}
          </ul>
        )}
        <div className="-ms-2.5 mt-1 flex flex-wrap items-center gap-x-1">
          {clip.preview ? (
            // the window is the busy state: the button that opens it never disables itself
            <button type="button" onClick={() => setPlaying(true)} className={FILE_LINK}>
              <Icon name="play" size={12} />
              {t('clips.clip.watch')}
              <span className="sr-only"> {which}</span>
            </button>
          ) : (
            <a href={file.watch} target="_blank" rel="noopener noreferrer" className={FILE_LINK}>
              <Icon name="play" size={12} />
              {t('clips.clip.watch')}
              <span className="sr-only">
                {' '}
                {which} {t('clips.clip.newTab')}
              </span>
            </a>
          )}
          <DownloadLink file={file} n={clip.n} />
        </div>
      </div>
      <div className="min-w-[min(100%,12rem)] sm:max-w-[16rem]">
        <ClipPublishing runId={runId} n={clip.n} seconds={clip.seconds} preview={clip.preview ? file.preview : null} publishing={publishing} />
      </div>
      {clip.preview ? <ClipPlayer open={playing} onClose={() => setPlaying(false)} n={clip.n} file={file} /> : null}
    </li>
  );
}

/** The clip itself, saved as a file: the full-quality one, which is also the one that is published. */
function DownloadLink({ file, n }: { file: ClipFiles; n: number }) {
  const t = useT();
  return (
    <a href={file.download} download={`clip-${n}.mp4`} className={FILE_LINK}>
      <Icon name="download" size={13} />
      {t('clips.clip.download')}
      <span className="sr-only"> {t('clips.clip.which', { n })}</span>
    </a>
  );
}

/**
 * A clip played in a window over the details, from its small copy: a tenth of the clip's weight, so it starts at
 * once and can be dragged through on an ordinary line, where the clip itself (60 MB and more) stalled. The window
 * says what it is showing, and the clip itself is one step away. Closed, nothing of it stays: the window's
 * content leaves the page, and the video stops with it. It answers Escape alone (`lib/dialog-stack.ts`).
 */
function ClipPlayer({ open, onClose, n, file }: { open: boolean; onClose: () => void; n: number; file: ClipFiles }) {
  const t = useT();
  const [refused, setRefused] = useState(false);
  return (
    <Modal open={open} onClose={onClose} title={t('clips.clip.title', { n })} width={420}>
      <div className="flex flex-col items-center gap-3">
        {/* its captions are part of the picture; the height leads and the width follows the clip's shape, never past the window */}
        <video
          src={file.preview}
          poster={file.poster}
          controls
          autoPlay
          playsInline
          preload="auto"
          onError={() => setRefused(true)}
          onLoadedData={() => setRefused(false)}
          className="aspect-[9/16] h-[min(70vh,604px)] w-auto max-w-full rounded-in bg-ink-900"
        />
        {refused ? (
          <p role="alert" className="text-xs text-critical-ink">
            {t('clips.player.refused')}
          </p>
        ) : null}
        <p className="text-center text-xs text-ink-600">{t('clips.player.note')}</p>
        <DownloadLink file={file} n={n} />
      </div>
    </Modal>
  );
}

/** The clips a run left out: which, at which stage, and why, in plain words. */
export function ClipsDropped({ dropped }: { dropped: readonly DroppedClip[] }) {
  const t = useT();
  const titleId = useId();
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

const STEP_LOOK: Record<StageState, { readonly icon: IconName; readonly words: MessageKey; readonly tone: string }> = {
  done: { icon: 'check', words: 'clips.step.done', tone: 'border-success-line bg-success-wash text-success-ink' },
  running: { icon: 'spinner', words: 'clips.step.running', tone: 'border-info-line bg-info-wash text-info-ink' },
  failed: { icon: 'x-circle', words: 'clips.step.failed', tone: 'border-critical-line bg-critical-wash text-critical-ink' },
  pending: { icon: 'clock', words: 'clips.step.pending', tone: 'border-ink-200 bg-white text-ink-600' },
  skipped: { icon: 'minus', words: 'clips.step.skipped', tone: 'border-ink-200 bg-white text-ink-600' },
};

/**
 * Stages as a row of numbered steps, which wraps on a narrow screen. With `steps` carrying states, each says
 * how it stands, in a word beside its glyph (never by colour alone); without, it is the order a run goes in.
 * `last` is one more step after the run's own: publishing, which happens when the person chooses.
 */
export function ClipsSteps({ steps, last, label }: { steps: readonly { id: string; state?: StageState }[]; last?: string; label: string }) {
  const t = useT();
  const all: { id: string; name: string; state?: StageState }[] = [
    ...steps.map((step) => ({ id: step.id, name: stageNamed(t, step.id) ?? step.id, state: step.state })),
    ...(last ? [{ id: 'publish', name: last }] : []),
  ];
  return (
    <ol aria-label={label} className="grid grid-cols-[repeat(auto-fit,minmax(7rem,1fr))] gap-2">
      {all.map((step, i) => {
        const look = step.state ? STEP_LOOK[step.state] : null;
        return (
          <li key={step.id} className="glass-tile flex min-w-0 flex-col gap-1.5 rounded-in p-3">
            <span className="flex items-center justify-between gap-2">
              <span className="ltr-num tnum font-mono text-mono-lg text-ink-600">{String(i + 1).padStart(2, '0')}</span>
              {look ? (
                <span className={cn('inline-flex items-center gap-1 rounded-sm border px-1.5 py-0.5 text-xs font-medium', look.tone)}>
                  <Icon name={look.icon} size={10} className={step.state === 'running' ? 'animate-spin' : undefined} />
                  {t(look.words)}
                </span>
              ) : null}
            </span>
            <span className="text-sm font-medium text-ink-900">{step.name}</span>
          </li>
        );
      })}
    </ol>
  );
}
