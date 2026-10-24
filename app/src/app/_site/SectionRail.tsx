'use client';

import { useEffect, useState } from 'react';

import { cn } from '@/lib/cn';
import { usePrefs } from '@/lib/prefs';

import { LANDING_BLOCKS, siteCopy, type LandingBlock } from './content';

/**
 * The landing's index, at the page's far edge on a wide screen (ADR-084): one
 * mark per block, the current one drawn long, its name shown on hover or focus.
 * It is how a visitor scrolling block by block knows where they are and how far
 * there is to go — and a way to jump. A `nav` with links, so the keyboard and a
 * screen reader use it like any other list of places.
 */
export function SectionRail() {
  const { locale } = usePrefs();
  const copy = siteCopy(locale).blocks;
  const [current, setCurrent] = useState<LandingBlock>('hero');

  useEffect(() => {
    const blocks = LANDING_BLOCKS.map((id) => document.getElementById(id)).filter((el): el is HTMLElement => el !== null);
    // a block is current while it crosses the middle of the window
    const watch = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) setCurrent(entry.target.id as LandingBlock);
        }
      },
      { rootMargin: '-45% 0px -50% 0px' },
    );
    for (const block of blocks) watch.observe(block);
    return () => watch.disconnect();
  }, []);

  return (
    <nav aria-label={copy.label} className="no-print fixed end-5 top-1/2 z-30 hidden -translate-y-1/2 xl:block">
      <ol className="flex flex-col items-end gap-1">
        {LANDING_BLOCKS.map((id) => {
          const active = id === current;
          return (
            <li key={id}>
              <a
                href={`#${id}`}
                aria-current={active ? 'location' : undefined}
                className="group/rail flex h-6 items-center gap-2.5 rounded-full ps-2 outline-offset-2"
              >
                <span className="pointer-events-none rounded-full bg-white/80 px-2 py-0.5 text-xs font-semibold text-ink-800 opacity-0 shadow-hair transition-opacity duration-150 ease-brand group-hover/rail:opacity-100 group-focus-visible/rail:opacity-100">
                  {copy.names[id]}
                </span>
                <span
                  aria-hidden
                  className={cn(
                    'h-[3px] w-6 rounded-full transition-[transform,background-color] duration-240 ease-brand ltr:origin-right rtl:origin-left',
                    active ? 'bg-brand-500' : 'scale-x-50 bg-ink-300 group-hover/rail:bg-ink-500',
                  )}
                />
              </a>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
