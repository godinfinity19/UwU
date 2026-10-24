'use client';

import { motion, useScroll, useTransform } from 'framer-motion';
import { useEffect, useRef, useState, type RefObject } from 'react';

import { cn } from '@/lib/cn';
import { canPlayAlphaWebm } from '@/lib/media/alpha-video';
import { usePrefs } from '@/lib/prefs';
import { useReduce } from '@/components/motion/reduce';
import { BuildChip } from '@/components/ui/SoonBadge';

import { SITE_ENGINES, siteCopy } from '../content';
import { ECO_STILL } from './still';

/** Where the loop is allowed to start: a desktop with a pointer, no data-saver, and a browser that keeps VP9's alpha. */
const LIVE_MEDIA = '(min-width: 1024px) and (pointer: fine)';
/** How long the paused video takes to cover the still; it plays only once it does (the `duration-700` below). */
const COVER_MS = 700;

type Layer = 'still' | 'covering' | 'playing';

function canPlayLive(): boolean {
  if (!window.matchMedia(LIVE_MEDIA).matches) return false;
  if ((navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData) return false;
  return canPlayAlphaWebm();
}

/** A refused autoplay keeps the paused first frame, which is the still; a pause racing a play is routine. */
function playQuietly(video: HTMLVideoElement): void {
  video.play().catch((error: unknown) => {
    if (error instanceof DOMException && error.name === 'AbortError') return;
    console.warn('the hero loop did not play; its first frame, the still, stays', error);
  });
}

/** After the page has painted and gone quiet, not in the middle of it. */
function whenIdle(run: () => void): () => void {
  const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number; cancelIdleCallback?: (id: number) => void };
  if (w.requestIdleCallback && w.cancelIdleCallback) {
    const id = w.requestIdleCallback(run, { timeout: 1500 });
    return () => w.cancelIdleCallback?.(id);
  }
  const id = window.setTimeout(run, 400);
  return () => window.clearTimeout(id);
}

/**
 * The hero's picture: the still first — it is what a phone, Safari, a data-saver
 * and the reduced-motion setting keep — and, on a desktop once the page is idle,
 * the factory's loop over it. The paused video covers the still (its first frame
 * is the still), then plays, and pauses whenever it is off screen or the tab is
 * hidden. Decorative (the words beside it carry the meaning), so the picture is
 * hidden from assistive tech; the engines are listed under it in words, with the
 * registry's state.
 */
export function HeroVisual({ hero }: { hero: RefObject<HTMLElement | null> }) {
  const { locale } = usePrefs();
  const copy = siteCopy(locale).hero;
  const reduce = useReduce();
  const video = useRef<HTMLVideoElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const [layer, setLayer] = useState<Layer>('still');

  // the picture settles back as the hero leaves: smaller, lower, fainter
  const { scrollYProgress } = useScroll({ target: hero, offset: ['start start', 'end start'] });
  const scale = useTransform(scrollYProgress, [0, 1], [1, 0.86]);
  const y = useTransform(scrollYProgress, [0, 1], [0, 70]);
  const opacity = useTransform(scrollYProgress, [0, 0.9], [1, 0.35]);

  useEffect(() => {
    const element = video.current;
    if (reduce || !element) return undefined;
    let cancelled = false;
    let covered = false;
    let onScreen = false;
    let cover = 0;
    // play only while it can be seen: on screen, in a visible tab, and after it covers the still
    const sync = (): void => {
      if (!covered) return;
      if (onScreen && document.visibilityState === 'visible') playQuietly(element);
      else element.pause();
    };
    const onLoaded = (): void => {
      if (cancelled) return;
      setLayer('covering');
      cover = window.setTimeout(() => {
        covered = true;
        setLayer('playing');
        sync();
      }, COVER_MS);
    };
    // a file gone after a deploy (ISSUES INF-8) or a decoder that gives up: the still stays
    const onError = (): void => console.warn('the hero loop did not load; the still stays', element.error);
    const watch = new IntersectionObserver(([entry]) => {
      onScreen = Boolean(entry?.isIntersecting);
      sync();
    });

    const cancelIdle = whenIdle(() => {
      if (cancelled || !canPlayLive()) return;
      element.muted = true;
      element.addEventListener('loadeddata', onLoaded, { once: true });
      element.addEventListener('error', onError, { once: true });
      element.src = ECO_STILL.video;
      element.load();
      watch.observe(element);
      document.addEventListener('visibilitychange', sync);
    });

    return () => {
      cancelled = true;
      cancelIdle();
      window.clearTimeout(cover);
      watch.disconnect();
      document.removeEventListener('visibilitychange', sync);
      element.removeEventListener('loadeddata', onLoaded);
      element.removeEventListener('error', onError);
      element.pause();
      element.removeAttribute('src');
      element.load();
      setLayer('still');
    };
  }, [reduce]);

  return (
    <div className="flex flex-col items-center">
      <motion.div
        ref={frame}
        style={reduce ? undefined : { scale, y, opacity }}
        className="relative aspect-square w-full max-w-[300px] sm:max-w-[420px] lg:max-w-[560px]"
        aria-hidden
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- reason: a fixed still served as is; `/_next/image` returns the original file on Workers (CLAUDE.md, the Logomark note) */}
        <img
          src={ECO_STILL.large}
          srcSet={`${ECO_STILL.small} 640w, ${ECO_STILL.large} ${ECO_STILL.size}w`}
          sizes="(min-width: 1024px) 560px, (min-width: 640px) 420px, 300px"
          width={ECO_STILL.size}
          height={ECO_STILL.size}
          alt=""
          decoding="async"
          draggable={false}
          className={cn('absolute inset-0 h-full w-full select-none object-contain', layer === 'playing' && 'invisible')}
        />
        {/* the still stays opaque under the paused video until it is covered: fading both at once would thin the picture */}
        <video
          ref={video}
          muted
          loop
          playsInline
          preload="none"
          disablePictureInPicture
          width={ECO_STILL.size}
          height={ECO_STILL.size}
          className={cn(
            'absolute inset-0 h-full w-full select-none object-contain opacity-0 transition-opacity duration-700 ease-brand',
            layer !== 'still' && 'opacity-100',
          )}
        />
      </motion.div>

      <div className="mt-2 flex flex-col items-center gap-2">
        <p className="eyebrow">{copy.legend}</p>
        <ul className="flex flex-wrap justify-center gap-1.5">
          {SITE_ENGINES.map((engine) => (
            <li key={engine.id}>
              <BuildChip id={engine.id} name={engine.name} />
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
