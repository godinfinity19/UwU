'use client';

import { useState } from 'react';

import type { Failure } from '@/lib/action-result';
import { cn } from '@/lib/cn';
import { duration } from '@/lib/format';
import type { MessageKey } from '@/lib/messages';
import { useRole } from '@/lib/org/role-context';
import { can } from '@/lib/org/types';
import { useLocale, useT } from '@/lib/prefs';
import { drawProgress, progressViewOf, type RunProgress, type StageState } from '@/lib/progress/model';
import { stoppedWords } from '@/lib/progress/words';
import { useSteadyId } from '@/lib/steady-id';
import { failureOf } from '@/lib/templates/content-repost/plain-words';
import type { RunFormat } from '@/lib/templates/content-repost/stories';
import { useWorkspace } from '@/lib/workspace/provider';
import type { RunStatus } from '@/lib/workspace/types';
import { useReduce } from '@/components/motion/reduce';
import { RunProgressBar } from '@/components/runs/RunProgress';
import { Button, ButtonLink } from '@/components/ui/Button';
import { Icon, type IconName } from '@/components/ui/Icon';
import { Modal } from '@/components/ui/Modal';
import { StatusPill, type Tone } from '@/components/ui/Pill';

import { ClipVideo } from './clip-video';
import type { ClipsRunView, HooksView } from './clips-actions';
import { HookLines } from './clips-hooks';
import { isClipNumber } from '@/lib/templates/content-repost/limits';

import { curedBySetUp, galleryOf, plainWords, stageNamed, type Clip, type ClipFiles, type ClipsRead, type DroppedClip } from './clips-model';
import { ClipWent, DraftNote, draftAccountsOf, useRunPublishing, type RunPublishingState } from './clips-publish';
import { SetUpControl } from './clips-set-up';
import { useClipsSource } from './clips-source';
import { PublishStories, storyClipOf } from './clips-stories';
import { undrawn } from './hooks-model';
import { useObjectUrl } from './publish/object-url';
import { useClipCovers } from './publish/cover-shelf';
import { PublishDialog } from './publish/publish-dialog';
import type { StepId } from './publish/stepper';
import { StoryDialog } from './publish/story-dialog';
import { storyAccountsOf } from './publish/story-model';

/**
 * ── What one run of clips made, and how it went ──────────────────────────────
 *
 * The parts of a video's details (ADR-113, redrawn on 2026-11-18, ADR-122): the clips a run made as a gallery of
 * cards at the clip's own shape, each with its still (or the cover chosen for it), a look at it in place under a
 * pointer, its length, what its checks found, where it went (its platforms' logos and one check, ADR-148), "Publish"
 * and its file; a clip the run left out keeps its place in the gallery and says why; and the run's stages, each with
 * how it stands.
 */

const SEPARATOR = ' · ';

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

/** What stands on a clip's picture: white on a dark veil, readable on any frame. */
const ON_MEDIA = 'rounded-full bg-ink-900/65 text-white';

/**
 * One finished clip, as a card at the clip's own shape. Its picture is its still, or the cover chosen for it; under
 * a pointer its small copy plays in place, without sound, and the round button opens it with sound in a window over
 * this one (`ClipPlayer`); a clip of a run that kept no small copy opens the clip itself in a new tab. "Cover" opens
 * the publish window on its cover step: the cover is the clip's, for every platform that takes one, and it stays
 * with the clip while the page is open, whatever is closed in between (`useClipCovers`, ADR-122). A story's card
 * (StoryX) is named a story, has no cover, and opens the story window for itself alone; a card of a stories run whose
 * server made clips offers no publishing at all (`publishable`).
 */
function ClipCard({
  runId,
  clip,
  publishing,
  story = false,
  publishable = true,
  total,
  version = null,
}: {
  runId: string;
  clip: Clip;
  publishing: RunPublishingState;
  story?: boolean;
  publishable?: boolean;
  /** how many the run made: a story's window shows where this one stands among them */
  total: number;
  /** the burn of hook lines whose stories are shown, so a browser never plays the copy it kept from before (ADR-141 #3) */
  version?: string | null;
}) {
  const t = useT();
  const [covers, onCovers] = useClipCovers(runId, clip.n);
  const locale = useLocale();
  const reduce = useReduce();
  const notesId = useSteadyId();
  const { files, publishing: sending } = useClipsSource();
  const { view, toast } = useWorkspace();
  const mayPost = can(useRole(), 'publishing.post') && publishable;
  const [playing, setPlaying] = useState(false);
  const [looking, setLooking] = useState(false);
  const [notes, setNotes] = useState(false);
  /** the step the publish window is open on; null while it is closed */
  const [publish, setPublish] = useState<StepId | null>(null);
  const file = files(runId, clip.n, version);
  const { state } = publishing;
  const accounts = state ? (story ? storyAccountsOf(draftAccountsOf(state, clip.seconds), clip.seconds) : draftAccountsOf(state, clip.seconds)) : [];
  // the accounts the run was started for ("Customise"), kept with it (ADR-114 #9)
  const meant = view.data.runs.find((run) => run.id === runId)?.request?.destinations ?? [];
  const mine = state?.publications.filter((publication) => publication.clipNumber === clip.n) ?? [];
  // the clip's draft, as the pipeline prepared it (ADR-143); a stories run's stories are published from their own window
  const draft = story ? null : (state?.drafts.find((candidate) => candidate.clip === clip.n) ?? null);
  const setAside = async (draftId: string): Promise<boolean> => {
    const res = await sending.setAside(draftId);
    if (!res.ok) toast('bad', t(res.key, res.params));
    await publishing.reload();
    return res.ok;
  };
  const cover = useObjectUrl(covers.shared.mode === 'auto' || story ? null : covers.shared.image);
  const which = t(story ? 'clips.story.which' : 'clips.clip.which', { n: clip.n });
  const title = t(story ? 'clips.story.title' : 'clips.clip.title', { n: clip.n });
  const playLabel = t('clips.card.play', { which });
  const play = 'absolute left-1/2 top-1/2 grid size-12 -translate-x-1/2 -translate-y-1/2 place-items-center opacity-0 transition-[opacity,background-color] duration-200 ease-brand hover:bg-ink-900/85 focus-visible:opacity-100 group-hover/media:opacity-100 [@media(hover:none)]:opacity-100';

  return (
    <li className="sheet-tile flex flex-col p-1">
      <div
        className="group/media relative aspect-[9/16] overflow-clip rounded-md bg-ink-900"
        onMouseEnter={() => setLooking(true)}
        onMouseLeave={() => setLooking(false)}
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- reason: a still served as it is by the clips route; `/_next/image` returns the original file on Workers */}
        <img src={file.poster} alt={t(story ? 'clips.story.still' : 'clips.clip.still', { n: clip.n })} width={540} height={960} loading="lazy" decoding="async" className="absolute inset-0 size-full object-cover" />
        {cover ? (
          // eslint-disable-next-line @next/next/no-img-element -- reason: the cover chosen for this clip, read from memory by its object address
          <img src={cover} alt="" className="absolute inset-0 size-full object-cover" />
        ) : null}
        {looking && clip.preview && !cover && !reduce ? (
          <video src={file.preview} muted autoPlay loop playsInline preload="auto" aria-hidden tabIndex={-1} className="absolute inset-0 size-full object-cover" />
        ) : null}
        <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-14 bg-gradient-to-b from-black/45 to-transparent" />
        <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-black/55 to-transparent" />

        <span className="absolute start-2 top-2 rounded-full bg-white px-2.5 py-1 text-xs font-semibold text-ink-900">{title}</span>
        {/* a story takes no cover on either platform */}
        {mayPost && !story && accounts.length > 0 ? (
          // the window is the busy state: the button that opens it never disables itself
          <button
            type="button"
            onClick={() => setPublish('cover')}
            className={cn(ON_MEDIA, 'absolute end-2 top-2 inline-flex h-7 items-center gap-1 px-2.5 text-xs font-medium transition-colors duration-150 ease-brand hover:bg-ink-900/85')}
          >
            <Icon name="thumbnail" size={12} />
            {t('clips.card.cover')}
            <span className="sr-only"> — {which}</span>
          </button>
        ) : null}

        {clip.preview ? (
          <button type="button" onClick={() => setPlaying(true)} aria-label={playLabel} className={cn(ON_MEDIA, play)}>
            <Icon name="play" size={20} />
          </button>
        ) : (
          <a href={file.watch} target="_blank" rel="noopener noreferrer" className={cn(ON_MEDIA, play)}>
            <Icon name="play" size={20} />
            <span className="sr-only">
              {playLabel} {t('clips.clip.newTab')}
            </span>
          </a>
        )}

        {cover ? (
          <span className="absolute bottom-2 start-2 inline-flex items-center gap-1 rounded-full bg-white px-2 py-0.5 text-xs font-medium text-ink-900">
            <Icon name="check" size={11} strokeWidth={2.5} />
            {t('clips.card.coverSet')}
          </span>
        ) : null}
        {clip.seconds === null ? null : (
          <span className={cn(ON_MEDIA, 'ltr-num absolute bottom-2 end-2 px-2 py-0.5 font-mono text-mono-sm tabular-nums')}>{duration(clip.seconds)}</span>
        )}
      </div>

      <div className="flex flex-1 flex-col gap-3 px-2 pb-2 pt-3">
        {/* what the checks found, only when they found something: a clip that passed says nothing, so the one check
            on a card is where it went (the owner's word of 2026-12-05: no size, no badge per account) */}
        {clip.checks.length > 0 ? (
          <div className="flex flex-col gap-1">
            <button
              type="button"
              aria-expanded={notes}
              aria-controls={notesId}
              onClick={() => setNotes((now) => !now)}
              className="flex items-center gap-1.5 text-start text-xs font-medium text-warning-ink"
            >
              <Icon name="alert" size={12} className="shrink-0" />
              <span className="min-w-0 flex-1">{t('clips.card.notes', { n: clip.checks.length })}</span>
              <Icon name="chevron-down" size={13} className={cn('shrink-0 transition-transform duration-300 ease-brand', notes && 'rotate-180')} />
            </button>
            <div id={notesId} className="collapse-rows" data-open={notes}>
              <div className="min-h-0 overflow-hidden" inert={!notes}>
                <ul className="flex flex-col gap-1 pt-1">
                  {clip.checks.map((check) => (
                    <li key={check} className="text-xs leading-relaxed text-ink-700">
                      {plainWords(t, check)}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        ) : null}

        <ClipWent n={clip.n} publishing={publishing} />
        {draft && mayPost ? <DraftNote draft={draft} context={which} onSetAside={() => setAside(draft.id)} /> : null}

        <div className="mt-auto flex items-center gap-1.5">
          {mayPost && accounts.length > 0 ? (
            <Button size="sm" variant="tonal" icon="send" className="min-w-0 flex-1" onClick={() => setPublish('details')}>
              {t(draft ? 'clips.draft.review' : 'clips.publish.open')}
              <span className="sr-only"> {which}</span>
            </Button>
          ) : mayPost && state && accounts.length === 0 ? (
            <ButtonLink href="/publishing" size="sm" variant="paper" icon="link" className="min-w-0 flex-1">
              {t('clips.publish.connect')}
            </ButtonLink>
          ) : (
            <span className="flex-1" />
          )}
          <DownloadLink file={file} n={clip.n} which={which} />
        </div>
      </div>

      {clip.preview ? <ClipPlayer open={playing} onClose={() => setPlaying(false)} n={clip.n} title={title} which={which} seconds={clip.seconds} file={file} /> : null}
      {publish !== null && story ? (
        <StoryDialog
          runId={runId}
          stories={[storyClipOf(clip, file)]}
          total={total}
          accounts={accounts}
          meant={meant}
          publications={mine}
          onClose={() => setPublish(null)}
          onSent={publishing.reload}
        />
      ) : publish !== null ? (
        <PublishDialog
          runId={runId}
          n={clip.n}
          seconds={clip.seconds}
          preview={clip.preview ? file.preview : null}
          poster={file.poster}
          accounts={accounts}
          meant={meant}
          publications={mine}
          covers={covers}
          onCovers={onCovers}
          startAt={publish}
          draft={draft ? { id: draft.id, request: draft.request } : null}
          onClose={() => setPublish(null)}
          onSent={publishing.reload}
        />
      ) : null}
    </li>
  );
}

/** A clip the run left out: it keeps its place in the gallery, and says at which stage and why, in plain words. */
function LeftOut({ clip }: { clip: DroppedClip }) {
  const t = useT();
  const parts = [clip.stage ? stageNamed(t, clip.stage) : null, clip.why ? plainWords(t, clip.why) : null].filter((part): part is string => part !== null);
  return (
    // a dashed edge: a clip that is not here
    <li className="flex min-h-40 flex-col items-center justify-center gap-2 rounded-in border border-dashed border-ink-300 bg-ink-50 p-4 text-center">
      <span aria-hidden className="grid size-9 place-items-center rounded-full bg-white text-ink-500 ring-1 ring-ink-150">
        <Icon name="scissors" size={16} />
      </span>
      <p className="text-sm font-semibold text-ink-900">{t('clips.clip.title', { n: clip.n })}</p>
      <StatusPill tone="muted" icon="minus">
        {t('clips.card.left')}
      </StatusPill>
      {parts.length > 0 ? <p className="text-xs leading-relaxed text-ink-600">{parts.join(SEPARATOR)}</p> : null}
    </li>
  );
}

/** The clip itself, saved as a file: the full-quality one, which is also the one that is published. `which` names it ("clip 2", "story 2"). */
function DownloadLink({ file, n, which, words = false }: { file: ClipFiles; n: number; which: string; words?: boolean }) {
  const t = useT();
  return (
    <a
      href={file.download}
      download={`clip-${n}.mp4`}
      className={cn(
        'inline-flex h-[30px] shrink-0 items-center justify-center gap-1.5 rounded-full border border-ink-200 bg-white text-sm font-medium text-ink-700 transition-colors duration-150 ease-brand hover:border-ink-300 hover:text-ink-900',
        words ? 'px-3' : 'w-[30px]',
      )}
    >
      <Icon name="download" size={13} />
      <span className={words ? undefined : 'sr-only'}>
        {t('clips.clip.download')}
        <span className="sr-only"> {which}</span>
      </span>
    </a>
  );
}

/**
 * A clip played in a window over the details, from its small copy: a tenth of the clip's weight, so it starts at
 * once and can be dragged through on an ordinary line, where the clip itself (60 MB and more) stalled. The window
 * says what it is showing, and the clip itself is one step away. Closed, nothing of it stays: the window's
 * content leaves the page, and the video stops with it. It answers Escape alone (`lib/dialog-stack.ts`), from any
 * of its controls: they are the product's own (`ClipVideo`, `BUG-41`). It plays with its sound at once, since the
 * person pressed play to open it.
 */
function ClipPlayer({
  open,
  onClose,
  n,
  title,
  which,
  seconds,
  file,
}: {
  open: boolean;
  onClose: () => void;
  n: number;
  /** "Clip 2", or "Story 2" for a stories run's */
  title: string;
  which: string;
  seconds: number | null;
  file: ClipFiles;
}) {
  const t = useT();
  const [refused, setRefused] = useState(false);
  return (
    <Modal open={open} onClose={onClose} title={title} width={420}>
      <div className="flex flex-col items-center gap-3">
        {/* the clip's height leads and its width follows its shape, never past the window: the window, its timeline and
            what is under it stay on the screen whole (20rem), and on a short screen the clip keeps 16rem of height */}
        <ClipVideo
          src={file.preview}
          poster={file.poster}
          seconds={seconds}
          autoPlay
          onRefused={setRefused}
          className="w-[min(100%,calc(max(16rem,min(604px,100dvh_-_20rem))*0.5625))]"
        />
        {refused ? (
          <p role="alert" className="text-xs text-critical-ink">
            {t('clips.player.refused')}
          </p>
        ) : null}
        <p className="text-center text-xs text-ink-600">{t('clips.player.note')}</p>
        <DownloadLink file={file} n={n} which={which} words />
      </div>
    </Modal>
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
