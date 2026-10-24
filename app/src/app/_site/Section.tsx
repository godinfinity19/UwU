'use client';

import type { ReactNode } from 'react';

import { cn } from '@/lib/cn';
import { RevealBlock } from '@/components/motion/Reveal';

import type { LandingBlock } from './content';

/**
 * The public site's rhythm, decided once: a 1180px column with a 20/32px gutter,
 * 80px between sections (112px from `lg`), and one head shape — eyebrow, title,
 * lede — so the sections read as one site rather than a row of landings.
 */
export const CONTAINER = 'mx-auto w-full max-w-[1180px] px-5 sm:px-8';

const PAD = {
  default: 'py-16 lg:py-20',
  /** the band after another band — half the gap, so two short sections do not float apart */
  tight: 'py-10 lg:py-14',
  /** a section that opens a page: the nav is already above it, so the top is shorter */
  page: 'pb-16 pt-10 lg:pb-20 lg:pt-14',
} as const;

/** a landing block is centred in a screen of its own, so its padding is only a floor for a short screen */
const BLOCK_PAD = 'py-16 lg:py-12';
const SCREEN = 'lg:flex lg:min-h-[calc(100svh-88px)] lg:flex-col lg:justify-center';

/**
 * `block` makes the section one of the landing's screens (ADR-084): a stop for
 * block-by-block scrolling (`globals.css`, the `data-snap` rule — desktop only,
 * never under reduced motion) and, on a desktop, at least one viewport tall
 * under the bar with its content centred in it. The last block sets `fill`
 * off: the footer shares its screen, and a screen-tall ask would leave a band
 * of empty sky above the footer.
 */
export function Section({
  id,
  block,
  fill = true,
  children,
  className,
  pad = 'default',
}: {
  id?: string;
  block?: LandingBlock;
  fill?: boolean;
  children: ReactNode;
  className?: string;
  pad?: keyof typeof PAD;
}) {
  return (
    <section id={id ?? block} data-block={block} className={cn(block ? BLOCK_PAD : PAD[pad], block && fill && SCREEN, className)}>
      <div className={CONTAINER}>{children}</div>
    </section>
  );
}

/**
 * `level="h1"` when the section opens a page of its own (pricing, the FAQ page),
 * so every page has exactly one `<h1>` without a second component to keep in step.
 * `aside` sits at the head's end on a wide screen — a link onward, usually.
 */
export function SectionHead({
  eyebrow,
  title,
  lede,
  align = 'start',
  level = 'h2',
  aside,
  className,
}: {
  eyebrow: string;
  title: string;
  lede?: string;
  align?: 'start' | 'center';
  level?: 'h1' | 'h2';
  aside?: ReactNode;
  className?: string;
}) {
  const Heading = level;
  const head = (
    <RevealBlock className={cn('max-w-[62ch]', align === 'center' && 'mx-auto text-center', !aside && className)}>
      <p className="eyebrow">{eyebrow}</p>
      <Heading
        className={cn(
          'mt-3 text-balance font-semibold text-ink-900',
          level === 'h1' ? 'text-site-hero' : 'text-site-title',
        )}
      >
        {title}
      </Heading>
      {lede ? <p className="mt-4 text-pretty text-site-lede text-ink-600">{lede}</p> : null}
    </RevealBlock>
  );
  if (!aside) return head;
  return (
    <div className={cn('flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between lg:gap-10', className)}>
      {head}
      <RevealBlock className="shrink-0 lg:pb-1">{aside}</RevealBlock>
    </div>
  );
}
