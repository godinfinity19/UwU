'use client';

import { useCallback, useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react';

import { cn } from '@/lib/cn';
import { useT } from '@/lib/prefs';
import type { SocialPlatformId } from '@/lib/publishing/platforms';
import { Icon } from '@/components/ui/Icon';
import { PlatformLogo } from '@/components/ui/PlatformLogo';

import { ClipVideo } from '../clip-video';
import { coverFromVideo, seekTo } from './image';

/**
 * ── The clip, as it will be posted (the owner's word of 2026-11-18, ADR-122) ──
 *
 * The window's standing column: the clip's small copy at its own shape, played and stopped by a press, its sound
 * off until it is turned on, and the words of the account shown now laid over it where short-video platforms lay
 * them, so what is typed is seen on the picture as it is typed. Each platform draws its own buttons around a post;
 * none of them is imitated here, and the note under the clip says so. The clip and its controls are the clip
 * player's own (`ClipVideo`): the same buttons, timeline and keys as the window that plays a clip.
 *
 * It is also where a cover is seen and drawn: the cover step holds the clip on a moment (`hold`), asks for that
 * frame as a picture (`frame`) and for small pictures along the clip (`strip`), all from this one video, so the clip
 * is loaded once. A picture of the person's lies over the clip while it is the cover, and the clip's controls rest
 * while a picture lies over it or its frames are being drawn.
 */

/**
 * What the cover step asks of the window's one video. Every asker takes its turn: a seek started by one between two
 * steps of another would leave it showing the other's moment, and the picture drawn would be of the wrong frame.
 */
export type PreviewHandle = {
  /** stops the clip on a moment, and resolves once that moment shows */
  readonly hold: (seconds: number) => Promise<void>;
  /** a moment of the clip as a cover picture; null when the clip cannot show it */
  readonly frameAt: (seconds: number) => Promise<Blob | null>;
  /** `count` small pictures along the clip, in order; none for a clip that kept no small copy */
  readonly strip: (count: number) => Promise<readonly string[]>;
};

/**
 * The account shown over the clip and its words; or, for a story (StoryX), the account at the top under the bars of the
 * run's stories, this one's playing, where a story shows them, and no words, since a story takes none.
 */
export type PreviewOverlay = {
  readonly platform: SocialPlatformId;
  readonly name: string;
  readonly words: string;
  readonly tags: readonly string[];
  readonly story?: { readonly at: number; readonly of: number };
};

/** A story's top: one bar for each of the run's stories, those before it full, its own half way, and the account. */
function StoryTop({ overlay, story }: { overlay: PreviewOverlay; story: { readonly at: number; readonly of: number } }) {
  const t = useT();
  return (
    // above the clip's own top row: the bars over its sound button, the account clear of it
    <div className="pointer-events-none absolute inset-x-0 top-0 px-1.5 pt-1 text-white">
      <div aria-hidden className="flex gap-0.5">
        {Array.from({ length: story.of }, (_, index) => (
          <span key={index} className="h-0.5 flex-1 overflow-hidden rounded-full bg-white/40">
            <span className={cn('block h-full rounded-full bg-white', index + 1 < story.at ? 'w-full' : index + 1 === story.at ? 'w-1/2' : 'w-0')} />
          </span>
        ))}
      </div>
      <p className="mt-2.5 flex items-center gap-1.5 pe-10 ps-1">
        <PlatformLogo id={overlay.platform} box="size-6 shrink-0 rounded-full ring-1 ring-white/70" />
        <bdi className="min-w-0 truncate text-xs font-semibold">{overlay.name}</bdi>
        <span className="sr-only">{t('pub.story.of', { n: story.at, total: story.of })}</span>
      </p>
    </div>
  );
}

/** A strip's pictures, kept by the clip they were drawn from: opening the window again costs nothing. */
const STRIPS = new Map<string, readonly string[]>();
/** How many strips are kept: a long sitting over many clips drops the oldest, and it is drawn again if asked for. */
const STRIPS_KEPT = 24;
/** A strip's picture is this wide: a thumb, never the clip's own size. */
const STRIP_WIDTH = 96;

function keepStrip(key: string, strip: readonly string[]): void {
  STRIPS.set(key, strip);
  // a Map keeps the order its keys were set in: the first is the oldest
  const oldest = STRIPS.size > STRIPS_KEPT ? STRIPS.keys().next().value : undefined;
  if (oldest !== undefined) STRIPS.delete(oldest);
}

function thumbOf(video: HTMLVideoElement): string | null {
  if (video.videoWidth === 0) return null;
  const canvas = document.createElement('canvas');
  canvas.width = STRIP_WIDTH;
  canvas.height = Math.round((STRIP_WIDTH * video.videoHeight) / video.videoWidth);
  canvas.getContext('2d')?.drawImage(video, 0, 0, canvas.width, canvas.height);
  try {
    return canvas.toDataURL('image/jpeg', 0.6);
  } catch {
    // a frame the page may not read: the strip shows an empty place for it
    return null;
  }
}

export function ClipPreview({
  src,
  poster,
  seconds,
  overlay,
  picture,
  badge,
  ref,
}: {
  /** the clip's small copy, when its run kept one */
  src: string | null;
  poster: string;
  /** the clip's length, as its run reported it */
  seconds: number | null;
  /** the account shown now and its words; null where no words are shown (the cover step) */
  overlay: PreviewOverlay | null;
  /** a picture lying over the clip: the cover, while it is a picture of the person's */
  picture: string | null;
  /** what the column is showing when it is not the clip as posted */
  badge?: string;
  ref?: Ref<PreviewHandle>;
}) {
  const t = useT();
  const video = useRef<HTMLVideoElement | null>(null);
  const [reading, setReading] = useState(false);

  // one asker at a time: each job starts when the one before it has ended, however it ended
  const turns = useRef<Promise<unknown>>(Promise.resolve());
  const inTurn = useCallback(<T,>(job: () => Promise<T>): Promise<T> => {
    const mine = turns.current.then(job, job);
    turns.current = mine.catch(() => undefined);
    return mine;
  }, []);

  const hold = useCallback(
    (moment: number): Promise<void> =>
      inTurn(async () => {
        const element = video.current;
        if (!element) return;
        element.pause();
        await seekTo(element, moment);
      }),
    [inTurn],
  );

  const frameAt = useCallback(
    (moment: number): Promise<Blob | null> =>
      inTurn(async () => {
        const element = video.current;
        if (!element) return null;
        element.pause();
        // a frame of another moment is never handed over as this one's
        return (await seekTo(element, moment)) ? coverFromVideo(element) : null;
      }),
    [inTurn],
  );

  const strip = useCallback(
    (count: number): Promise<readonly string[]> =>
      inTurn(async () => {
        const element = video.current;
        if (!element || !src) return [];
        const key = `${src}#${count}`;
        // read inside the turn: an asker who waited behind the one drawing the strip finds it drawn
        const kept = STRIPS.get(key);
        if (kept) return kept;
        setReading(true);
        try {
          element.pause();
          const was = element.currentTime;
          await seekTo(element, 0);
          const total = Number.isFinite(element.duration) ? element.duration : (seconds ?? 0);
          const made: string[] = [];
          for (let i = 0; i < count; i++) {
            // a moment the clip cannot show leaves its place in the strip empty
            made.push((await seekTo(element, ((i + 0.5) / count) * total)) ? (thumbOf(element) ?? '') : '');
          }
          await seekTo(element, was);
          // a strip the clip could draw none of is asked for again next time
          if (made.some((picture) => picture !== '')) keepStrip(key, made);
          return made;
        } finally {
          // whatever happened to the frames, the clip is handed back: its slider is not left locked
          setReading(false);
        }
      }),
    [inTurn, src, seconds],
  );

  useImperativeHandle(ref, () => ({ hold, frameAt, strip }), [hold, frameAt, strip]);

  // a cover picture lying over the clip stops it: what is under a picture is not played
  useEffect(() => {
    if (picture) video.current?.pause();
  }, [picture]);

  return (
    <figure className="flex w-full flex-col gap-2">
      <ClipVideo src={src} poster={poster} seconds={seconds} startMuted loop held={picture !== null || reading} badge={badge} videoRef={video} className="w-full">
        {picture ? (
          // eslint-disable-next-line @next/next/no-img-element -- reason: a picture the person picked, read from memory by its object address
          <img src={picture} alt="" className="absolute inset-0 size-full object-cover" />
        ) : null}

        {overlay?.story ? (
          <StoryTop overlay={overlay} story={overlay.story} />
        ) : overlay ? (
          <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 via-black/45 to-transparent px-3 pb-3 pt-10 text-white">
            <p className="flex items-center gap-1.5">
              <PlatformLogo id={overlay.platform} box="size-5 shrink-0 rounded-full" />
              <bdi className="min-w-0 truncate text-xs font-semibold">{overlay.name}</bdi>
            </p>
            {overlay.words ? (
              <p dir="auto" className="align-page mt-1.5 line-clamp-2 break-words text-xs leading-snug">
                {overlay.words}
              </p>
            ) : (
              <p className="mt-1.5 text-xs text-white/70">{t('pub.review.noWords')}</p>
            )}
            {overlay.tags.length > 0 ? (
              <p dir="auto" className="align-page mt-1 truncate text-xs font-medium text-white/85">
                {overlay.tags.map((tag) => `#${tag}`).join(' ')}
              </p>
            ) : null}
          </div>
        ) : null}

        {reading ? (
          <p role="status" className="absolute inset-x-0 bottom-0 flex items-center justify-center gap-2 bg-ink-900/75 py-2 text-xs font-medium text-white">
            <Icon name="spinner" size={13} className="animate-spin motion-reduce:animate-none" />
            {t('pub.f.cover.reading')}
          </p>
        ) : null}
      </ClipVideo>
      {src ? null : <p className="text-xs text-ink-600">{t('pub.preview.still')}</p>}
      {overlay ? <figcaption className="text-xs leading-relaxed text-ink-600">{t(overlay.story ? 'pub.story.preview.note' : 'pub.preview.note')}</figcaption> : null}
    </figure>
  );
}
