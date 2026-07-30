'use client';

import Link from 'next/link';

import { cn } from '@/lib/cn';
import { useStudio } from '@/lib/studio/provider';
import type { Tier } from '@/lib/types';
import { Icon } from '@/components/ui/Icon';

/**
 * Which package this workspace is on — a short, wide plate in the page header.
 *
 * ## What it is honest about
 *
 * It reads `settings.tier`, which migration 0012 introduced. Before that the
 * product had **no notion of a tier at all** — no table, no billing, no gate —
 * and the nearest column (`content_profile.current_plan`) holds a sentence about
 * the owner's posting workflow, not a package. So this plate reports one real
 * column and nothing more: it does not claim a limit, an expiry or an entitlement,
 * because none of those exist yet. When billing lands it writes to that column and
 * this keeps working unchanged.
 *
 * ## The three treatments — and what was wrong with the first version
 *
 * Each tier gets its own object and its own pattern, so the tiers are told apart
 * by *shape* and not only by a word: a colour-only difference disappears for a
 * colour-blind reader and in a greyscale screenshot.
 *
 *   free      ◇  an open outline, over a woven field
 *   creator   ✦  a filled mark, over a spark field
 *   business  ◆  a solid mark, over a faceted lattice
 *
 * The first version drew the free tier as **🎓 a graduation cap over a pattern
 * literally named `steps`**, documented in this very comment as "a stepped level
 * pattern". That turned a PACKAGE into a RANK — it told a customer who had not
 * bought anything that they were a beginner at level one, which is both untrue
 * and none of the product's business. A plan is a set of limits somebody chose
 * or has not chosen yet; it is not an achievement, and nothing here may imply
 * progress, seniority or a ladder.
 *
 * So the marks are now neutral geometry that reads as *more* rather than as
 * *further*: outline → filled → solid. The same escalation, none of the rank.
 *
 * All three sit on the same near-black gradient so they read as one component in
 * three states rather than three different components.
 */

type TierLook = {
  label: string;
  sub: string;
  glyph: string;
  /** the accent, always drawn at low alpha — the plate stays black-dominant */
  accent: string;
  pattern: 'weave' | 'sparks' | 'facets';
  sparkles: number;
};

const LOOK: Record<Tier, TierLook> = {
  free: {
    label: 'الباقة المجانية',
    /* was «تجربة» — a trial is a countdown, and this package does not expire */
    sub: 'الاشتراك',
    glyph: '◇',
    accent: '#8A8790',
    pattern: 'weave',
    sparkles: 3,
  },
  creator: {
    label: 'باقة المبدع',
    sub: 'الاشتراك',
    glyph: '✦',
    accent: '#D9542B',
    pattern: 'sparks',
    sparkles: 6,
  },
  business: {
    label: 'باقة الأعمال',
    sub: 'الاشتراك',
    glyph: '◆',
    accent: '#C9A227',
    pattern: 'facets',
    sparkles: 8,
  },
};

/**
 * The pattern classes, written out in full.
 *
 * `tier-pattern--${look.pattern}` looks equivalent and is not. These live in
 * `@layer components`, and Tailwind decides what to emit from that layer by
 * SCANNING THE SOURCE TEXT — a template literal produces a class that exists in
 * the markup and not in the stylesheet, so the pattern silently disappears while
 * typecheck, lint and build all stay green. `lib/series.ts` documents the same
 * trap for `bg-series-N`; this is that trap, and it shipped once before a live
 * check on the served CSS caught it.
 */
const PATTERN_CLASS: Record<TierLook['pattern'], string> = {
  weave: 'tier-pattern--weave',
  sparks: 'tier-pattern--sparks',
  facets: 'tier-pattern--facets',
};

/** Fixed offsets, not random: a re-render must not reshuffle the sparkles. */
const SPARKS = [
  { x: 14, y: 30, s: 3, d: 0 },
  { x: 33, y: 66, s: 2, d: 900 },
  { x: 52, y: 22, s: 2.5, d: 1800 },
  { x: 68, y: 58, s: 2, d: 400 },
  { x: 82, y: 34, s: 3, d: 2300 },
  { x: 26, y: 78, s: 2, d: 1400 },
  { x: 60, y: 82, s: 2.5, d: 2700 },
  { x: 91, y: 70, s: 2, d: 700 },
];

export function TierBadge() {
  const { view } = useStudio();
  const tier = view.data.settings.tier;
  const look = LOOK[tier];

  return (
    <Link
      href="/billing/credits"
      aria-label={`${look.label} — ${look.sub}`}
      className={cn(
        'tier-plate group/tier relative flex h-[52px] min-w-[232px] items-center gap-3 overflow-hidden rounded-full',
        'border border-white/10 ps-4 pe-5 text-white',
        'shadow-[0_2px_16px_rgb(0_0_0_/_0.35),inset_0_1px_0_rgb(255_255_255_/_0.07)]',
        'transition-[border-color,box-shadow] duration-240 ease-brand',
        'hover:border-white/25 hover:shadow-[0_4px_22px_rgb(0_0_0_/_0.45),inset_0_1px_0_rgb(255_255_255_/_0.10)]',
      )}
      style={{
        // Near-black, always. The accent only ever arrives at the tail and at low
        // alpha, so the three tiers stay recognisably the same object.
        backgroundImage: `linear-gradient(104deg, #0B0A0C 0%, #18171A 42%, #201F24 68%, ${look.accent}2E 100%)`,
        ['--tier-accent' as string]: look.accent,
      }}
    >
      {/* the pattern that makes the tier legible without reading the words */}
      <span aria-hidden className={cn('tier-pattern', PATTERN_CLASS[look.pattern])} />

      {/* the object, oversized and mostly off the plate — an artefact behind the
          label rather than an icon beside it */}
      <span
        aria-hidden
        className="tier-glyph pointer-events-none absolute -bottom-2 end-2 select-none text-[46px] leading-none opacity-[0.16] transition-[opacity,transform] duration-500 ease-brand group-hover/tier:scale-110 group-hover/tier:opacity-25"
      >
        {look.glyph}
      </span>

      {SPARKS.slice(0, look.sparkles).map((s) => (
        <span
          key={`${s.x}-${s.y}`}
          aria-hidden
          className="tier-spark"
          style={{
            insetInlineStart: `${s.x}%`,
            top: `${s.y}%`,
            width: s.s,
            height: s.s,
            animationDelay: `${s.d}ms`,
          }}
        />
      ))}

      <span className="tier-mark relative grid h-8 w-8 shrink-0 place-items-center rounded-full border border-white/15 bg-white/[0.06] text-base">
        {look.glyph}
      </span>

      <span className="relative flex min-w-0 flex-col leading-tight">
        <span className="font-mono text-mono-xs uppercase tracking-caps text-white/45">{look.sub}</span>
        <span className="truncate text-body font-semibold">{look.label}</span>
      </span>

      <Icon
        name="chevron-left"
        size={12}
        className="relative ms-auto shrink-0 text-white/35 transition-[transform,color] duration-240 ease-brand ltr:rotate-180 group-hover/tier:text-white/70"
      />
    </Link>
  );
}
