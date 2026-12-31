'use client';

import Image from 'next/image';
import { useEffect, useState, type CSSProperties } from 'react';

import { cn } from '@/lib/cn';
import { PLATFORM_DWELL_MS, PLATFORM_IDS, PLATFORMS, nextPlatform, type PlatformId } from '@/lib/platforms/brand';
import { usePlatformCycle } from '@/components/platforms/PlatformTheme';
import { Icon } from '@/components/ui/Icon';

import anchors from './lts-art.json';
import { trackBox, type Track } from './track';

/**
 * ── The page's pictures (the owner's frame-14 design, rebuilt in Blender 2026-11-17) ──
 *
 * Built and rendered from `app/scripts/lts-art/render.py`, never drawn by hand: a vertical short in front of the
 * long video it was cut from, two clips on the way between them; three clips fanned; the long video with its cuts
 * marked. One render per platform, lit in that platform's colours and casting no shadow (the owner's word of
 * 2026-11-17), cross-fading with the page's platform over a light in its colours; only the pictures the page has
 * reached are fetched: every one shown so far, and the next a moment after the page starts moving, so a reader who
 * asked for less motion fetches one platform's pictures, never a second.
 *
 * No platform logo is rendered (W-38: a lit, turned or extruded copy of a logo is a redrawn one). Each picture
 * holds a plate square to the camera and the official file is laid on it here, at the place Blender measured
 * (`lts-art.json`, written by the render), so it sits on the plate as if printed there. The long video's timeline
 * is measured the same way, and a playhead runs it (`ScreenSweep`). In Arabic a picture is mirrored and what lies
 * on it with it; a logo is never mirrored. Decorative: the words beside them say what each part does.
 */

type Anchor = { readonly x: number; readonly y: number; readonly w: number; readonly h: number; readonly radius: number };

const SIZES = { hero: { width: 800, height: 600 }, stack: { width: 560, height: 560 }, screen: { width: 640, height: 480 } } as const;
type Rendered = keyof typeof SIZES;
type Plated = 'hero' | 'stack';
const ANCHORS: Readonly<Record<Plated, Anchor>> = { hero: anchors.hero, stack: anchors.stack };
const TRACK: Track = anchors.screen;
/** The ground under a logo is inset from the plate's edge so the plate's own rim shows around it. */
const GROUND_INSET = 0.04;

/**
 * How long the shown platform stays alone before the next one's pictures are fetched: past the first commit, where
 * `moving` is still the server's guess (`useReduce()` reads the preference one commit later), and well before the
 * first swap.
 */
const PRELOAD_NEXT_AFTER_MS = PLATFORM_DWELL_MS / 4;

/** `was` with `ids` in it: the same set when nothing is new, so React keeps its render. */
function withPlatforms(was: ReadonlySet<PlatformId>, ids: readonly PlatformId[]): ReadonlySet<PlatformId> {
  return ids.every((id) => was.has(id)) ? was : new Set([...was, ...ids]);
}

/** The platforms whose pictures the page has asked for: every one shown so far, and the next once the page moves. */
function useReached(): ReadonlySet<PlatformId> {
  const { current, moving } = usePlatformCycle();
  const [reached, setReached] = useState<ReadonlySet<PlatformId>>(() => new Set([current]));
  useEffect(() => {
    setReached((was) => withPlatforms(was, [current]));
    if (!moving) return;
    // under reduced motion `moving` turns false one commit in, before this fires, and the cleanup clears it
    const timer = window.setTimeout(() => setReached((was) => withPlatforms(was, [nextPlatform(current)])), PRELOAD_NEXT_AFTER_MS);
    return () => window.clearTimeout(timer);
  }, [current, moving]);
  return reached;
}

/** A piece's render per platform, the one shown now in front; the others wait in place, so a swap never shifts. */
function PlatformRenders({ piece, eager }: { piece: Rendered; eager?: boolean }) {
  const { current } = usePlatformCycle();
  const reached = useReached();
  const size = SIZES[piece];
  return (
    <>
      {PLATFORM_IDS.filter((id) => reached.has(id)).map((id) => (
        <Image
          key={id}
          src={`/brand/lts/${piece}-${id}.webp`}
          alt=""
          width={size.width}
          height={size.height}
          unoptimized
          draggable={false}
          priority={eager && id === current}
          className={cn(
            'absolute inset-0 h-full w-full object-contain transition-opacity duration-700 ease-brand rtl:-scale-x-100',
            id === current ? 'opacity-100' : 'opacity-0',
          )}
        />
      ))}
    </>
  );
}

/** The platform's own logo on the picture's plate, on its ground (Snap's Ghost on Snap Yellow). */
function PlateLogo({ piece }: { piece: Plated }) {
  const { current } = usePlatformCycle();
  const anchor = ANCHORS[piece];
  const radius = ((anchor.radius - GROUND_INSET) / (1 - 2 * GROUND_INSET)) * 100;
  return (
    <span
      className="absolute"
      style={{ insetInlineStart: `${anchor.x * 100}%`, top: `${anchor.y * 100}%`, width: `${anchor.w * 100}%`, height: `${anchor.h * 100}%` }}
    >
      {PLATFORM_IDS.map((id) => {
        const brand = PLATFORMS[id];
        return (
          <span
            key={id}
            className={cn(
              'absolute grid place-items-center transition-opacity duration-700 ease-brand',
              id === current ? 'opacity-100' : 'opacity-0',
            )}
            style={{
              inset: `${GROUND_INSET * 100}%`,
              borderRadius: `${radius}%`,
              backgroundColor: brand.ground === '#FFFFFF' ? undefined : brand.ground,
            }}
          >
            <Image src={brand.logo} alt="" width={brand.width} height={brand.height} unoptimized draggable={false} className="h-[64%] w-[64%] object-contain" />
          </span>
        );
      })}
    </span>
  );
}

/**
 * The long video's timeline, run by a playhead once each platform's turn: every cut it reaches lights in the
 * platform's grade and lifts a clip. Keyed by the platform, so each turn runs afresh; still, the cuts lit and the
 * clips up (`lts-still`, and under less motion the stylesheet's own rule).
 */
function ScreenSweep() {
  const { current, moving } = usePlatformCycle();
  const box = trackBox(TRACK, SIZES.screen.height / SIZES.screen.width);
  const style = {
    left: `${box.left}%`,
    top: `${box.top}%`,
    width: `${box.width}%`,
    transform: `rotate(${box.angle}deg)`,
    '--lts-dwell': `${PLATFORM_DWELL_MS}ms`,
  } as CSSProperties;
  return (
    // mirrored with the picture in Arabic, so the line keeps to the timeline the picture holds
    <div className="absolute inset-0 rtl:-scale-x-100">
      <div key={moving ? current : 'still'} className={cn('lts-sweep absolute', !moving && 'lts-still')} style={style}>
        {TRACK.cuts.map(([start = 0, end = 0], i) => (
          // siblings, not nested: the cut settles a little faded, and a clip inside it would fade with it
          <span key={i}>
            <span className="lts-cut" style={{ left: `${start * 100}%`, width: `${(end - start) * 100}%`, '--at': start } as CSSProperties} />
            <span className="lts-clip platform-tile" style={{ left: `${((start + end) / 2) * 100}%`, '--at': start } as CSSProperties}>
              <Icon name="play" size={8} />
            </span>
          </span>
        ))}
        <span className="lts-playhead" />
      </div>
    </div>
  );
}

/** The header's picture, floating over a light in the platform's colours; it stills when the page is paused. */
export function HeroArt({ className }: { className?: string }) {
  const { moving } = usePlatformCycle();
  return (
    <div aria-hidden className={cn('pointer-events-none relative aspect-[4/3]', className)}>
      <div className="platform-glow absolute inset-[12%] rounded-full" />
      <div className={cn('absolute inset-0', moving && 'art-float')}>
        <PlatformRenders piece="hero" eager />
        <PlateLogo piece="hero" />
      </div>
    </div>
  );
}

/** Full automation's clips, fanned over a light in the platform's colours, its own logo on the front one. */
export function StackArt({ className }: { className?: string }) {
  return (
    <div aria-hidden className={cn('pointer-events-none relative aspect-square', className)}>
      <div className="platform-glow absolute inset-[18%] rounded-full" />
      <PlatformRenders piece="stack" />
      <PlateLogo piece="stack" />
    </div>
  );
}

/** One video by its file: the long video with its cuts, in the platform's colours, a playhead running its timeline. */
export function ScreenArt({ className }: { className?: string }) {
  const { moving } = usePlatformCycle();
  return (
    <div aria-hidden className={cn('pointer-events-none relative aspect-[4/3]', className)}>
      <div className="platform-glow absolute inset-[16%] rounded-full" />
      <div className={cn('absolute inset-0', moving && 'art-float')}>
        <PlatformRenders piece="screen" />
        <ScreenSweep />
      </div>
    </div>
  );
}
