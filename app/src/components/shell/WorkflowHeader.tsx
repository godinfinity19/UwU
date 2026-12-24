import Link from 'next/link';
import type { ReactNode } from 'react';

import { cn } from '@/lib/cn';
import { Icon } from '@/components/ui/Icon';

/**
 * A workflow's own page header, after the owner's frame-14 design (2026-11-16): where you are, then one paper band
 * with the workflow's tile, its name (the page's `h1`, which the top bar follows as it scrolls away) and its
 * sentence, the page's tabs under them, and its picture at the far side over a soft wave in the page's colour.
 * Every other page keeps `PageHeader`.
 */
export function WorkflowHeader({
  crumbs,
  title,
  lede,
  tile,
  art,
  children,
  className,
}: {
  crumbs: { label: string; parent: { href: string; label: string } };
  title: string;
  lede: ReactNode;
  tile: ReactNode;
  art?: ReactNode;
  /** the page's tabs, under the name */
  children?: ReactNode;
  className?: string;
}) {
  return (
    <header className={cn('flex flex-col gap-3', className)}>
      <nav aria-label={crumbs.label}>
        <ol className="flex flex-wrap items-center gap-1.5 text-body text-ink-600">
          <li>
            <Link href={crumbs.parent.href} className="rounded-in transition-colors duration-150 ease-brand hover:text-ink-900">
              {crumbs.parent.label}
            </Link>
          </li>
          <li aria-hidden className="grid place-items-center text-ink-500">
            <Icon name="chevron-right" size={13} className="rtl:rotate-180" />
          </li>
          <li aria-current="page" className="font-medium text-ink-900">
            {title}
          </li>
        </ol>
      </nav>
      <section
        aria-label={title}
        className={cn(
          'surface-paper brand-pattern relative isolate overflow-hidden rounded-shell px-5 py-6 sm:px-7 lg:px-8 lg:py-7',
          art ? 'min-[1400px]:pe-[350px] 2xl:pe-[380px]' : undefined,
        )}
      >
        <Wave />
        {/* the picture sits over the band at its far side and never makes it taller; it waits for a window wide
            enough to hold it beside the tabs in one row (they are about 600 pixels), and the tabs keep the room */}
        {art ? <div className="absolute inset-y-0 end-6 hidden w-[300px] items-center min-[1400px]:flex 2xl:end-10 2xl:w-[330px]">{art}</div> : null}
        <div className="relative">
          {/* on a phone the sentence takes the band's width under the tile and the name; wider, it sits under the name */}
          <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-4 sm:gap-x-5">
            <div className="sm:row-span-2">{tile}</div>
            <h1 className="text-page font-bold tracking-tight text-ink-900 sm:self-end sm:text-kpi xl:text-display">{title}</h1>
            <p className="col-span-2 mt-3 max-w-prose text-sub leading-relaxed text-ink-600 sm:col-span-1 sm:col-start-2 sm:mt-1.5 sm:self-start sm:text-lead">
              {lede}
            </p>
          </div>
          {children ? <div className="mt-6">{children}</div> : null}
        </div>
      </section>
    </header>
  );
}

/**
 * The soft wave behind the picture, in the page's colour. Its fill is a style, not an attribute: an SVG
 * attribute does not resolve `var()` (the reason the charts' axis ticks are typed colours).
 */
function Wave() {
  return (
    <svg aria-hidden viewBox="0 0 600 240" preserveAspectRatio="none" className="pointer-events-none absolute inset-y-0 end-0 -z-10 h-full w-[64%] rtl:-scale-x-100">
      <path d="M120 0C200 80 150 160 250 196C340 228 440 168 600 226V0Z" style={{ fill: 'var(--platform-wash)' }} />
      <path d="M270 0C310 64 280 126 352 156C424 186 508 128 600 156V0Z" style={{ fill: 'color-mix(in oklab, var(--platform-line) 55%, transparent)' }} />
    </svg>
  );
}
