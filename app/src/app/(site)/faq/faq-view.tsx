'use client'

import { CONTAINER, SPACE, SectionHead } from '@/app/_site/Section'
import { SitePageShell } from '@/app/_site/SitePageShell'
import { faqCopy, faqSections } from '@/app/_site/faq'
import { CallToAction } from '@/app/_site/sections/CallToAction'
import { FaqList } from '@/app/_site/sections/Faq'
import { cn } from '@/lib/cn'
import { usePrefs } from '@/lib/prefs'

/**
 * Every question, by topic: the landing's five open the page as "Getting
 * started", then the groups (`faqSections` — the same list the page's
 * structured data is built from). One list component everywhere, so an answer
 * edited in `content.ts` changes on every page that shows it.
 */
export function FaqView() {
  const { locale } = usePrefs()
  const faq = faqCopy(locale)
  const groups = faqSections(locale)

  return (
    <SitePageShell body="sections">
      <div className={cn(CONTAINER, 'pt-8 lg:pt-12')}>
        <SectionHead eyebrow={faq.eyebrow} title={faq.title} level="h1" />
      </div>

      {/* the groups are blocks of their own: a block's gap apart, and the page head's gap to its content above them (ADR-090) */}
      <div className={cn(CONTAINER, 'flex flex-col gap-16 py-8 lg:gap-24 lg:py-12')}>
        {groups.map((group) => (
          <section key={group.id} id={group.id} aria-labelledby={`faq-${group.id}`} className={cn(SPACE.split, 'lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]')}>
            <h2 id={`faq-${group.id}`} className="text-site-title font-semibold text-ink-900 lg:sticky lg:top-28 lg:self-start">
              {group.title}
            </h2>
            <FaqList items={group.items} />
          </section>
        ))}
      </div>

      <CallToAction />
    </SitePageShell>
  )
}
