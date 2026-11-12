'use client'

import { IconTile } from '@/app/_site/IconTile'
import { PageIntro } from '@/app/_site/PageIntro'
import { SPACE, Section, SectionHead } from '@/app/_site/Section'
import { SitePageShell } from '@/app/_site/SitePageShell'
import { SITE_URLS, siteCopy } from '@/app/_site/content'
import { useSiteLinks } from '@/app/_site/SiteLinks'
import { CallToAction } from '@/app/_site/sections/CallToAction'
import { Templates } from '@/app/_site/sections/Templates'
import { cn } from '@/lib/cn'
import type { Locale } from '@/lib/i18n'
import { usePrefs, useT } from '@/lib/prefs'
import { RevealGroup, RevealItem } from '@/components/motion/Reveal'
import { ButtonLink } from '@/components/ui/Button'
import type { IconName } from '@/components/ui/Icon'

type Stage = { readonly icon: IconName; readonly title: string; readonly body: string }

type WorkflowsCopy = {
  eyebrow: string
  title: string
  lede: string
  custom: { eyebrow: string; title: string; lede: string; stages: readonly [Stage, Stage, Stage] }
}

const EN: WorkflowsCopy = {
  eyebrow: 'Workflows',
  title: 'Workflows for the work you repeat every day.',
  lede: 'The catalogue is being built, and every card says whether it is ready. Anything that is not in it, we build with you.',
  custom: {
    eyebrow: 'Custom workflows',
    title: 'How a workflow is made for you.',
    lede: 'Most businesses need something the catalogue does not have yet. This is how we make it.',
    stages: [
      { icon: 'chat', title: 'You describe the job', body: 'In plain words: what starts it, what should happen, and where the result goes. No forms to learn.' },
      { icon: 'tool', title: 'We design and test it', body: 'We build it on your engine, test it with you on real examples, and name every account it needs.' },
      { icon: 'activity', title: 'It runs, and you watch', body: 'It is installed where it runs and shows in your panel with every run, next to the rest of your workflows.' },
    ],
  },
}

const AR: WorkflowsCopy = {
  eyebrow: 'مسارات العمل',
  title: 'مسارات عمل للأعمال التي تكرّرها كل يوم.',
  lede: 'الكتالوج قيد البناء، وكل بطاقة تقول إن كانت جاهزة. وما ليس فيه نبنيه معك.',
  custom: {
    eyebrow: 'مسارات مخصّصة',
    title: 'كيف يُصنع مسار عمل لك.',
    lede: 'أغلب الأعمال تحتاج شيئًا لم يصل إلى الكتالوج بعد. وهكذا نصنعه.',
    stages: [
      { icon: 'chat', title: 'تشرح المهمة', body: 'بكلمات بسيطة: ما الذي يبدؤها، وما الذي يجب أن يحدث، وأين تذهب النتيجة. بلا نماذج تتعلّمها.' },
      { icon: 'tool', title: 'نصمّمه ونختبره', body: 'نبنيه على محرّكك، ونختبره معك على أمثلة حقيقية، ونسمّي كل حساب يحتاجه.' },
      { icon: 'activity', title: 'يعمل، وتراقبه', body: 'يُثبَّت حيث يعمل، ويظهر في لوحتك بكل تشغيلاته، بجوار بقية مساراتك.' },
    ],
  },
}

const COPY: Record<Locale, WorkflowsCopy> = { en: EN, ar: AR }

/** The whole catalogue, and how a custom workflow is made. */
export function CatalogueView() {
  const { locale } = usePrefs()
  const links = useSiteLinks()
  const t = useT()
  const site = siteCopy(locale)
  const copy = COPY[locale]

  return (
    <SitePageShell body="sections">
      <PageIntro
        icon="puzzle"
        eyebrow={copy.eyebrow}
        title={copy.title}
        lede={copy.lede}
        actions={
          <>
            <ButtonLink href={SITE_URLS.contact} variant="solid" iconAfter="arrow-right" className="rtl:[&>svg]:-scale-x-100">
              {t('action.contactSales')}
            </ButtonLink>
            <ButtonLink href={links.signup} variant="outline">
              {site.startFree}
            </ButtonLink>
          </>
        }
      />
      <Templates onward={false} />
      <Section>
        <SectionHead eyebrow={copy.custom.eyebrow} title={copy.custom.title} lede={copy.custom.lede} />
        <RevealGroup className={cn('grid lg:grid-cols-3', SPACE.content, SPACE.cards)}>
          {copy.custom.stages.map((stage, i) => (
            <RevealItem key={stage.title} className="flex">
              <article className="card group flex w-full flex-col p-6">
                <div className="flex items-center justify-between">
                  <IconTile name={stage.icon} tone={i === 0 ? 'ink' : 'brand'} />
                  <span className="ltr-num font-mono text-mono-lg font-semibold text-ink-600">{`0${i + 1}`}</span>
                </div>
                <h3 className="mt-4 text-sub font-semibold text-ink-900">{stage.title}</h3>
                <p className="mt-2 text-body leading-relaxed text-ink-600">{stage.body}</p>
              </article>
            </RevealItem>
          ))}
        </RevealGroup>
      </Section>
      <CallToAction />
    </SitePageShell>
  )
}
