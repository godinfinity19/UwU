'use client'

import { CONTAINER, SectionHead } from '@/app/_site/Section'
import { SitePageShell } from '@/app/_site/SitePageShell'
import { FAQ_GROUPS, siteCopy } from '@/app/_site/content'
import { CallToAction } from '@/app/_site/sections/CallToAction'
import { FaqList } from '@/app/_site/sections/Faq'
import { cn } from '@/lib/cn'
import { usePrefs } from '@/lib/prefs'

/**
 * Every question, by topic: the landing's five open the page as "Getting
 * started", then the groups. One list component everywhere, so an answer
 * edited in `content.ts` changes on every page that shows it.
 */
export function FaqView() {
  const { locale } = usePrefs()
  const faq = siteCopy(locale).faq
  const groups = [
    { id: 'start', title: faq.start, items: faq.items },
    ...FAQ_GROUPS.map((id) => ({ id, ...faq.groups[id] })),
  ]

  return (
    <SitePageShell body="sections">
      <div className={cn(CONTAINER, 'pb-6 pt-12 lg:pt-20')}>
        <SectionHead eyebrow={faq.eyebrow} title={faq.title} level="h1" />
      </div>

      <div className={cn(CONTAINER, 'flex flex-col gap-14 pb-10 pt-8')}>
        {groups.map((group) => (
          <section key={group.id} id={group.id} aria-labelledby={`faq-${group.id}`} className="grid scroll-mt-24 gap-6 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]">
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
