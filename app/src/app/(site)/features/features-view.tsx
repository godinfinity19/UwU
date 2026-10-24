'use client'

import { CONTAINER, SectionHead } from '@/app/_site/Section'
import { SitePageShell } from '@/app/_site/SitePageShell'
import { CallToAction } from '@/app/_site/sections/CallToAction'
import { Capabilities } from '@/app/_site/sections/Capabilities'
import { Engines } from '@/app/_site/sections/Engines'
import { Servers } from '@/app/_site/sections/Servers'
import { Steps } from '@/app/_site/sections/Steps'
import { Templates } from '@/app/_site/sections/Templates'
import { cn } from '@/lib/cn'
import type { Locale } from '@/lib/i18n'
import { usePrefs } from '@/lib/prefs'

/** page-only copy, kept beside the only page that says it */
const INTRO: Record<Locale, { eyebrow: string; title: string; lede: string }> = {
  en: {
    eyebrow: 'Features',
    title: 'Everything the control plane does — and what it does not do yet.',
    lede: 'Each part below is marked built or Soon from the same registry the dashboard reads, so nothing on this page is sold before it works.',
  },
  ar: {
    eyebrow: 'المزايا',
    title: 'كل ما تفعله طبقة التحكم — وما لا تفعله بعد.',
    lede: 'كل جزء أدناه موسوم «مبنيّ» أو «قريبًا» من السجل نفسه الذي تقرؤه لوحة التحكم، فلا شيء في هذه الصفحة يُباع قبل أن يعمل.',
  },
}

/** The landing's working sections without the pitch around them: what exists, what is coming, how it fits. */
export function FeaturesView() {
  const { locale } = usePrefs()
  const intro = INTRO[locale]

  return (
    <SitePageShell body="sections">
      <div className={cn(CONTAINER, 'pt-12 lg:pt-20')}>
        <SectionHead eyebrow={intro.eyebrow} title={intro.title} lede={intro.lede} level="h1" />
      </div>
      <Capabilities />
      <Engines />
      <Steps />
      <Templates />
      <Servers />
      <CallToAction />
    </SitePageShell>
  )
}
