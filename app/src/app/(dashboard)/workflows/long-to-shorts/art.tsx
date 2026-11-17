'use client';

import Image from 'next/image';
import { useEffect, useState } from 'react';

import { cn } from '@/lib/cn';
import { PLATFORM_DWELL_MS, PLATFORM_IDS, PLATFORMS, nextPlatform, type PlatformId } from '@/lib/platforms/brand';
import { usePlatformCycle } from '@/components/platforms/PlatformTheme';

import anchors from './lts-art.json';

/**
 * ── The page's pictures (the owner's frame-14 design, rebuilt in Blender 2026-11-17) ──
 *
 * Built and rendered from `app/scripts/lts-art/render.py`, never drawn by hand: a vertical short in front of the
 * long video it was cut from, two clips on the way between them; three clips fanned; the long video with its cuts
 * marked. One render per platform, lit in that platform's colours, cross-fading with the page's platform; only the
 * pictures the page has reached are fetched: every one shown so far, and the next a moment after the page starts
 * moving, so a reader who asked for less motion fetches one platform's pictures, never a second.
 *
 * No platform logo is rendered (W-38: a lit, turned or extruded copy of a logo is a redrawn one). Each picture
 * holds a plate square to the camera and the official file is laid on it here, at the place Blender measured
 * (`lts-art.json`, written by the render), so it sits on the plate as if printed there. In Arabic the picture is
 * mirrored and the plate's place with it (`inset-inline-start`); a logo is never mirrored. Decorative: the words
 * beside them say what each part does.
 */

type Anchor = { readonly x: number; readonly y: number; readonly w: number; readonly h: number; readonly radius: number };
type Piece = 'hero' | 'stack';

const SIZES = { hero: { width: 800, height: 600 }, stack: { width: 560, height: 560 }, screen: { width: 640, height: 480 } } as const;
const ANCHORS: Readonly<Record<Piece, Anchor>> = anchors;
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
function PlatformRenders({ piece, eager }: { piece: Piece; eager?: boolean }) {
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
function PlateLogo({ piece }: { piece: Piece }) {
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

/** Full automation's clips, fanned, with the platform's own logo on the front one. */
export function StackArt({ className }: { className?: string }) {
  return (
    <div aria-hidden className={cn('pointer-events-none relative aspect-square', className)}>
      <PlatformRenders piece="stack" />
      <PlateLogo piece="stack" />
    </div>
  );
}

/** One video by its link: the long video with its cuts marked, in YouTube's colours, as the source is YouTube. */
export function ScreenArt({ className }: { className?: string }) {
  return (
    <div aria-hidden className={cn('pointer-events-none relative aspect-[4/3]', className)}>
      <Image
        src="/brand/lts/screen-youtube.webp"
        alt=""
        width={SIZES.screen.width}
        height={SIZES.screen.height}
        unoptimized
        draggable={false}
        className="absolute inset-0 h-full w-full object-contain rtl:-scale-x-100"
      />
    </div>
  );
}
