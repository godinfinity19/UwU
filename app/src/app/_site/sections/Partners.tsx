'use client';

import Image from 'next/image';
import { useEffect, useRef, useState, type CSSProperties } from 'react';

import { cn } from '@/lib/cn';
import { usePrefs } from '@/lib/prefs';
import { RevealBlock } from '@/components/motion/Reveal';
import { Icon } from '@/components/ui/Icon';

import { MoreLink } from '../MoreLink';
import { SPACE, Section, SectionHead } from '../Section';
import { siteCopy } from '../content';
import { PARTNERS, bandSize, wallSize, type Partner, type Standing } from '../partners';

/**
 * ── The companies that support UwUMat9, on the landing and on their page (ADR-123, ADR-124, ADR-125) ─────────
 *
 * On the landing, under the questions and above the last ask: the partners' logos in one moving band, the line that
 * says every partnership is non-exclusive, and the way to the partners page. On that page, the same logos as one
 * wall. What each partner is and where it stands comes from `partners.ts`.
 */

/** A standing's mark: its own colour on a dot beside the words, never the colour alone. */
const STANDING_DOT: Record<Standing, string> = {
  build: 'bg-success-lift',
  planned: 'bg-info-lift',
  program: 'bg-ink-400',
  inProduct: 'bg-brand-mark',
};

/**
 * A partner's official logo at a drawn size. A file the company publishes only in white is drawn in ink, since the
 * site's ground is light; the grey of the band and the wall comes from the element around it (`.partner-logo`).
 */
function PartnerLogoImage({
  partner,
  width,
  height,
  alt,
  className,
  style,
}: {
  partner: Partner;
  width: number;
  height: number;
  alt: string;
  className?: string;
  style?: CSSProperties;
}) {
  return (
    <Image
      src={partner.logo.src}
      alt={alt}
      width={width}
      height={height}
      unoptimized
      draggable={false}
      className={cn(partner.logo.white && 'brightness-0', className)}
      style={style}
    />
  );
}

/**
 * ── The band (the owner's word of 2026-11-18, ADR-124) ────────────────────────
 *
 * The way a company shows who backs it: every partner's logo in one row that keeps moving, each in a slot of the same
 * size and at one area, grey until a pointer rests on it and in its own colours then; the row stops while a pointer is
 * over it. It is drawn twice so it can run without an end, and the drawing is a picture to a screen reader, which hears
 * the names from a list instead. Under reduced motion it stands still, once, wrapped and centred (`.partner-band` in
 * `globals.css`).
 */
export function PartnerBand({ label }: { label: string }) {
  // a band that keeps moving stops while it is off the screen (UI Skills' fixing-motion-performance: pause what is
  // not seen); the stylesheet reads the attribute
  const band = useRef<HTMLDivElement>(null);
  const [seen, setSeen] = useState(true);
  useEffect(() => {
    const el = band.current;
    if (!el) return;
    const watch = new IntersectionObserver(([entry]) => setSeen(entry?.isIntersecting ?? true));
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  return (
    <div ref={band} data-unseen={seen ? undefined : ''} className="partner-band relative overflow-hidden">
      <ul aria-label={label} className="sr-only">
        {PARTNERS.map((partner) => (
          <li key={partner.id}>{partner.name}</li>
        ))}
      </ul>
      <div aria-hidden data-equal-logos="" className="partner-band-track flex w-max">
        {[0, 1].map((copy) => (
          <div key={copy} className="partner-band-run flex shrink-0">
            {PARTNERS.map((partner) => {
              const size = bandSize(partner.logo);
              return (
                <span key={partner.id} data-contrast="logo" className="partner-logo grid h-16 w-48 shrink-0 place-items-center">
                  <PartnerLogoImage partner={partner} width={size.width} height={size.height} alt="" style={size} />
                </span>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}

/** Where a partner stands, when it is more than a program we hold: a dot in the standing's colour and two words. */
function StandingNote({ standing, words }: { standing: Standing; words: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-600">
      <span aria-hidden className={cn('size-1.5 rounded-full', STANDING_DOT[standing])} />
      {words}
    </span>
  );
}

/**
 * ── The wall (the owner's word of 2026-11-19, ADR-125) ───────────────────────
 *
 * The partners page as large companies set theirs: every partner's official logo in one grid on hairlines, with no
 * box around any one of them, each at the same weight (`wallSize`; narrower screens draw all of them at one smaller
 * scale), grey until its cell is pointed at or focused. Under each logo, the program we hold by its own name, and the
 * partner's standing only where it is more than that program. A cell opens the partner's own site in a new tab and
 * carries the partner's own address (`/partners#cartesia`). The hairlines are the cells' own borders; the frame clips
 * the last column's and the last row's, so only the lines between cells and the two long rules show.
 */
export function PartnerWall({ label }: { label: string }) {
  const { locale } = usePrefs();
  const copy = siteCopy(locale).partners;
  return (
    <div className="overflow-hidden border-y border-ink-900/[0.08]">
      <ul aria-label={label} data-equal-logos="" className="-mb-px -me-px grid grid-cols-2 lg:grid-cols-4">
        {PARTNERS.map((partner) => {
          const size = wallSize(partner.logo);
          return (
            <li key={partner.id} className="border-b border-e border-ink-900/[0.08]">
              <a
                id={partner.id}
                href={partner.url}
                target="_blank"
                rel="noopener noreferrer"
                className="partner-cell group relative flex h-full scroll-mt-28 flex-col items-center gap-4 px-4 py-8 text-center transition-colors duration-240 ease-brand hover:bg-white/40 sm:px-6"
              >
                <span data-contrast="logo" className="partner-logo flex h-12 items-center justify-center">
                  <PartnerLogoImage
                    partner={partner}
                    width={size.width}
                    height={size.height}
                    alt={partner.name}
                    className="h-auto w-[calc(var(--logo-w)*0.75)] lg:w-[var(--logo-w)]"
                    style={{ '--logo-w': `${size.width}px` } as CSSProperties}
                  />
                </span>
                <span className="flex flex-col items-center gap-1.5">
                  <span dir="ltr" className="text-sm font-medium text-ink-700">
                    {partner.program}
                  </span>
                  {partner.standing === 'program' ? null : <StandingNote standing={partner.standing} words={copy.standing[partner.standing]} />}
                </span>
                <Icon
                  name="external"
                  size={14}
                  className="absolute end-4 top-4 text-ink-500 opacity-0 transition-opacity duration-240 ease-brand group-hover:opacity-100 group-focus-visible:opacity-100 rtl:-scale-x-100"
                />
                <span className="sr-only">{copy.newTab}</span>
              </a>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export function Partners({ block = false }: { block?: boolean }) {
  const { locale } = usePrefs();
  const copy = siteCopy(locale).partners;

  return (
    <Section id="partners" block={block ? 'partners' : undefined}>
      <SectionHead eyebrow={copy.eyebrow} title={copy.title} lede={copy.lede} aside={<MoreLink href="/partners">{copy.more}</MoreLink>} />
      <div className={cn(SPACE.content, SPACE.column)}>
        <RevealBlock>
          <PartnerBand label={copy.eyebrow} />
        </RevealBlock>
        <RevealBlock>
          <p className="max-w-[72ch] text-xs leading-relaxed text-ink-600">{copy.footnote}</p>
        </RevealBlock>
      </div>
    </Section>
  );
}
