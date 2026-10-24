'use client';

import { usePrefs } from '@/lib/prefs';
import { RevealBlock, RevealGroup, RevealItem } from '@/components/motion/Reveal';
import { Icon } from '@/components/ui/Icon';

import { MoreLink } from '../MoreLink';
import { Section, SectionHead } from '../Section';
import { keepNamesWhole } from '../keep-names-whole';
import { faqCopy, type Faq as FaqItem } from '../faq';

/** The landing's five questions, with a way into the rest. */
export function Faq({ block = false }: { block?: boolean }) {
  const { locale } = usePrefs();
  const copy = faqCopy(locale);

  return (
    <Section id="faq" block={block ? 'faq' : undefined}>
      <div className="grid gap-10 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]">
        <div>
          <SectionHead eyebrow={copy.eyebrow} title={copy.title} />
          <RevealBlock className="mt-6">
            <MoreLink href="/faq">{copy.more}</MoreLink>
          </RevealBlock>
        </div>
        <FaqList items={copy.items} />
      </div>
    </Section>
  );
}

/**
 * Native `<details>`: keyboard, screen readers and find-in-page work with no
 * script, and every answer is in the HTML for a crawler whether or not it is open.
 */
export function FaqList({ items }: { items: readonly FaqItem[] }) {
  return (
    <RevealGroup className="flex flex-col gap-3">
      {items.map((item) => (
        <RevealItem key={item.q}>
          <details className="group card overflow-hidden p-0 [&_summary::-webkit-details-marker]:hidden">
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
