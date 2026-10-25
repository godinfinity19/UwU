'use client';

import type { ReactNode } from 'react';

import { cn } from '@/lib/cn';
import { RevealBlock } from '@/components/motion/Reveal';

import type { LandingBlock } from './content';

/**
 * The public site's rhythm, decided once: a 1180px column with a 20/32px gutter,
 * 128px between sections (160px from `lg`), and one head shape — eyebrow, title,
 * lede — so the sections read as one site rather than a row of landings.
 */
export const CONTAINER = 'mx-auto w-full max-w-[1180px] px-5 sm:px-8';

/** a landing block: 128px between blocks from `lg` (112px below), a little tighter than a page's sections, since nine follow each other */
const BLOCK_PAD = 'py-14 lg:py-16';

const PAD = {
  default: 'py-16 lg:py-20',
  /** the band after another band — half the gap, so two short sections do not float apart */
  tight: 'py-10 lg:py-14',
  /** a section that opens a page: the nav is already above it, so the top is shorter */
  page: 'pb-16 pt-10 lg:pb-20 lg:pt-14',
} as const;

/**
 * `block` makes the section one of the landing's blocks (ADR-084, ADR-088):
 * an id in `LANDING_BLOCKS`, a stop on the side index, and a column
 * (`data-stage`) that rises out of depth as the block comes up and recedes as
 * it goes, with the scroll itself (`globals.css`, "sections enter and leave").
 * The landing scrolls freely: a block is as tall as what it holds, on the same
 * rhythm as every other section — only the hero takes a screen of its own.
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
    <section id={id ?? block} data-block={block} className={cn(block && pad === 'default' ? BLOCK_PAD : PAD[pad], className)}>
      {/* `data-stage` is what moves when a landing block enters and leaves (globals.css, ADR-088) */}
      <div data-stage={block ? '' : undefined} className={CONTAINER}>
        {children}
      </div>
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
