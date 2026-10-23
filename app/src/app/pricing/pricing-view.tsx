'use client'

import { Section, SectionHead } from '@/app/_site/Section'
import { SitePageShell } from '@/app/_site/SitePageShell'
import { siteCopy } from '@/app/_site/content'
import { CallToAction } from '@/app/_site/sections/CallToAction'
import { FaqList } from '@/app/_site/sections/Faq'
import { Pricing } from '@/app/_site/sections/Pricing'
import { usePrefs } from '@/lib/prefs'

/** The landing's pricing section as a page, followed by the billing questions. */
export function PricingView() {
  const { locale } = usePrefs()
  const faq = siteCopy(locale).faq

  return (
    <SitePageShell body="sections">
      <Pricing as="page" />
      <Section pad="tight">
        <div className="grid gap-10 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]">
          <SectionHead eyebrow={faq.eyebrow} title={faq.groups.billing.title} />
          <FaqList items={faq.groups.billing.items} />
        </div>
      </Section>
      <CallToAction />
    </SitePageShell>
  )
}
