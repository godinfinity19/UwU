'use client';

import { cn } from '@/lib/cn';
import { usePrefs } from '@/lib/prefs';
import { Glint } from '@/components/motion/Glint';
import { RevealBlock, RevealGroup, RevealItem } from '@/components/motion/Reveal';
import { ButtonLink } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';

import { IconTile } from '../IconTile';
import { MoreLink } from '../MoreLink';
import { CARD_PAD, SPACE, Section, SectionHead } from '../Section';
import { keepNamesWhole } from '../keep-names-whole';
import { SITE_URLS } from '../content';
import { faqCopy, type Faq as FaqItem } from '../faq';

/** The landing's five questions, the first one answered, with a way into the rest and a way to a person. */
export function Faq({ block = false }: { block?: boolean }) {
  const { locale } = usePrefs();
  const copy = faqCopy(locale);

  return (
    <Section id="faq" block={block ? 'faq' : undefined}>
      <div className={cn(SPACE.split, 'lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]')}>
        <div className={SPACE.column}>
          <SectionHead eyebrow={copy.eyebrow} title={copy.title} />
          <RevealBlock>
            <MoreLink href="/faq">{copy.more}</MoreLink>
          </RevealBlock>
          {/* a pane of its own, not a tile: it holds a glass button, and a box that holds glass inside a reveal must be glass
              itself to fade with it (globals.css, "reveals fade their parts") */}
          <RevealBlock delay={0.08}>
            <div className={cn('card relative isolate flex flex-col gap-4', CARD_PAD)}>
              <Glint />
              <div className="flex items-center gap-3">
                <IconTile name="chat" tone="ink" />
                <h3 className="text-sub font-semibold text-ink-900">{copy.ask.title}</h3>
              </div>
              <p className="text-body leading-relaxed text-ink-700">{copy.ask.body}</p>
              <ButtonLink href={`mailto:${SITE_URLS.email}`} variant="outline" iconAfter="arrow-right" className="self-start rtl:[&>svg]:-scale-x-100">
                {copy.ask.action}
              </ButtonLink>
            </div>
          </RevealBlock>
        </div>
        <FaqList items={copy.items} openFirst />
      </div>
    </Section>
  );
}

/**
 * Native `<details>`: keyboard, screen readers and find-in-page work with no
 * script, and every answer is in the HTML for a crawler whether or not it is open.
 * `openFirst` shows one answer from the start, so the block reads as answers,
 * not as a list of closed doors.
 */
export function FaqList({ items, openFirst = false }: { items: readonly FaqItem[]; openFirst?: boolean }) {
  return (
    <RevealGroup className={cn('flex flex-col', SPACE.cards)}>
      {items.map((item, i) => (
        <RevealItem key={item.q}>
          <details open={openFirst && i === 0} className="group card overflow-hidden p-0 [&_summary::-webkit-details-marker]:hidden">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-4 px-5 py-4 text-card font-semibold text-ink-900 transition-colors duration-150 ease-brand hover:bg-white/40">
              {item.q}
              <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-white/70 text-ink-600 shadow-hair transition-transform duration-240 ease-brand group-open:rotate-45">
                <Icon name="plus" size={14} />
              </span>
            </summary>
            <p className="px-5 pb-5 text-body leading-relaxed text-ink-600">{keepNamesWhole(item.a)}</p>
          </details>
        </RevealItem>
      ))}
    </RevealGroup>
  );
}
