'use client';

import Image from 'next/image';
import { createContext, useContext, useEffect, useState, type CSSProperties, type ReactNode } from 'react';

import { cn } from '@/lib/cn';
import { PLATFORM_DWELL_MS, PLATFORM_IDS, PLATFORMS, nextPlatform, platformStyle, type PlatformId } from '@/lib/platforms/brand';
import { useReduce } from '@/components/motion/reduce';
import { Icon } from '@/components/ui/Icon';

/**
 * ── A page that wears the platforms its clips go to (the owner's word, 2026-11-16 and 17) ──
 *
 * The marks swap every few seconds and the page's grade glides to each platform's own colours (four stops, an
 * ink and a glyph colour, registered in `globals.css` so the colours themselves move).
 * It holds still for a reader who asked for less motion (on the first platform), while its tab is hidden, and
 * when the person pauses it: WCAG 2.2.2 asks that anything moving on its own for more than five seconds can be
 * stopped. Only colour and the marks move: nothing that holds glass fades (ADR-089).
 */

type Cycle = {
  readonly current: PlatformId;
  readonly paused: boolean;
  /** whether the marks are changing on their own right now */
  readonly moving: boolean;
  /** whether this reader may have them move at all (not under reduced motion) */
  readonly canMove: boolean;
  readonly toggle: () => void;
};

const CycleContext = createContext<Cycle | null>(null);

/** Whether the page's tab is the one the person is looking at. */
function usePageVisible(): boolean {
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    const read = () => setVisible(document.visibilityState === 'visible');
    read();
    document.addEventListener('visibilitychange', read);
    return () => document.removeEventListener('visibilitychange', read);
  }, []);
  return visible;
}

export function PlatformTheme({ children, className }: { children: ReactNode; className?: string }) {
  // what the tile renders (a button, or a plain tile) and the picture's float branch on this, so it must agree
  // with the server's render on the first client render: useReduce() reads the preference one commit later
  const canMove = !useReduce();
  const visible = usePageVisible();
  const [current, setCurrent] = useState<PlatformId>(PLATFORM_IDS[0]);
  const [paused, setPaused] = useState(false);
  const moving = canMove && visible && !paused;

  useEffect(() => {
    if (!moving) return;
    const timer = window.setInterval(() => setCurrent((id) => nextPlatform(id)), PLATFORM_DWELL_MS);
    return () => window.clearInterval(timer);
  }, [moving]);

  const shown = canMove ? current : PLATFORM_IDS[0];
  const style = platformStyle(shown) as CSSProperties;
  return (
    <CycleContext.Provider value={{ current: shown, paused, moving, canMove, toggle: () => setPaused((was) => !was) }}>
      <div data-platform={shown} className={cn('platform-theme', className)} style={style}>
        {children}
      </div>
    </CycleContext.Provider>
  );
}

export function usePlatformCycle(): Cycle {
  const cycle = useContext(CycleContext);
  if (!cycle) throw new Error('usePlatformCycle is used inside a PlatformTheme');
  return cycle;
}

/**
 * The platform's own logo, the one shown now; the others wait in place, so a swap is a cross-fade with no layout
 * shift and no file fetched late. Decorative: the words beside it say what it is for.
 */
export function PlatformMark({ size, className }: { size: number; className?: string }) {
  const { current } = usePlatformCycle();
  return (
    <span aria-hidden className={cn('relative inline-grid shrink-0 place-items-center', className)} style={{ width: size, height: size }}>
      {PLATFORM_IDS.map((id) => {
        const brand = PLATFORMS[id];
        const on = id === current;
        return (
          <Image
            key={id}
            src={brand.logo}
            alt=""
            width={brand.width}
            height={brand.height}
            unoptimized
            draggable={false}
            className={cn(
              // Tailwind 3 scales through `transform`: it moves with the fade, or the outgoing mark shrinks at once
              'absolute max-h-full w-full object-contain transition-[opacity,transform,filter] duration-300 [transition-timing-function:cubic-bezier(0.2,0,0,1)]',
              on ? 'scale-100 opacity-100 blur-0' : 'scale-[0.25] opacity-0 blur-[4px]',
            )}
          />
        );
      })}
    </span>
  );
}

/**
 * The mark on its ground (white, or the platform's own: Snap's Ghost on Snap Yellow), which also pauses and
 * resumes the swapping: the one way to stop it a keyboard and a finger can reach. Under reduced motion nothing
 * moves, so it is a plain tile.
 */
export function PlatformTile({ size, pauseLabel, playLabel, className }: { size: number; pauseLabel: string; playLabel: string; className?: string }) {
  const { paused, canMove, toggle } = usePlatformCycle();
  const tile = cn(
    'relative grid shrink-0 place-items-center rounded-card bg-[color:var(--platform-ground)] ring-1 ring-inset ring-[color:var(--platform-line)]',
    className,
  );
  const box = { width: size, height: size };
  if (!canMove) {
    return (
      <span className={tile} style={box}>
        <PlatformMark size={Math.round(size * 0.5)} />
      </span>
    );
  }
  return (
    <button
      type="button"
      onClick={toggle}
      aria-pressed={paused}
      aria-label={paused ? playLabel : pauseLabel}
      className={cn(tile, 'group transition-transform duration-150 ease-brand active:scale-[0.96]')}
      style={box}
    >
      <PlatformMark size={Math.round(size * 0.5)} />
      <span
        aria-hidden
        className={cn(
          'absolute -bottom-1 -end-1 grid h-6 w-6 place-items-center rounded-full bg-white text-ink-800 shadow-hair ring-2 ring-white transition-[opacity,scale] duration-200 ease-brand',
          paused ? 'scale-100 opacity-100' : 'scale-75 opacity-0 group-hover:scale-100 group-hover:opacity-100 group-focus-visible:scale-100 group-focus-visible:opacity-100',
        )}
      >
        <Icon name={paused ? 'play' : 'pause'} size={11} />
      </span>
    </button>
  );
}
