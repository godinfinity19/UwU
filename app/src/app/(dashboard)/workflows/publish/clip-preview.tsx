'use client';

import { useCallback, useEffect, useId, useImperativeHandle, useRef, useState, type Ref } from 'react';

import { cn } from '@/lib/cn';
import { duration } from '@/lib/format';
import { useT } from '@/lib/prefs';
import type { SocialPlatformId } from '@/lib/publishing/platforms';
import { Icon } from '@/components/ui/Icon';
import { PlatformLogo } from '@/components/ui/PlatformLogo';

import { coverFromVideo, seekTo } from './image';

/**
 * ── The clip, as it will be posted (the owner's word of 2026-11-18, ADR-122) ──
 *
 * The window's standing column: the clip's small copy at its own shape, played and stopped by a press, its sound
 * off until it is turned on, and the words of the account shown now laid over it where short-video platforms lay
 * them, so what is typed is seen on the picture as it is typed. Each platform draws its own buttons around a post;
 * none of them is imitated here, and the note under the clip says so.
 *
 * It is also where a cover is seen and drawn: the cover step holds the clip on a moment (`hold`), asks for that
 * frame as a picture (`frame`) and for small pictures along the clip (`strip`), all from this one video, so the clip
 * is loaded once. A picture of the person's lies over the clip while it is the cover.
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

export type PreviewOverlay = { readonly platform: SocialPlatformId; readonly name: string; readonly words: string; readonly tags: readonly string[] };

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
  const seekId = useId();
  const video = useRef<HTMLVideoElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(true);
  const [at, setAt] = useState(0);
  const [length, setLength] = useState<number | null>(seconds);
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

  const toggle = (): void => {
    const element = video.current;
    if (!element) return;
    if (element.paused) void element.play().catch(() => undefined);
    else element.pause();
  };

  const total = length ?? 0;
  return (
    <figure className="flex w-full flex-col gap-2">
      <div className="relative aspect-[9/16] w-full overflow-clip rounded-in bg-ink-900">
        {src ? (
          <video
            ref={video}
            src={src}
            poster={poster}
            muted={muted}
            loop
            playsInline
            preload="auto"
            tabIndex={-1}
            aria-hidden
            onClick={toggle}
            onPlay={() => setPlaying(true)}
            onPause={() => setPlaying(false)}
            onTimeUpdate={(event) => setAt(event.currentTarget.currentTime)}
            onSeeked={(event) => setAt(event.currentTarget.currentTime)}
            onLoadedMetadata={(event) => {
              const known = event.currentTarget.duration;
              if (Number.isFinite(known)) setLength(known);
            }}
            className="peer absolute inset-0 size-full cursor-pointer object-cover"
          />
        ) : (
          // eslint-disable-next-line @next/next/no-img-element -- reason: a still served as it is by the clips route; `/_next/image` returns the original file on Workers
          <img src={poster} alt="" className="absolute inset-0 size-full object-cover" />
        )}
        {picture ? (
          // eslint-disable-next-line @next/next/no-img-element -- reason: a picture the person picked, read from memory by its object address
          <img src={picture} alt="" className="absolute inset-0 size-full object-cover" />
        ) : null}

        {/* over the clip: a dark veil keeps white words readable on any frame */}
        <div className="pointer-events-none absolute inset-x-0 top-0 h-16 bg-gradient-to-b from-black/45 to-transparent" />
        <div className="absolute inset-x-2 top-2 flex items-center justify-between gap-2">
          {badge ? <span className="rounded-full bg-white px-2.5 py-1 text-xs font-semibold text-ink-900">{badge}</span> : <span />}
          {src && !picture ? (
            <button
              type="button"
              onClick={() => setMuted((now) => !now)}
              aria-label={muted ? t('pub.preview.unmute') : t('pub.preview.mute')}
              aria-pressed={!muted}
              className="grid size-8 place-items-center rounded-full bg-ink-900/60 text-white transition-[background-color,transform] duration-150 ease-brand hover:bg-ink-900/80 active:scale-[0.94]"
            >
              <Icon name={muted ? 'volume-off' : 'volume'} size={15} />
            </button>
          ) : null}
        </div>

        {src && !picture ? (
          // in the middle, never over the whole clip: a control that covered the sound button would take its presses
          // (a press anywhere on the clip itself plays and stops it too, for a pointer)
          <button
            type="button"
            onClick={toggle}
            aria-label={playing ? t('pub.preview.pause') : t('pub.preview.play')}
            className={cn(
              'peer-hover:opacity-100 absolute left-1/2 top-1/2 grid size-14 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-ink-900/60 text-white transition-[opacity,background-color] duration-200 ease-brand hover:bg-ink-900/80 hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white',
              playing ? 'opacity-0' : 'opacity-100',
            )}
          >
            <Icon name={playing ? 'pause' : 'play'} size={24} />
          </button>
        ) : null}

        {overlay ? (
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
      </div>

      {src ? (
        <div className="flex items-center gap-2">
          <label htmlFor={seekId} className="sr-only">
            {t('pub.preview.seek')}
          </label>
          <input
            id={seekId}
            type="range"
            min={0}
            max={total}
            step={0.1}
            value={Math.min(at, total)}
            disabled={total === 0 || picture !== null || reading}
            onChange={(event) => {
              const next = Number(event.target.value);
              setAt(next);
              if (video.current) video.current.currentTime = next;
            }}
            aria-valuetext={duration(at)}
            className="h-5 min-w-0 flex-1 cursor-pointer accent-ink-900"
          />
          <span className="ltr-num shrink-0 font-mono text-mono-sm tabular-nums text-ink-600">
            {duration(at)} / {duration(total)}
          </span>
        </div>
      ) : (
        <p className="text-xs text-ink-600">{t('pub.preview.still')}</p>
      )}
      {overlay ? <figcaption className="text-xs leading-relaxed text-ink-600">{t('pub.preview.note')}</figcaption> : null}
    </figure>
  );
}
