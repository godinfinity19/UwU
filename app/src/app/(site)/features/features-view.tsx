'use client'

import { ExampleWorkspace } from '@/app/_site/ExampleWorkspace'
import { PageIntro } from '@/app/_site/PageIntro'
import { SPACE, Section, SectionHead } from '@/app/_site/Section'
import { SitePageShell } from '@/app/_site/SitePageShell'
import { siteCopy } from '@/app/_site/content'
import { useSiteLinks } from '@/app/_site/SiteLinks'
import { CallToAction } from '@/app/_site/sections/CallToAction'
import { Capabilities } from '@/app/_site/sections/Capabilities'
import { Engines } from '@/app/_site/sections/Engines'
import { Servers } from '@/app/_site/sections/Servers'
import { Templates } from '@/app/_site/sections/Templates'
import { cn } from '@/lib/cn'
import type { Locale } from '@/lib/i18n'
import { usePrefs } from '@/lib/prefs'
import { RevealBlock } from '@/components/motion/Reveal'
import { ButtonLink } from '@/components/ui/Button'

type ProductCopy = {
  eyebrow: string
  title: string
  lede: string
  example: { eyebrow: string; title: string; lede: string }
}

/** page-only copy, kept beside the only page that says it */
const EN: ProductCopy = {
  eyebrow: 'Product',
  title: 'Everything the control plane does, and what it does not do yet.',
  lede: 'Each part below is marked built or Soon from the same list the dashboard reads, so nothing on this page is sold before it works.',
  example: {
    eyebrow: 'Example',
    title: 'Three sentences in. Three workflows running.',
    lede: 'An invented business, so you can see the panel you would get. Switch between a store, a clinic and a creator.',
  },
}

const AR: ProductCopy = {
  eyebrow: 'المنتج',
  title: 'كل ما تفعله طبقة التحكم، وما لا تفعله بعد.',
  lede: 'كل جزء أدناه موسوم «مبنيّ» أو «قريبًا» من القائمة نفسها التي تقرؤها لوحة التحكم، فلا شيء في هذه الصفحة يُباع قبل أن يعمل.',
  example: {
    eyebrow: 'مثال',
    title: 'ثلاث جمل تدخل. وثلاثة مسارات تعمل.',
    lede: 'عمل افتراضي، لترى اللوحة التي ستحصل عليها. بدّل بين متجر وعيادة وصانع محتوى.',
  },
}

const COPY: Record<Locale, ProductCopy> = { en: EN, ar: AR }

/** The Product page: what the control plane is made of, each part with its state, and the example running. */
export function FeaturesView() {
  const { locale } = usePrefs()
  const links = useSiteLinks()
  const site = siteCopy(locale)
  const copy = COPY[locale]

  return (
    <SitePageShell body="sections">
      <PageIntro
        icon="layers"
        eyebrow={copy.eyebrow}
        title={copy.title}
        lede={copy.lede}
        actions={
          <>
            <ButtonLink href={links.signup} variant="solid" iconAfter="arrow-right" className="rtl:[&>svg]:-scale-x-100">
              {site.startFree}
            </ButtonLink>
            <ButtonLink href="/how-it-works" variant="outline">
              {site.seeHow}
            </ButtonLink>
          </>
        }
      />
      <Capabilities />
      <Engines onward={false} />
      <Section>
        <div className={cn(SPACE.split, 'lg:grid-cols-[minmax(0,0.7fr)_minmax(0,1.3fr)]')}>
          <SectionHead eyebrow={copy.example.eyebrow} title={copy.example.title} lede={copy.example.lede} />
          <RevealBlock delay={0.06}>
            <ExampleWorkspace />
          </RevealBlock>
        </div>
      </Section>
      <Templates limit={3} />
      <Servers />
      <CallToAction />
    </SitePageShell>
  )
}
