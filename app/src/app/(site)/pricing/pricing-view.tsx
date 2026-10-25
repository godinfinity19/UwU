'use client'

import { SPACE, Section, SectionHead } from '@/app/_site/Section'
import { SitePageShell } from '@/app/_site/SitePageShell'
import { faqCopy } from '@/app/_site/faq'
import { CallToAction } from '@/app/_site/sections/CallToAction'
import { FaqList } from '@/app/_site/sections/Faq'
import { Pricing } from '@/app/_site/sections/Pricing'
import { cn } from '@/lib/cn'
import { usePrefs } from '@/lib/prefs'

/** The landing's pricing section as a page, followed by the billing questions. */
export function PricingView() {
  const { locale } = usePrefs()
  const faq = faqCopy(locale)

  return (
    <SitePageShell body="sections">
      <Pricing as="page" />
      <Section>
        <div className={cn(SPACE.split, 'lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]')}>
          <SectionHead eyebrow={faq.eyebrow} title={faq.groups.billing.title} />
          <FaqList items={faq.groups.billing.items} />
        </div>
      </Section>
      <CallToAction />
    </SitePageShell>
  )
}
