'use client';

import { useEffect, useRef } from 'react';

import { SITE_ENGINES } from '@/app/_site/content';
import { ECO_STILL } from '@/app/_site/eco/still';

declare global {
  interface Window {
    /** set once the frame is drawn: the still as a WebP data address */
    __ecoStill?: string;
  }
}

/** `quality` is WebP's: the soft haze is most of the bytes, and it loses nothing visible at 0.7–0.8. */
export function EcoStill({ size, quality }: { size: number; quality: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    let stop: (() => void) | undefined;
    void import('@/app/_site/eco/scene').then(({ startEcoScene }) => {
      const target = canvas.current;
      if (!target) return;
      const scene = startEcoScene(target, {
        engines: SITE_ENGINES.map((e) => ({ letter: e.name.slice(0, 1).toUpperCase(), built: e.state === 'built' })),
        still: { time: ECO_STILL.time },
      });
      stop = scene.stop;
      window.__ecoStill = target.toDataURL('image/webp', quality);
    });
    return () => stop?.();
  }, [quality]);

  // the page is the canvas and nothing else: one device pixel per canvas pixel
  return <canvas ref={canvas} style={{ width: size, height: size, display: 'block' }} />;
}
