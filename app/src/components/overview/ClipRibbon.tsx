'use client';

import Link from 'next/link';

import { cn } from '@/lib/cn';
import { useStudio } from '@/lib/studio/provider';
import { Icon } from '@/components/ui/Icon';

/**
 * The hero's turning ribbon — the newest clips the factory produced, as a real
 * 3D ring.
 *
 * ## Why this and not an abstract shape
 *
 * A hero decoration that means nothing is a hole in the page that costs bytes.
 * This one shows the product's actual output: each face is a real 9:16 poster
 * from a real clip, and clicking one opens the source it was cut from. It is
 * simultaneously the most on-brand image a short-form video product could put in
 * its hero and a shortcut to the thing the owner most often wants.
 *
 * ## How the 3D works
 *
 * Faces are laid out around a cylinder: each is rotated by `i × step` degrees and
 * pushed out along Z by the radius, so they end up evenly spaced around a ring
 * facing outwards. The chain that makes it real depth rather than a stack of flat
 * cards is `perspective` on the outer box + `transform-style: preserve-3d` on the
 * rotating one — break either and it silently collapses to 2D.
 *
 * The radius is derived from the face width and the count, not hard-coded: with
 * three faces a fixed radius leaves gaps, and with six it makes them intersect.
 *
 * ## What it refuses to do
 *
 * - **No placeholders.** It renders only clips that have a real signed poster; if
 *   fewer than three qualify it returns null and the hero is simply as it was. A
 *   ring of grey rectangles would be decoration pretending to be data.
 * - **Stops on hover** (`animation-play-state`), so a face can be read and
 *   clicked rather than chased.
 * - **Stops entirely under `prefers-reduced-motion`**, holding a readable angle
 *   instead of freezing mid-turn.
 * - **Hidden below `lg`.** On a narrow screen the hero's words are the content
 *   and this would push them off the fold.
 */
export function ClipRibbon() {
  const { view } = useStudio();

  /** Newest first, and only ones we can actually show a frame for. */
  const clips = [...view.clips.all]
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .filter((c) => Boolean(c.thumbnailUrl))
    .slice(0, 5);

  // Two faces is not a ring, it is a coin. Below three, show nothing.
  if (clips.length < 3) return null;

  const FACE_W = 92;
  const FACE_H = 164; // 9:16
  const step = 360 / clips.length;

  /**
   * Radius, with a floor.
   *
   * The apothem is the radius at which `n` faces of `FACE_W` sit exactly edge to
   * edge — correct for a solid prism, and wrong for what this is. At three faces
   * it works out to ~27px, which packs them into a tight triangle whose corners
   * visibly intersect under perspective. The floor keeps the faces apart so the
   * object reads as a carousel of separate cards, which is both prettier and what
   * a workspace with only a few clips will actually be showing.
   */
  const apothem = FACE_W / 2 / Math.tan(Math.PI / clips.length);
  const radius = Math.round(Math.max(150, apothem));

  return (
    <div
      aria-hidden
      /* aria-hidden: every clip here is reachable from /content and /studio, and
         a screen reader does not need a rotating carousel of the same links. */
      className="pointer-events-none absolute inset-y-0 end-8 hidden items-center lg:flex"
      style={{ perspective: '1000px', perspectiveOrigin: '50% 45%' }}
    >
      <div className="relative" style={{ width: FACE_W, height: FACE_H }}>
        <div
          className={cn(
            'absolute inset-0 animate-ribbon',
            'hover:[animation-play-state:paused]',
            'motion-reduce:animate-none',
          )}
          style={{ transformStyle: 'preserve-3d' }}
        >
          {clips.map((clip, i) => (
            <Link
              key={clip.id}
              href={`/studio/${clip.sourceId}`}
              tabIndex={-1}
              className="pointer-events-auto absolute inset-0 overflow-hidden rounded-lg border border-white/15 bg-ink-900 shadow-[0_10px_30px_rgb(0_0_0_/_0.45)] transition-[border-color] duration-240 ease-brand hover:border-white/45"
              style={{
                transform: `rotateY(${i * step}deg) translateZ(${radius}px)`,
                backfaceVisibility: 'hidden',
              }}
            >
              {/* eslint-disable-next-line @next/next/no-img-element -- reason: a
                  short-lived signed URL for a private object; next/image caches by
                  path and would bake in a signature that expires within the hour,
                  then serve a broken image from cache. */}
              <img
                src={clip.thumbnailUrl as string}
                alt=""
                loading="lazy"
                decoding="async"
                className="h-full w-full object-cover"
              />
              {/* Keeps the score legible over any frame, and gives the face the
                  same over-media scrim the rest of the product uses. */}
              <span aria-hidden className="scrim-poster absolute inset-x-0 bottom-0 h-1/2" />
              <span className="absolute bottom-[6px] end-[6px] flex items-center gap-[3px] font-mono text-mono-sm text-white/85">
                <Icon name="trending-up" size={10} />
                {clip.viralityScore}
              </span>
            </Link>
          ))}
        </div>
      </div>
    </div>
  );
}
