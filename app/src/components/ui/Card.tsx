'use client';

import Link from 'next/link';
import type { PointerEvent as ReactPointerEvent, ReactNode } from 'react';

import { cn } from '@/lib/cn';

/**
 * The card is the only surface in the product. Two deliberate decisions:
 *
 *  1. Only *interactive* cards lift on hover. A static panel that rises when the
 *     cursor drifts over it is motion without meaning — it teaches the user that
 *     movement predicts nothing.
 *  2. `tone="ink"` is the accent surface. The wireframe's dark fills mark the
 *     hero card of a row; exactly one per row, never two side by side.
 */

type Tone = 'paper' | 'ink';

type BaseProps = {
  children: ReactNode;
  className?: string;
  tone?: Tone;
  /** kills the inner padding when the card owns a full-bleed medium */
  flush?: boolean;
};

/* `w-full flex-1` lets a card fill whichever grid/flex cell it is dropped into,
   so every card in a row ends up the same height without hard-coding one. */
const shell =
  'relative isolate flex w-full flex-1 flex-col rounded-card border transition-[box-shadow,border-color,transform] duration-240 ease-brand';

/* `surface-card` is the glass (fill, blur, light hairline, specular — see
   globals.css); `shadow-hair` adds the dark outer hairline so the pane's edge
   reads on a bright cloud as well as a tinted one. */
const toneClass: Record<Tone, string> = {
  paper: 'surface-card shadow-hair text-ink-900',
  ink: 'border-ink-900 bg-ink-850 text-white shadow-card on-ink',
};

export function Card({ children, className, tone = 'paper', flush = false }: BaseProps) {
  return (
    <section
      className={cn(
        shell,
        toneClass[tone],
        flush ? 'p-0' : 'p-5',
        className,
      )}
    >
      {children}
    </section>
  );
}

type LinkCardProps = BaseProps & {
  href: string;
  onPointerMove?: (e: ReactPointerEvent<HTMLElement>) => void;
  onPointerLeave?: (e: ReactPointerEvent<HTMLElement>) => void;
};

/**
 * A card that IS a link, rather than a card with a link stretched over it.
 *
 * The overlay approach looks tidier and is quietly broken: a positioned
 * `absolute inset-0` anchor paints above its static siblings, so it eats pointer
 * events that inner elements need (chart hover, poster hover) — while any inner
 * element that *is* positioned paints above the anchor and eats the click. One
 * element that is both the surface and the target has neither problem.
 *
 * Constraint: no interactive children. Nesting a button or a second anchor inside
 * an `<a>` is invalid HTML and unusable by keyboard. Cards that need inner links
 * use `<Card>` plus explicit row links instead.
 *
 * The link is named by what it shows — title, figure and the line under it — never
 * by a shorter `aria-label`: a label that drops the figure hides the one thing the
 * card says from a screen reader, and a voice user saying the words on screen
 * would not match it (WCAG 2.5.3).
 */
export function LinkCard({
  children,
  className,
  tone = 'paper',
  flush = false,
  href,
  onPointerMove,
  onPointerLeave,
}: LinkCardProps) {
  return (
    <Link
      href={href}
      onPointerMove={onPointerMove}
      onPointerLeave={onPointerLeave}
      className={cn(
        shell,
        toneClass[tone],
        flush ? 'p-0' : 'p-5',
        'group/card',
        tone === 'paper'
          ? 'hover:-translate-y-hair hover:shadow-card'
          : 'hover:-translate-y-hair hover:shadow-lift',
        className,
      )}
    >
      {children}
    </Link>
  );
}

export function CardHead({
  title,
  sub,
  children,
  id,
}: {
  title: ReactNode;
  sub?: ReactNode;
  children?: ReactNode;
  id?: string;
}) {
  return (
    <header className="mb-4 flex min-h-[30px] items-center justify-between gap-3">
      <div className="flex min-w-0 items-baseline gap-2">
        <h2 id={id} className="truncate text-card font-semibold">
          {title}
        </h2>
        {sub ? <span className="eyebrow shrink-0 whitespace-nowrap">{sub}</span> : null}
      </div>
      {children ? <div className="relative z-10 flex shrink-0 items-center gap-2">{children}</div> : null}
    </header>
  );
}

/** the small circular affordance in a KPI corner — echoes "this opens" */
export function GoDot({ tone = 'paper' }: { tone?: Tone }) {
  return (
    <span
      aria-hidden
      className={cn(
        'grid h-[26px] w-[26px] shrink-0 place-items-center rounded-full border transition-colors duration-240 ease-brand',
        tone === 'ink'
          ? 'border-white/30 text-white/70 group-hover/card:border-white/60 group-hover/card:text-white'
          : 'border-ink-200 text-ink-500 group-hover/card:border-brand-500 group-hover/card:text-brand-600',
      )}
    >
      <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M6.5 17.5 17.5 6.5" />
        <path d="M9 6.5h8.5V15" />
      </svg>
    </span>
  );
}
