'use client';

import { motion, useScroll, useTransform } from 'framer-motion';
import { useEffect, useRef, useState, type RefObject } from 'react';

import { cn } from '@/lib/cn';
import { usePrefs } from '@/lib/prefs';
import { useReduce } from '@/components/motion/reduce';
import { BuildChip } from '@/components/ui/SoonBadge';

import { SITE_ENGINES, siteCopy } from '../content';
import type { EcoScene } from './scene';
import { ECO_STILL } from './still';

/** Where the live scene is allowed to start: a desktop with a pointer, a fast WebGL 2, and no data-saver. */
const LIVE_MEDIA = '(min-width: 1024px) and (pointer: fine)';

function canRunLive(): boolean {
  if (!window.matchMedia(LIVE_MEDIA).matches) return false;
  if ((navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData) return false;
  const probe = document.createElement('canvas');
  // `failIfMajorPerformanceCaveat`: a software renderer (no GPU, a blocklisted driver) gets the still instead
  const gl = probe.getContext('webgl2', { failIfMajorPerformanceCaveat: true });
  if (!gl) return false;
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  return true;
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
 * The hero's picture: the still first — it is what a phone, a slow GPU and the
 * reduced-motion setting keep — and, on a desktop, the live scene over it once
 * its first frame is drawn. Decorative (the words beside it carry the meaning),
 * so the picture is hidden from assistive tech; the engines it shows are listed
 * under it in words, with the registry's state.
 */
export function HeroVisual({ hero }: { hero: RefObject<HTMLElement | null> }) {
  const { locale } = usePrefs();
  const copy = siteCopy(locale).hero;
  const reduce = useReduce();
  const canvas = useRef<HTMLCanvasElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const [live, setLive] = useState(false);

  // the picture settles back as the hero leaves: smaller, lower, fainter
  const { scrollYProgress } = useScroll({ target: hero, offset: ['start start', 'end start'] });
  const scale = useTransform(scrollYProgress, [0, 1], [1, 0.86]);
  const y = useTransform(scrollYProgress, [0, 1], [0, 70]);
  const opacity = useTransform(scrollYProgress, [0, 0.9], [1, 0.35]);

  useEffect(() => {
    if (reduce) return undefined;
    let scene: EcoScene | null = null;
    let cancelled = false;
    let watch: IntersectionObserver | null = null;
    const onPointer = (event: PointerEvent): void => {
      scene?.setPointer((event.clientX / window.innerWidth) * 2 - 1, (event.clientY / window.innerHeight) * 2 - 1);
    };

    const cancelIdle = whenIdle(() => {
      if (cancelled || !canvas.current || !canRunLive()) return;
      import('./scene')
        .then(({ startEcoScene }) => {
          const target = canvas.current;
          if (cancelled || !target) return;
          scene = startEcoScene(target, {
            engines: SITE_ENGINES.map((e) => ({ letter: e.name.slice(0, 1).toUpperCase(), built: e.state === 'built' })),
            from: ECO_STILL.time,
          });
          watch = new IntersectionObserver(([entry]) => scene?.setVisible(Boolean(entry?.isIntersecting)));
          watch.observe(target);
          window.addEventListener('pointermove', onPointer, { passive: true });
          // the first frame is drawn on the next animation frame; cross-fade after it
          requestAnimationFrame(() => requestAnimationFrame(() => !cancelled && setLive(true)));
        })
        // the still stays: a tab left open across a deploy asks for a chunk that is gone (ISSUES INF-8), or the GPU refuses a context
        .catch((error: unknown) => console.warn('the live hero scene did not start; the still stays', error));
    });

    return () => {
      cancelled = true;
      cancelIdle();
      watch?.disconnect();
      window.removeEventListener('pointermove', onPointer);
      scene?.stop();
      scene = null;
      setLive(false);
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
          className={cn('absolute inset-0 h-full w-full select-none object-contain transition-opacity duration-700 ease-brand', live && 'opacity-0')}
        />
        <canvas ref={canvas} className={cn('absolute inset-0 h-full w-full opacity-0 transition-opacity duration-700 ease-brand', live && 'opacity-100')} />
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
