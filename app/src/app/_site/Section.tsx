'use client';

import type { ReactNode } from 'react';

import { cn } from '@/lib/cn';
import { RevealBlock } from '@/components/motion/Reveal';

import type { LandingBlock } from './content';

/**
 * The public site's column, decided once: 1180px with a 20/32px gutter, and one
 * head shape (eyebrow, title, lede), so the sections read as one site rather
 * than a row of landings.
 */
export const CONTAINER = 'mx-auto w-full max-w-[1180px] px-5 sm:px-8';

/**
 * The site's spacing, by role (ADR-090). An 8px grid on which every role is at
 * least twice the one inside it, so what belongs together reads as one group
 * and the eye sees where one thing ends and the next begins (Gestalt proximity).
 * A block's head sits at the top of its column, where the eye enters it (the
 * F-pattern), never centred against a taller neighbour.
 *
 *   inside a head        eyebrow to title 12, title to lede 16 (`SectionHead`)
 *   inside a card        24 of padding, 16 between its parts (`CARD_PAD`)
 *   cards in a grid      16 apart (`SPACE.cards`)
 *   inside a column      32 from one group to the next (`SPACE.column`)
 *   head to its content  32 on a phone, 48 from `lg` (`SPACE.content`)
 *   a split block        the head column and the content 64 apart from `lg` (`SPACE.split`)
 *   block to block       64 on a phone, 96 from `lg`: each block's own padding (`PAD`)
 *
 * Under the bar, the first block (the hero, a page's intro) starts one block's
 * padding down, so the page opens on the same rhythm it keeps.
 */
export const SPACE = {
  column: 'flex flex-col gap-8',
  content: 'mt-8 lg:mt-12',
  split: 'grid gap-8 lg:gap-16 lg:items-start',
  cards: 'gap-4',
} as const;

/** a card's own padding on the site */
export const CARD_PAD = 'p-6';

const PAD = {
  /** half the gap between two blocks, on each side */
  default: 'py-8 lg:py-12',
  /** a band that belongs to the one above it (a page's questions under its sections): the gap of a head to its content */
  tight: 'pb-8 pt-0 lg:pb-12',
} as const;

/**
 * `block` makes the section one of the landing's blocks (ADR-084, ADR-088):
 * an id in `LANDING_BLOCKS`, a stop on the side index, and a column
 * (`data-stage`) that rises out of depth as the block comes up and recedes as
 * it goes, with the scroll itself (`globals.css`, "sections enter and leave").
 * The landing scrolls freely, and a block is as tall as what it holds, on the
 * same rhythm as every section of every page (`SPACE`, ADR-090).
 */
export function Section({
  id,
  block,
  children,
  className,
  pad = 'default',
}: {
  id?: string;
  block?: LandingBlock;
  children: ReactNode;
  className?: string;
  pad?: keyof typeof PAD;
}) {
  return (
    <section id={id ?? block} data-block={block} className={cn(PAD[pad], className)}>
      {/* `data-stage` is what moves when a landing block enters and leaves (globals.css, ADR-088) */}
      <div data-stage={block ? '' : undefined} className={CONTAINER}>
        {children}
      </div>
    </section>
  );
}

/**
 * `level="h1"` when the section opens a page of its own (pricing, the FAQ page),
 * so every page has exactly one `<h1>` without a second component to keep in step;
 * its gaps grow with its type. `badge` sits beside the eyebrow, where the eye
 * enters the head, so a section's state is read before its promise. `aside`
 * sits at the head's end on a wide screen, and under the lede on a phone: a
 * link onward, usually.
 */
export function SectionHead({
  eyebrow,
  title,
  lede,
  align = 'start',
  level = 'h2',
  badge,
  aside,
  className,
}: {
  eyebrow: string;
  title: string;
  lede?: string;
  align?: 'start' | 'center';
  level?: 'h1' | 'h2';
  badge?: ReactNode;
  aside?: ReactNode;
  className?: string;
}) {
  const Heading = level;
  const page = level === 'h1';
  const head = (
    <RevealBlock className={cn('max-w-[62ch]', align === 'center' && 'mx-auto text-center', !aside && className)}>
      {badge ? (
        <div className={cn('flex flex-wrap items-center gap-3', align === 'center' && 'justify-center')}>
          <p className="eyebrow">{eyebrow}</p>
          {badge}
        </div>
      ) : (
        <p className="eyebrow">{eyebrow}</p>
      )}
      <Heading className={cn('text-balance font-semibold text-ink-900', page ? 'mt-4 text-site-hero' : 'mt-3 text-site-title')}>{title}</Heading>
      {lede ? <p className={cn('text-pretty text-site-lede text-ink-600', page ? 'mt-6' : 'mt-4')}>{lede}</p> : null}
    </RevealBlock>
  );
  if (!aside) return head;
  return (
    <div className={cn('flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between lg:gap-10', className)}>
      {head}
      <RevealBlock className="shrink-0 lg:pb-1">{aside}</RevealBlock>
    </div>
  );
}
