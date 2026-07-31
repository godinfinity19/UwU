'use client';

import { motion } from 'framer-motion';
import Link from 'next/link';
import { useMemo } from 'react';

import { cn } from '@/lib/cn';
import { since } from '@/lib/format';
import { HERO_BEAT, HERO_LEAD } from '@/lib/motion';
import { usePrefs } from '@/lib/prefs';
import { useStudio } from '@/lib/studio/provider';
import { CoverImage } from '@/components/media/cover-image';
import { useReduce } from '@/components/motion/reduce';
import { Icon } from '@/components/ui/Icon';

/**
 * ════════════════════════════════════════════════════════════════════════════
 *  The hero's recent-video container — the last thing the factory actually made.
 * ════════════════════════════════════════════════════════════════════════════
 *
 * ## Why this replaced the three-card fan
 *
 * The fan showed the newest three clips as a deck that opened under the pointer.
 * It worked, and it answered the wrong question. The hero's job at that corner is
 * "did the machine produce anything, and what": one object, one poster, one line
 * of provenance. Three objects made the reader choose before they had been told
 * there was anything to choose between — and the choice was between three things
 * whose only visible difference was a thumbnail.
 *
 * `/content` and `/pipeline` are where a *set* of clips is browsed. This is a
 * receipt.
 *
 * ## The poster is the last clip, always, and it is never invented
 *
 * Newest by `createdAt` off the same snapshot every other container reads, so it
 * cannot disagree with the pipeline card two rows down. Three states, all real:
 *
 *  · **no clips at all** → renders nothing. The hero is already in its `setup`
 *    state in that case and is saying something more useful.
 *  · **a clip whose media has expired** → the R2 lifecycle deletes objects after
 *    ten days, so a presigned URL for an old key 404s. `CoverImage` catches the
 *    load failure and shows a tinted frame that says the preview expired. That is
 *    a true statement about storage, not a placeholder pretending to be a video.
 *  · **a clip with a live signed poster** → the frame itself.
 *
 * ## The motion is one gesture, not five
 *
 * A slow float at rest so the corner is alive; on approach the card lifts, the
 * poster pushes in slightly, and a single sheen crosses it. Everything else —
 * the halo, the play mark — responds to the same hover with colour and scale
 * rather than with a second movement. Under `prefers-reduced-motion` the float
 * and the sheen are gone and the card still lifts nothing: only colour changes.
 */

const CARD_W = 272;
const POSTER_W = 56;
const POSTER_H = 100;

/**
 * ⚠️ `Hero.tsx` reserves this column in its end-padding (`lg:pe-[320px]`), which
 * is `end-6` (24px) + this width + clearance. **Change `CARD_W` and that number
 * changes with it**, or the hero's copy slides underneath the card.
 */
export function RecentVideo() {
  const { view } = useStudio();
  const { locale } = usePrefs();
  const reduce = useReduce();

  const clip = useMemo(
    () => [...view.clips.all].sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0],
    [view.clips.all],
  );

  const source = useMemo(
    () => (clip ? view.data.sources.find((s) => s.id === clip.sourceId) : undefined),
    [clip, view.data.sources],
  );

  if (!clip) return null;

  const tint = source?.tint ?? '#D9542B';
  /* A clip whose source row was cleaned up is a real state — route to the
     library rather than to `/studio/undefined`. */
  const href = clip.sourceId ? `/studio/${clip.sourceId}` : '/content';
  const label = clip.title || clip.caption || 'أحدث مقطع';

  return (
    <motion.div
      /* `z-10` is load-bearing. The hero's content div comes later in the DOM and
         is positioned, so at the same z-index it paints over this — and padding
         still receives pointer events, which makes the card unreachable while it
         is perfectly visible. That exact bug shipped once on the deck this
         replaced; the fix is the stacking order, not the animation. */
      className="absolute end-6 top-[62px] z-10 hidden lg:block"
      style={{ width: CARD_W }}
      initial={reduce ? { opacity: 0, x: 0, y: 0, scale: 1 } : { opacity: 0, x: -34, y: 8, scale: 0.94 }}
      animate={{ opacity: 1, x: 0, y: 0, scale: 1 }}
      transition={
        reduce
          ? { duration: 0.42, delay: HERO_LEAD + HERO_BEAT * 2 }
          : { type: 'spring', stiffness: 260, damping: 26, mass: 0.8, delay: HERO_LEAD + HERO_BEAT * 2 }
      }
    >
      {/* The float lives on its own wrapper so it never shares a transform with
          the entrance above it or the hover lift below. */}
      <motion.div
        animate={reduce ? { y: 0 } : { y: [0, -6, 0] }}
        transition={reduce ? { duration: 0.3 } : { duration: 9, repeat: Infinity, ease: 'easeInOut' }}
      >
        <Link
          href={href}
          aria-label={`افتح ${label}`}
          /* The lift is withheld in code rather than cancelled by a
             `motion-reduce:` variant. Both rules would have the same specificity
             and Tailwind emits `motion-reduce` BEFORE `hover`, so the cancelling
             rule loses and the card lifts for exactly the people who asked it not
             to. Not rendering the class is the only version that is certainly
             right. */
          className={cn(
            'group/rv relative block overflow-hidden rounded-card border border-white/10 bg-ink-900/70 p-2 backdrop-blur-[8px] transition-[transform,border-color,box-shadow] duration-300 ease-brand hover:border-white/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white',
            !reduce && 'hover:-translate-y-1',
          )}
          style={{ boxShadow: '0 18px 44px -22px rgb(0 0 0 / 0.9)' }}
        >
          {/* ── the halo ────────────────────────────────────────────────────
              Tinted from the SOURCE video, so two clips cut from different
              uploads do not glow the same colour. It brightens on approach
              instead of moving, which keeps the gesture to one movement. */}
          <span
            aria-hidden
            className="pointer-events-none absolute inset-0 opacity-45 transition-opacity duration-420 ease-brand group-hover/rv:opacity-90"
            style={{
              background: `radial-gradient(120% 90% at 12% 0%, ${tint}59 0%, transparent 62%)`,
            }}
          />

          {/* ── the sheen ───────────────────────────────────────────────────
              One diagonal band crossing once per hover. Anchored with the
              PHYSICAL `left-0` and moved by a physical transform, so it sweeps
              the same way whatever `dir` says — a logical anchor here would give
              the two locales opposite sheens, which reads as a rendering fault
              rather than as a mirror. */}
          {!reduce ? (
            <span
              aria-hidden
              className="pointer-events-none absolute inset-y-0 left-0 w-1/3 -translate-x-[140%] skew-x-12 bg-gradient-to-r from-transparent via-white/15 to-transparent transition-transform duration-620 ease-brand group-hover/rv:translate-x-[380%]"
            />
          ) : null}

          <div className="relative flex items-center gap-3">
            {/* ── the poster ────────────────────────────────────────────── */}
            <span
              className="relative shrink-0 overflow-hidden rounded-lg ring-1 ring-white/15"
              style={{ width: POSTER_W, height: POSTER_H }}
            >
              <CoverImage
                src={clip.thumbnailUrl}
                alt=""
                className="h-full w-full object-cover transition-transform duration-620 ease-brand group-hover/rv:scale-[1.09]"
                fallback={
                  /* Not a grey box: the source's own tint, and a sentence that
                     says which of the two silences this is. */
                  <span
                    className="flex h-full w-full flex-col items-center justify-center gap-1 px-1 text-center"
                    style={{ backgroundImage: `linear-gradient(160deg, ${tint}4D, #18171A)` }}
                  >
                    <Icon name="film" size={13} className="text-white/60" />
                    <span className="text-mono-xs leading-tight text-white/60">
                      انتهت صلاحية المعاينة
                    </span>
                  </span>
                }
              />
              <span aria-hidden className="scrim-poster absolute inset-x-0 bottom-0 h-1/2" />

              {/* the play mark — scales rather than moves */}
              <span
                aria-hidden
                className="absolute inset-0 grid place-items-center"
              >
                <span className="grid h-6 w-6 place-items-center rounded-full bg-ink-900/55 ring-1 ring-white/30 backdrop-blur-[2px] transition-transform duration-300 ease-brand group-hover/rv:scale-110">
                  <svg viewBox="0 0 12 12" width="9" height="9" fill="currentColor" className="text-white ltr:rotate-180">
                    <path d="M9 6 3 9.5v-7L9 6Z" />
                  </svg>
                </span>
              </span>
            </span>

            {/* ── the words ─────────────────────────────────────────────── */}
            <span className="flex min-w-0 flex-1 flex-col gap-1 pe-1">
              <span className="eyebrow text-white/45">أحدث مقطع</span>

              {/* Two lines, then it stops. A caption is a paragraph in this
                  product; the card is a receipt, and the full text is one click
                  away at the other end of this link. */}
              <span className="line-clamp-2 text-body font-medium leading-snug text-white">
                {label}
              </span>

              <span className="mt-1 flex items-center gap-2 font-mono text-mono-sm text-white/50">
                <span className="tnum">{since(clip.createdAt, locale)}</span>
                <span aria-hidden className="h-[3px] w-[3px] rounded-full bg-white/25" />
                <span className="flex items-center gap-1">
                  <Icon name="trending-up" size={10} className="text-brand-lift/80" />
                  <span className="tnum">{clip.viralityScore}</span>
                </span>
              </span>
            </span>

            <Icon
              name="chevron-left"
              size={12}
              className="relative shrink-0 self-center text-white/30 transition-colors duration-240 ease-brand ltr:rotate-180 group-hover/rv:text-white/80"
            />
          </div>
        </Link>
      </motion.div>
    </motion.div>
  );
}
