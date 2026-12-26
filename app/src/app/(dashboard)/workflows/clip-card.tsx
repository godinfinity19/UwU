'use client';

import { useState } from 'react';

import { cn } from '@/lib/cn';
import { duration } from '@/lib/format';
import { useRole } from '@/lib/org/role-context';
import { can } from '@/lib/org/types';
import { useLocale, useT } from '@/lib/prefs';
import { useSteadyId } from '@/lib/steady-id';
import { useWorkspace } from '@/lib/workspace/provider';
import { useReduce } from '@/components/motion/reduce';
import { Button, ButtonLink } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { Modal } from '@/components/ui/Modal';
import { StatusPill } from '@/components/ui/Pill';

import { ClipVideo } from './clip-video';
import { plainWords, stageNamed, type Clip, type ClipFiles, type DroppedClip } from './clips-model';
import { ClipWent, DraftNote, draftAccountsOf, type RunPublishingState } from './clips-publish';
import { useClipsSource } from './clips-source';
import { storyClipOf } from './clips-stories';
import { useObjectUrl } from './publish/object-url';
import { useClipCovers } from './publish/cover-shelf';
import { PublishDialog } from './publish/publish-dialog';
import type { StepId } from './publish/stepper';
import { StoryDialog } from './publish/story-dialog';
import { storyAccountsOf } from './publish/story-model';

/**
 * ── One clip of a run, as the gallery draws it ──────────────────────────────
 *
 * The card of a finished clip, the one of a clip the run left out, the clip as a download, and the window it plays in.
 * The gallery that lays them out is `clips-run.tsx`.
 */

export const SEPARATOR = ' · ';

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
export function ClipCard({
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
export function LeftOut({ clip }: { clip: DroppedClip }) {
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
