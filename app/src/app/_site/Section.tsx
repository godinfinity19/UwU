'use client';

import type { ReactNode } from 'react';

import { cn } from '@/lib/cn';
import { RevealBlock } from '@/components/motion/Reveal';

/**
 * The public site's rhythm, decided once: a 1180px column with a 20/32px gutter,
 * 80px between sections (112px from `lg`), and one head shape — eyebrow, title,
 * lede — so eight sections read as one page rather than eight landings.
 */
export const CONTAINER = 'mx-auto w-full max-w-[1180px] px-5 sm:px-8';

const PAD = {
  default: 'py-16 lg:py-20',
  /** the band after another band — half the gap, so two short sections do not float apart */
  tight: 'py-10 lg:py-14',
  /** a section that opens a page: the nav is already above it, so the top is shorter */
  page: 'pb-16 pt-10 lg:pb-20 lg:pt-14',
} as const;

export function Section({
  id,
  children,
  className,
  pad = 'default',
}: {
  id?: string;
  children: ReactNode;
  className?: string;
  pad?: keyof typeof PAD;
}) {
  return (
    <section id={id} className={cn(PAD[pad], className)}>
      <div className={CONTAINER}>{children}</div>
    </section>
  );
}

/**
 * `level="h1"` when the section opens a page of its own (pricing, the FAQ page),
 * so every page has exactly one `<h1>` without a second component to keep in step.
 */
export function SectionHead({
  eyebrow,
  title,
  lede,
  align = 'start',
  level = 'h2',
  className,
}: {
  eyebrow: string;
  title: string;
  lede?: string;
  align?: 'start' | 'center';
  level?: 'h1' | 'h2';
  className?: string;
}) {
  const Heading = level;
  return (
    <RevealBlock className={cn('max-w-[62ch]', align === 'center' && 'mx-auto text-center', className)}>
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
}
