'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';

import { NAV_LINKS } from './content';
import { cn } from '@/lib/cn';
import { ButtonLink } from '@/components/ui/Button';
import { Logomark } from '@/components/ui/Icon';

/**
 * The header — **one floating capsule**, which is the drawing's first and most
 * structural fact about this page.
 *
 * It is no longer a full-bleed bar with a hairline under it. The sketch draws a
 * single rounded container inset from all three edges, holding everything: the
 * logo at the inline start, the section links grouped a long way in from it, and
 * the two buttons pinned to the inline end. Measured off the drawing, where the
 * capsule spans 651 of the image's 714px:
 *
 *   height      4.45% of its own width, and 26 of its 29px go to the logo —
 *               the mark very nearly fills the capsule
 *   links       start 17% in from the logo and end at 55% of the capsule
 *   buttons     the last 25%, LOGIN inboard, TRY FREE outermost
 *
 * Everything it *wears* comes from the product, not from here: `bg-paper/85` over
 * a blur, and the border that only arrives past 18px of scroll, are the dashboard's
 * `Topbar` value for value — so the two headers are the same object in two shapes,
 * and arriving at the app from the site is not a border crossing. The one addition
 * is `shadow-hair` → `shadow-card`, because a capsule that floats has to cast
 * something; a bar welded to the top edge does not.
 *
 * **No wordmark beside the logo.** The sketch annotates that slot "Logo in Header"
 * and draws a circle, nothing else. The name is three storeys tall in the hero
 * directly underneath, and writing it twice inside 200px is how a header starts
 * looking like a placeholder.
 */
export function SiteNav() {
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 18);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  return (
    /* The capsule floats, so the sticky element is the *padding* and the pill is
       the object inside it. 12px of the page does scroll through the gap above it
       — that is what floating means, and it is why the pill carries its own blur
       instead of inheriting a bar's. */
    <header className="no-print sticky top-0 z-40 px-4 pt-3 lg:px-6">
      <div
        className={cn(
          'mx-auto flex h-[56px] max-w-shell items-center rounded-full border bg-paper/85 px-3 backdrop-blur-[12px] transition-[border-color,box-shadow] duration-240 ease-brand',
          scrolled ? 'border-ink-200 shadow-card' : 'border-ink-150 shadow-hair',
        )}
      >
        {/* 40 of 56px — the drawing's mark fills 90% of the capsule's height, and
            this is as close as it gets while leaving the pill a visible edge. */}
        <Link href="#top" aria-label="UwUMat9" className="shrink-0 rounded-full outline-offset-4">
          <Logomark size={40} />
        </Link>

        {/*
          The sketch's gap between the logo and the first link is 17% of the
          capsule. Taken literally at the shell's cap that is 230px, and at 230px
          the links stop reading as "the header's links" and start reading as a
          second, detached group adrift in the middle. So it is clamped: the
          proportion holds at the widths people actually browse at, and stops
          growing past 120px.
        */}
        <nav
          aria-label="أقسام الصفحة"
          className="hidden items-center gap-6 ps-[clamp(24px,7vw,120px)] md:flex"
        >
          {NAV_LINKS.map((l) => (
            <a
              key={l.href}
              href={l.href}
              className="text-body text-ink-600 transition-colors duration-150 ease-brand hover:text-ink-900"
            >
              {l.label}
            </a>
          ))}
        </nav>

        {/* Order is the drawing's: TRY FREE is the outermost thing on the row and
            LOGIN sits inboard of it. In a right-to-left flex row the *first* child
            is the rightmost, so putting login first is what pushes signup out. */}
        <div className="ms-auto flex shrink-0 items-center gap-2">
          <ButtonLink href="/login" variant="outline">
            دخول
          </ButtonLink>
          <ButtonLink href="/signup" variant="solid" icon="spark">
            ابدأ مجانًا
          </ButtonLink>
        </div>
      </div>
    </header>
  );
}
