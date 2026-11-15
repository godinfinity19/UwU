'use client';

import { useId, useRef, useState } from 'react';

import type { Failure } from '@/lib/action-result';
import { clock, fileSize, lengthInWords, shortDate } from '@/lib/format';
import { useLocale, useT } from '@/lib/prefs';
import { drawProgress, progressViewOf, type RunProgress } from '@/lib/progress/model';
import { stoppedWords } from '@/lib/progress/words';
import type { RunStatus, WorkflowRun } from '@/lib/workspace/types';
import { RunProgressBar } from '@/components/runs/RunProgress';
import { RUN_TONE } from '@/components/runs/run-tone';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { Modal } from '@/components/ui/Modal';
import { StatusPill } from '@/components/ui/Pill';

import type { ClipsRunView } from './clips-actions';
import {
  curedBySetUp,
  failureOf,
  isClipNumber,
  newerProgress,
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
import { useClipsRun } from './use-clips-run';

const SEPARATOR = ' · ';

/**
 * A link that reads as a quiet button, as "Open in n8n" does on the Engines
 * page: a clip's files open in the browser itself, never through the page's
 * router, so they are anchors and not `ButtonLink`s.
 */
const FILE_LINK =
  'inline-flex h-[30px] items-center gap-1.5 rounded-full px-2.5 text-sm font-medium text-ink-600 transition-colors duration-150 ease-brand hover:text-ink-900';

/**
 * One run in a connection's list: when it started and how it stands, opening
 * onto what it made. `run` is the workspace's row; null for a run just
 * started that the workspace has not read yet. While open, the run is followed
 * (`useClipsRun`), and what its server last said of its status is newer than
 * the row.
 */
export function ClipsRunRow({ runId, run, open, onToggle }: { runId: string; run: WorkflowRun | null; open: boolean; onToggle: () => void }) {
  const t = useT();
  const locale = useLocale();
  const detailId = useId();
  const { known, reading, again } = useClipsRun(runId, open);
  const rowButton = useRef<HTMLButtonElement | null>(null);
  const status: RunStatus = known.view?.status ?? run?.status ?? 'queued';
  const at = run ? (run.startedAt ?? run.syncedAt) : null;
  const day = at ? shortDate(at, locale) : t('time.justNow');
  const time = at ? clock(at, locale) : null;

  // set up again from a run that could not be read: the control goes with the failure, so the run's own row
  // takes the focus, and the run is read again
  const setUpAgain = () => {
    rowButton.current?.focus();
    again();
  };

  return (
    <li className="rule-dotted">
      {/* The row is the button: its words (when, and how it stands) name it, and `aria-expanded` says it opens. */}
      <button
        ref={rowButton}
        type="button"
        aria-expanded={open}
        aria-controls={detailId}
        onClick={onToggle}
        className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 rounded-in px-2 py-2.5 text-start transition-colors duration-150 ease-brand hover:bg-white/50"
      >
        {/* The day reads in the page's direction; only the clock is a left-to-right island. One island round both
            would turn the clock after an Arabic month into Arabic numbers and put it before the day. */}
        <span className="font-mono text-mono-sm text-ink-700">
          {day}
          {time ? (
            <>
              {SEPARATOR}
              <span className="ltr-num">{time}</span>
            </>
          ) : null}
        </span>
        <StatusPill tone={RUN_TONE[status]}>{t(`runs.status.${status}`)}</StatusPill>
        <Icon name={open ? 'chevron-up' : 'chevron-down'} size={14} className="ms-auto shrink-0 text-ink-600" />
      </button>
      {open ? (
        <div id={detailId} className="px-2 pb-3 pt-1">
          <ClipsRunDetail
            runId={runId}
            // the bar's name as it is, never a message parameter (`RunProgressBar`)
            name={[t('clips.title'), day, time].filter((part): part is string => part !== null).join(SEPARATOR)}
            status={status}
            known={known}
            progress={newerProgress(known.progress, run?.progress ?? null)}
            reading={reading}
            onAgain={again}
            onSetUp={setUpAgain}
          />
        </div>
      ) : null}
    </li>
  );
}

/**
 * What an open run shows: "asking" until its server first answers; then how
 * it stands (`ClipsRunState`), with the clips it left out and why. A read that
 * fails keeps the last answer on screen and says why under it.
 */
function ClipsRunDetail({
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
  const { view, failure } = known;
  const refused = failure ? <ReadFailure failure={failure} reading={reading} onAgain={onAgain} onSetUp={onSetUp} /> : null;
  if (!view) return refused ?? <ClipsAsking name={name} status={status} progress={progress} />;
  return (
    <div className="flex flex-col gap-3">
      <ClipsRunState runId={runId} name={name} view={view} progress={progress} />
      {view.dropped.length > 0 ? <ClipsDropped dropped={view.dropped} /> : null}
      {refused}
    </div>
  );
}

/** Before the run's server first answers: the bar the workspace already holds for a run that waits or works, or that the page is asking. */
function ClipsAsking({ name, status, progress }: { name: string; status: RunStatus; progress: RunProgress | null }) {
  const t = useT();
  if (progress && progressViewOf(status) === 'bar') return <RunProgressBar progress={progress} name={name} />;
  return (
    <p role="status" className="text-body text-ink-600">
      {t('clips.run.reading')}
    </p>
  );
}

/** How a run stands, as its server last said: its clips once it made them, where it stopped once it failed, its bar while it waits or works. */
function ClipsRunState({ runId, name, view, progress }: { runId: string; name: string; view: ClipsRunView; progress: RunProgress | null }) {
  const t = useT();
  if (view.status === 'succeeded') return <ClipsMade runId={runId} clips={view.clips} />;
  if (view.status === 'failed') return <ClipsStopped view={view} progress={progress} />;
  if (progress) return <RunProgressBar progress={progress} name={name} />;
  return <p className="text-body text-ink-600">{view.status === 'queued' ? t('runs.progress.queued') : t('clips.run.starting')}</p>;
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
      {/* Two stills side by side on a phone; wider, as many 12rem columns as fit. `auto-fill` counts columns by a
          track's largest size, so on a phone it alone would leave one still a row. */}
      <ul aria-labelledby={countId} className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-[repeat(auto-fill,minmax(9rem,12rem))]">
        {shown.map((clip) => (
          <ClipCard key={clip.n} runId={runId} clip={clip} publishing={publishing} />
        ))}
      </ul>
    </div>
  );
}

/**
 * One finished clip: its still, its length and size in words, what its checks found, its two files, and where it
 * was published. "Watch" plays the clip's small copy in a window over the page (`ClipPlayer`); a clip of a run
 * that kept none opens the clip itself in a new tab, as every clip did before small copies.
 */
function ClipCard({ runId, clip, publishing }: { runId: string; clip: Clip; publishing: ReturnType<typeof useRunPublishing> }) {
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
    <li className="flex min-w-0 flex-col gap-2">
      {/* eslint-disable-next-line @next/next/no-img-element -- reason: a still served as it is by the clips route; `/_next/image` returns the original file on Workers */}
      <img
        src={file.poster}
        alt={t('clips.clip.still', { n: clip.n })}
        width={540}
        height={960}
        loading="lazy"
        decoding="async"
        className="aspect-[9/16] h-auto w-full rounded-in border border-ink-150 bg-ink-50 object-cover"
      />
      <div className="min-w-0">
        <p className="text-body font-semibold text-ink-900">{t('clips.clip.title', { n: clip.n })}</p>
        <p className="text-xs text-ink-600">{facts.join(SEPARATOR)}</p>
      </div>
      {clip.checks.length === 0 ? (
        <p className="flex items-start gap-1.5 text-xs text-ink-600">
          <Icon name="check" size={12} className="mt-[2px] shrink-0" />
          {t('clips.clip.checked')}
        </p>
      ) : (
        <ul className="flex flex-col gap-1">
          {clip.checks.map((check) => (
            <li key={check} className="flex items-start gap-1.5 text-xs text-warning-ink">
              <Icon name="alert" size={12} className="mt-[2px] shrink-0" />
              {plainWords(t, check)}
            </li>
          ))}
        </ul>
      )}
      <div className="-ms-2.5 flex flex-wrap items-center gap-x-1">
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
      {clip.preview ? <ClipPlayer open={playing} onClose={() => setPlaying(false)} n={clip.n} file={file} /> : null}
      <ClipPublishing runId={runId} n={clip.n} seconds={clip.seconds} publishing={publishing} />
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
 * A clip played in a window over the page, from its small copy: a tenth of the clip's weight, so it starts at
 * once and can be dragged through on an ordinary line, where the clip itself (60 MB and more) stalled. The
 * window says what it is showing, and the clip itself is one step away. Closed, nothing of it stays: the
 * window's content leaves the page, and the video stops with it.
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
function ClipsDropped({ dropped }: { dropped: readonly DroppedClip[] }) {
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
