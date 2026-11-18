'use client';

import Image from 'next/image';
import { useEffect, useRef, useState } from 'react';

import { cn } from '@/lib/cn';
import { usePrefs } from '@/lib/prefs';
import { RevealBlock } from '@/components/motion/Reveal';
import { Icon } from '@/components/ui/Icon';

import { MoreLink } from '../MoreLink';
import { CARD_PAD, SPACE, Section, SectionHead } from '../Section';
import { siteCopy } from '../content';
import { PARTNERS, bandSize, type Partner, type Standing } from '../partners';

/**
 * ── The companies that support UwUMat9, on the landing (ADR-123, ADR-124) ────
 *
 * Under the questions and above the last ask: the partners' logos in one moving band, the line that says every
 * partnership is non-exclusive, and the way to the partners page, where each partner is a card that says what it
 * makes, the program we hold and where it stands with the product today (`partners.ts`), linking to its own site.
 */

/** A standing's mark: its own colour on a dot beside the words, never the colour alone. */
const STANDING_DOT: Record<Standing, string> = {
  build: 'bg-success-lift',
  planned: 'bg-info-lift',
  program: 'bg-ink-400',
  inProduct: 'bg-brand-mark',
};

/** Where a partner stands with the product, as a capsule (the stamp's badge). */
export function StandingChip({ standing }: { standing: Standing }) {
  const { locale } = usePrefs();
  return (
    <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-ink-200 bg-white/70 px-2.5 py-[3px] text-xs font-medium text-ink-700">
      <span aria-hidden className={cn('size-1.5 rounded-full', STANDING_DOT[standing])} />
      {siteCopy(locale).partners.standing[standing]}
    </span>
  );
}

/**
 * A partner's name as the eye meets it: its official logo, in grey until the card is pointed at, once the file is in
 * the project; until then the name set in type, never a mark drawn to look like theirs.
 */
export function PartnerMark({ partner, size = 'lg' }: { partner: Partner; size?: 'lg' | 'md' }) {
  if (partner.logo) {
    return (
      <Image
        src={partner.logo.src}
        alt={partner.name}
        width={partner.logo.width}
        height={partner.logo.height}
        unoptimized
        className={cn('w-auto grayscale transition-[filter] duration-240 ease-brand group-hover:grayscale-0', size === 'lg' ? 'h-7' : 'h-5')}
      />
    );
  }
  return (
    <span dir="ltr" className={cn('align-page font-semibold text-ink-900', size === 'lg' ? 'text-page leading-none' : 'text-sub')}>
      {partner.name}
    </span>
  );
}

/** The arrow that says a link leaves the site, nudged toward where it goes as the card is pointed at. */
function LeavesSite({ className }: { className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        'grid size-8 shrink-0 place-items-center rounded-full border border-ink-150 bg-white/70 text-ink-600 transition-[transform,color,border-color] duration-240 ease-brand group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:border-ink-300 group-hover:text-ink-900 rtl:-scale-x-100 rtl:group-hover:-translate-x-0.5',
        className,
      )}
    >
      <Icon name="external" size={14} />
    </span>
  );
}

/**
 * One partner as a card: its number and what it works on, its name, what it makes, and at its foot the program we
 * hold and where it stands with the product. On the partners page (`detail`) it also says, in a sentence, what that
 * standing means for this partner, and carries its own address (`/partners#cartesia`).
 */
export function PartnerCard({ partner, index, detail = false }: { partner: Partner; index: number; detail?: boolean }) {
  const { locale } = usePrefs();
  const copy = siteCopy(locale).partners;
  return (
    <a
      id={detail ? partner.id : undefined}
      href={partner.url}
      target="_blank"
      rel="noopener noreferrer"
      className={cn('card group flex w-full scroll-mt-28 flex-col gap-4 rounded-card text-start', CARD_PAD)}
    >
      <span className="flex items-start justify-between gap-3">
        <span className="font-mono text-mono-sm uppercase text-ink-600 ltr:tracking-wide">
          <span className="ltr-num">{String(index + 1).padStart(2, '0')}</span> · {copy.categories[partner.category]}
        </span>
        <LeavesSite />
      </span>
      <span className="flex min-h-9 flex-col justify-center gap-1">
        <PartnerMark partner={partner} />
        {partner.company ? (
          <span dir="ltr" className="align-page text-xs font-medium text-ink-600">
            {partner.company}
          </span>
        ) : null}
      </span>
      <span className="text-body leading-relaxed text-ink-600">{partner.makes[locale]}</span>
      {detail ? <span className="text-body font-medium leading-relaxed text-ink-800">{partner.withUs[locale]}</span> : null}
      {/* the standing on the label's line, so a long program name wraps under it and every card's foot keeps one shape */}
      <span className="mt-auto flex flex-col gap-1.5 border-t border-ink-900/[0.06] pt-4">
        <span className="flex items-center justify-between gap-3">
          <span className="eyebrow">{copy.program}</span>
          <StandingChip standing={partner.standing} />
        </span>
        <span dir="ltr" className="align-page text-body font-semibold text-ink-900">
          {partner.program}
        </span>
      </span>
      <span className="sr-only">{copy.newTab}</span>
    </a>
  );
}

/** One partner in the band: its official logo, or its name set in type until the file is in the project. */
function BandLogo({ partner }: { partner: Partner }) {
  if (partner.logo) {
    const size = bandSize(partner.logo);
    return <Image src={partner.logo.src} alt="" width={size.width} height={size.height} unoptimized draggable={false} style={size} />;
  }
  return (
    <span dir="ltr" className="whitespace-nowrap text-tile font-semibold tracking-tight text-ink-900">
      {partner.name}
    </span>
  );
}

/**
 * ── The band (the owner's word of 2026-11-18, ADR-124) ────────────────────────
 *
 * The way a company shows who backs it: every partner's logo in one row that keeps moving, each in a slot of the same
 * size, grey until a pointer rests on it and in its own colours then; the row stops while a pointer is over it. It is
 * drawn twice so it can run without an end, and the drawing is a picture to a screen reader, which hears the names
 * from a list instead. Under reduced motion it stands still, once, wrapped and centred (`.partner-band` in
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
      <div aria-hidden className="partner-band-track flex w-max">
        {[0, 1].map((copy) => (
          <div key={copy} className="partner-band-run flex shrink-0">
            {PARTNERS.map((partner) => (
              <span key={partner.id} data-contrast="logo" className="partner-band-logo grid h-16 w-48 shrink-0 place-items-center">
                <BandLogo partner={partner} />
              </span>
            ))}
          </div>
        ))}
      </div>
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
