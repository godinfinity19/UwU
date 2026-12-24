'use client';

import { useRef, useState, type ReactNode, type RefObject, type SyntheticEvent } from 'react';

import { cn } from '@/lib/cn';
import { duration } from '@/lib/format';
import { useLocale, useT } from '@/lib/prefs';
import { useSteadyId } from '@/lib/steady-id';
import { Icon } from '@/components/ui/Icon';

import { playFaceOf, positionWords } from './clip-video-model';

/**
 * ── A clip, played by controls of our own (BUG-41) ───────────────────────────
 *
 * A clip's small copy at its own shape, with the product's controls: play and pause in the middle, the sound in the
 * top corner, and under the picture the timeline and its clock. Never the browser's own controls: focus walked into
 * them keeps the keyboard to itself, so Escape could not close the window holding the clip. Every control here is a
 * part of the page, and the page hears every key pressed on it.
 *
 * - Nothing lies over the picture's lower part, where the clip's captions are burned in.
 * - The timeline and its clock run left to right in both languages: playback goes the way the media plays, not the
 *   way the page reads (Material Design, "Bidirectionality": media playback controls are not mirrored).
 * - The timeline is the page's own range input, so its keys (an arrow moves a second, Page keys a tenth, Home and
 *   End the ends) and its place in words come with it (WAI-ARIA's media seek slider; BBC GEL's video controls).
 * - A button's words name what its picture shows, and change with it (BBC GEL): never one button marked pressed.
 *
 * The clip's player (`ClipPlayer`) and the publish window's preview (`publish/clip-preview.tsx`) are both this.
 */
export function ClipVideo({
  src,
  poster,
  seconds,
  autoPlay = false,
  startMuted = false,
  loop = false,
  held = false,
  badge,
  videoRef,
  onRefused,
  className,
  children,
}: {
  /** the clip's small copy; null when its run kept none, and its still stands in its place */
  src: string | null;
  poster: string;
  /** the clip's length as its run reported it, until the video says its own */
  seconds: number | null;
  autoPlay?: boolean;
  startMuted?: boolean;
  loop?: boolean;
  /** something else holds the clip (a picture lies over it, its frames are being drawn): its controls rest */
  held?: boolean;
  /** what the picture is showing, when it is not the clip as made */
  badge?: string;
  /** the video itself, for a caller that draws its frames */
  videoRef?: RefObject<HTMLVideoElement | null>;
  /** whether this browser could play the clip */
  onRefused?: (refused: boolean) => void;
  /** the frame's width: the picture keeps the clip's shape inside it */
  className?: string;
  /** what lies over the picture: words, a picture of the person's, a status */
  children?: ReactNode;
}) {
  const t = useT();
  const locale = useLocale();
  const placeId = useSteadyId();
  const own = useRef<HTMLVideoElement | null>(null);
  const video = videoRef ?? own;
  const [playing, setPlaying] = useState(false);
  const [ended, setEnded] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const [muted, setMuted] = useState(startMuted);
  const [refused, setRefused] = useState(false);
  const [at, setAt] = useState(0);
  const [length, setLength] = useState<number | null>(seconds);
  /** the person is moving through the clip with the keys: the timeline stops saying the clip's length at each step */
  const [moving, setMoving] = useState(false);

  const total = length ?? 0;
  const resting = held || refused;
  const controls = src !== null && !resting;
  const face = playFaceOf({ playing, ended, waiting });

  const toggle = (): void => {
    const element = video.current;
    if (!element || resting) return;
    // a play the browser refuses changes nothing: the button follows what the video says, never what was pressed
    if (element.paused || element.ended) void element.play().catch(() => undefined);
    else element.pause();
  };

  const flipSound = (): void => {
    const element = video.current;
    if (!element || resting) return;
    // the video says it back (`volumechange`), and the button follows
    element.muted = !element.muted;
  };

  const seek = (moment: number): void => {
    const element = video.current;
    if (!element || resting || total === 0) return;
    element.currentTime = moment;
    setAt(moment);
  };

  const readTime = (event: SyntheticEvent<HTMLVideoElement>): void => {
    setAt(event.currentTarget.currentTime);
    setEnded(event.currentTarget.ended);
  };

  const readLength = (event: SyntheticEvent<HTMLVideoElement>): void => {
    const known = event.currentTarget.duration;
    if (Number.isFinite(known) && known > 0) setLength(known);
  };

  const refuse = (now: boolean): void => {
    setRefused(now);
    onRefused?.(now);
  };

  return (
    <div role="group" className={cn('flex flex-col gap-2', className)}>
      <div className="group/clip relative aspect-[9/16] w-full overflow-clip rounded-in bg-ink-900">
        {src ? (
          <video
            ref={video}
            src={src}
            poster={poster}
            autoPlay={autoPlay}
            muted={startMuted}
            loop={loop}
            playsInline
            preload="auto"
            tabIndex={-1}
            aria-hidden
            // a press on the picture plays and stops it too, for a pointer; the keyboard has the button
            onClick={toggle}
            onPlay={() => {
              setPlaying(true);
              setEnded(false);
            }}
            onPause={() => setPlaying(false)}
            onEnded={() => {
              setPlaying(false);
              setEnded(true);
            }}
            onWaiting={() => setWaiting(true)}
            onPlaying={() => setWaiting(false)}
            onCanPlay={() => setWaiting(false)}
            onTimeUpdate={readTime}
            onSeeked={readTime}
            onLoadedMetadata={readLength}
            onDurationChange={readLength}
            onVolumeChange={(event) => setMuted(event.currentTarget.muted)}
            onError={() => refuse(true)}
            onLoadedData={() => refuse(false)}
            className={cn('absolute inset-0 size-full object-cover', !resting && 'cursor-pointer')}
          />
        ) : (
          // eslint-disable-next-line @next/next/no-img-element -- reason: a still served as it is by the clips route; `/_next/image` returns the original file on Workers
          <img src={poster} alt="" className="absolute inset-0 size-full object-cover" />
        )}
        {children}

        {/* a dark veil keeps the top row readable on any frame */}
        <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-16 bg-gradient-to-b from-black/45 to-transparent" />
        <div className="absolute inset-x-2 top-2 flex items-center justify-between gap-2">
          {badge ? <span className="rounded-full bg-white px-2.5 py-1 text-xs font-semibold text-ink-900">{badge}</span> : <span />}
          {controls ? (
            <button
              type="button"
              onClick={flipSound}
              className="grid size-8 place-items-center rounded-full bg-ink-900/60 text-white transition-[background-color,transform] duration-150 ease-brand hover:bg-ink-900/80 focus-visible:outline-white active:scale-[0.94]"
            >
              <Icon name={muted ? 'volume-off' : 'volume'} size={15} />
              <span className="sr-only">{muted ? t('clips.player.soundOn') : t('clips.player.soundOff')}</span>
            </button>
          ) : null}
        </div>

        {controls ? (
          // in the middle, never over the whole picture: a control that covered the sound button would take its presses.
          // Out of sight while the clip plays, back under a pointer, a finger's stop or the keyboard's focus.
          <button
            type="button"
            onClick={toggle}
            className={cn(
              'absolute left-1/2 top-1/2 grid size-14 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-ink-900/60 text-white transition-[opacity,background-color,transform] duration-200 ease-brand hover:bg-ink-900/80 focus-visible:opacity-100 focus-visible:outline-white active:scale-[0.94] group-hover/clip:opacity-100',
              playing && !face.busy ? 'opacity-0' : 'opacity-100',
            )}
          >
            <Icon name={face.icon} size={24} className={face.busy ? 'animate-spin motion-reduce:animate-none' : undefined} />
            <span className="sr-only">{t(face.label)}</span>
          </button>
        ) : null}
      </div>

      {src ? (
        <div dir="ltr" className="flex items-center gap-2">
          <label htmlFor={placeId} className="sr-only">
            {t('clips.player.place')}
          </label>
          <input
            id={placeId}
            type="range"
            min={0}
            max={total}
            step={1}
            value={Math.floor(Math.min(at, total))}
            // `aria-disabled`, not `disabled`: a control that disables itself under the keyboard drops focus to the page
            aria-disabled={resting || total === 0 || undefined}
            aria-valuetext={positionWords(t, locale, { at, total, moving })}
            onChange={(event) => seek(Number(event.target.value))}
            onKeyDown={() => setMoving(true)}
            onFocus={() => setMoving(false)}
            onBlur={() => setMoving(false)}
            className="h-6 min-w-0 flex-1 cursor-pointer accent-ink-900 aria-disabled:cursor-not-allowed aria-disabled:opacity-45"
          />
          {/* the timeline says its place in words: the clock is for the eye */}
          <span aria-hidden className="ltr-num shrink-0 font-mono text-mono-sm tabular-nums text-ink-600">
            {duration(Math.min(at, total))} / {duration(total)}
          </span>
        </div>
      ) : null}
    </div>
  );
}
