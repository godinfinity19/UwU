'use client'

import { ExampleWorkspace } from '@/app/_site/ExampleWorkspace'
import { IconTile } from '@/app/_site/IconTile'
import { PageIntro } from '@/app/_site/PageIntro'
import { SPACE, Section, SectionHead } from '@/app/_site/Section'
import { SitePageShell } from '@/app/_site/SitePageShell'
import { SITE_URLS, builtNames, builtOrNames, siteCopy } from '@/app/_site/content'
import { useSiteLinks } from '@/app/_site/SiteLinks'
import { faqCopy } from '@/app/_site/faq'
import { keepNamesWhole } from '@/app/_site/keep-names-whole'
import { CallToAction } from '@/app/_site/sections/CallToAction'
import { FaqList } from '@/app/_site/sections/Faq'
import { STEPS } from '@/app/_site/sections/HowItWorks'
import { ModeCard } from '@/app/_site/sections/Servers'
import { cn } from '@/lib/cn'
import type { Locale } from '@/lib/i18n'
import { usePrefs, useT } from '@/lib/prefs'
import { RevealBlock, RevealGroup, RevealItem } from '@/components/motion/Reveal'
import { ButtonLink } from '@/components/ui/Button'
import { Icon } from '@/components/ui/Icon'

type Detail = { readonly body: string; readonly points: readonly [string, string, string] }

type HowCopy = {
  eyebrow: string
  title: string
  lede: string
  steps: { eyebrow: string; title: string; details: readonly [Detail, Detail, Detail] }
  where: { eyebrow: string; title: string; lede: string; own: { name: string; title: string; body: string; points: readonly [string, string, string] } }
  example: { eyebrow: string; title: string; lede: string }
}

const EN: HowCopy = {
  eyebrow: 'How it works',
  title: 'From a sentence to a running workflow, in three steps.',
  lede: 'You describe what should happen. We connect the engine, build and install the workflow, and give you a panel that shows every run.',
  steps: {
    eyebrow: 'The three steps',
    title: 'What you do, and what we do.',
    details: [
      {
        body: `Paste your ${builtOrNames('en')} address and an API key, or let us run a server for you. The connection is tested on the spot.`,
        points: ['The key is sealed with AES-256-GCM before it is stored', 'It is sent only to the address you entered', 'You can replace or remove it at any time'],
      },
      {
        body: 'Pick a ready workflow from the catalogue, or describe the job and we build it with you. It asks only for the access it needs.',
        points: ['Catalogue workflows install in one step as they ship', 'Custom workflows are designed and tested with you', 'Each one names the accounts it needs'],
      },
      {
        body: 'Every run reports its status, start and end to your panel, next to the workflows you built yourself.',
        points: ['Runs sync from the engine without their data', 'A failure shows the engine’s own words', 'Your team sees it by role: owner, admin, member, viewer'],
      },
    ],
  },
  where: {
    eyebrow: 'Where it runs',
    title: 'On your engine today. On ours when you would rather not run one.',
    lede: 'Both end in the same panel. The difference is who keeps the engine running.',
    own: {
      name: 'Your engine',
      title: 'You already run one',
      body: `Connect the ${builtNames('en')} account you have, keep building there, and let us install, watch and report.`,
      points: ['Built and working today', 'Your workflows stay yours', 'Remove the connection at any time'],
    },
  },
  example: {
    eyebrow: 'See it',
    title: 'What the panel looks like when it works.',
    lede: 'An invented business with three requests and the three workflows they became.',
  },
}

const AR: HowCopy = {
  eyebrow: 'كيف يعمل',
  title: 'من جملة إلى مسار عمل يعمل، في ثلاث خطوات.',
  lede: 'تشرح أنت ما يجب أن يحدث. ونربط نحن المحرّك، ونبني مسار العمل ونثبّته، ونعطيك لوحة تعرض كل تشغيل.',
  steps: {
    eyebrow: 'الخطوات الثلاث',
    title: 'ما تفعله أنت، وما نفعله نحن.',
    details: [
      {
        body: `الصق عنوان حسابك على ${builtOrNames('ar')} ومفتاح واجهته البرمجية، أو دعنا نشغّل لك خادمًا. ويُختبر الاتصال فورًا.`,
        points: ['يُختم المفتاح بـ AES-256-GCM قبل حفظه', 'ولا يُرسل إلا إلى العنوان الذي أدخلته', 'وتستطيع استبداله أو إزالته في أي وقت'],
      },
      {
        body: 'اختر مسار عمل جاهزًا من الكتالوج، أو اشرح المهمة ونبنيه معك. ولا يطلب إلا الصلاحيات التي يحتاجها.',
        points: ['مسارات الكتالوج تُثبَّت بخطوة واحدة كلما صدرت', 'والمسارات المخصّصة نصمّمها ونختبرها معك', 'وكل مسار يسمّي الحسابات التي يحتاجها'],
      },
      {
        body: 'كل تشغيل يُبلغ لوحتك بحالته وبدايته ونهايته، بجوار المسارات التي بنيتها بنفسك.',
        points: ['التشغيلات تُزامَن من المحرّك بلا بياناتها', 'والفشل يُعرض بكلمات المحرّك نفسه', 'ويراه فريقك بحسب الدور: مالك، ومدير، وعضو، ومشاهد'],
      },
    ],
  },
  where: {
    eyebrow: 'أين يعمل',
    title: 'على محرّكك اليوم. وعلى محرّكنا حين لا تريد تشغيل واحد.',
    lede: 'الطريقتان تنتهيان في اللوحة نفسها. الفرق هو من يُبقي المحرّك يعمل.',
    own: {
      name: 'محرّكك',
      title: 'لديك محرّك بالفعل',
      body: `اربط حسابك على ${builtNames('ar')}، وواصل البناء فيه، ودعنا نثبّت ونراقب ونُبلغ.`,
      points: ['مبنيّ ويعمل اليوم', 'مساراتك تبقى لك', 'أزِل الاتصال في أي وقت'],
    },
  },
  example: {
    eyebrow: 'شاهده',
    title: 'هكذا تبدو اللوحة حين يعمل.',
    lede: 'عمل افتراضي بثلاثة طلبات، والمسارات الثلاثة التي صارت منها.',
  },
}

const COPY: Record<Locale, HowCopy> = { en: EN, ar: AR }

/** How it works, as a page: the steps in full, where the workflows run, the example, and the engine questions. */
export function HowItWorksView() {
  const { locale } = usePrefs()
  const links = useSiteLinks()
  const t = useT()
  const site = siteCopy(locale)
  const copy = COPY[locale]
  const faq = faqCopy(locale)

  return (
    <SitePageShell body="sections">
      <PageIntro
        icon="automations"
        eyebrow={copy.eyebrow}
        title={copy.title}
        lede={copy.lede}
        actions={
          <>
            <ButtonLink href={links.signup} variant="solid" iconAfter="arrow-right" className="rtl:[&>svg]:-scale-x-100">
              {site.startFree}
            </ButtonLink>
            <ButtonLink href={SITE_URLS.contact} variant="outline">
              {t('action.contactSales')}
            </ButtonLink>
          </>
        }
      />

      <Section>
        <SectionHead eyebrow={copy.steps.eyebrow} title={copy.steps.title} />
        <RevealGroup className={cn('flex flex-col', SPACE.content, SPACE.cards)}>
          {STEPS.map((step, i) => {
            const detail = copy.steps.details[i]
            return (
              <RevealItem key={step.key}>
                <article className="card group grid gap-6 p-6 sm:p-8 lg:grid-cols-[auto_minmax(0,1fr)_minmax(0,1fr)] lg:items-start lg:gap-10">
                  <div className="flex items-center gap-4 lg:flex-col lg:items-start">
                    <IconTile name={step.icon} tone={i === 0 ? 'ink' : 'brand'} size="lg" />
                    <span className="ltr-num font-mono text-mono-lg font-semibold text-ink-600">{`0${i + 1}`}</span>
                  </div>
                  <div>
                    <h3 className="text-tile font-semibold text-ink-900">{t(step.key)}</h3>
                    <p className="mt-3 text-card leading-relaxed text-ink-600">{detail?.body}</p>
                  </div>
                  <ul className="flex flex-col gap-2.5">
                    {detail?.points.map((point) => (
                      <li key={point} className="flex items-start gap-2.5 text-body text-ink-700">
                        <Icon name="check" size={14} strokeWidth={2.4} className="mt-[3px] shrink-0 text-success-ink" />
                        {/* one flex item: a kept-whole name inside the text must not become an item of its own */}
                        <span>{keepNamesWhole(point)}</span>
                      </li>
                    ))}
                  </ul>
                </article>
              </RevealItem>
            )
          })}
        </RevealGroup>
      </Section>

      <Section>
        <SectionHead eyebrow={copy.where.eyebrow} title={copy.where.title} lede={copy.where.lede} />
        <RevealGroup className={cn('grid lg:grid-cols-2', SPACE.content, SPACE.cards)}>
          <RevealItem className="flex">
            <article className="card group flex w-full flex-col gap-4 p-6 sm:flex-row sm:gap-6">
              <IconTile name="engine" tone="ink" />
              <div className="min-w-0 flex-1">
                <p className="font-mono text-mono-sm uppercase text-ink-600 ltr:tracking-wide">{copy.where.own.name}</p>
                <h3 className="mt-1 text-tile font-semibold text-ink-900">{copy.where.own.title}</h3>
                <p className="mt-2 text-body leading-relaxed text-ink-600">{copy.where.own.body}</p>
                <ul className="mt-4 flex flex-wrap gap-2">
                  {copy.where.own.points.map((point, i) => (
                    <li
                      key={point}
                      className={cn(
                        'inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold',
                        i === 0 ? 'border border-success-line bg-success-wash text-success-ink' : 'glass-tile text-ink-800',
                      )}
                    >
                      <Icon name="check" size={11} strokeWidth={2.5} className={i === 0 ? undefined : 'text-success-ink'} />
                      {point}
                    </li>
                  ))}
                </ul>
              </div>
            </article>
          </RevealItem>
          <RevealItem className="flex">
            <ModeCard mode="managed" />
          </RevealItem>
        </RevealGroup>
      </Section>

      <Section>
        <div className={cn(SPACE.split, 'lg:grid-cols-[minmax(0,0.7fr)_minmax(0,1.3fr)]')}>
          <SectionHead eyebrow={copy.example.eyebrow} title={copy.example.title} lede={copy.example.lede} />
          <RevealBlock delay={0.06}>
            <ExampleWorkspace />
          </RevealBlock>
        </div>
      </Section>

      <Section>
        <div className={cn(SPACE.split, 'lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]')}>
          <SectionHead eyebrow={faq.eyebrow} title={faq.groups.engines.title} />
          <FaqList items={faq.groups.engines.items} />
        </div>
      </Section>

      <CallToAction />
    </SitePageShell>
  )
}
