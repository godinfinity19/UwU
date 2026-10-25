'use client'

import { IconTile } from '@/app/_site/IconTile'
import { MoreLink } from '@/app/_site/MoreLink'
import { PageIntro } from '@/app/_site/PageIntro'
import { SPACE, Section, SectionHead } from '@/app/_site/Section'
import { SitePageShell } from '@/app/_site/SitePageShell'
import { COMMUNITY_SURFACES, SITE_URLS, registryItemName } from '@/app/_site/content'
import { faqCopy } from '@/app/_site/faq'
import { CallToAction } from '@/app/_site/sections/CallToAction'
import { cn } from '@/lib/cn'
import { stateOf } from '@/lib/engines/registry'
import type { Locale } from '@/lib/i18n'
import { usePrefs, useT } from '@/lib/prefs'
import { RevealBlock, RevealGroup, RevealItem } from '@/components/motion/Reveal'
import { ButtonLink } from '@/components/ui/Button'
import { Icon, type IconName } from '@/components/ui/Icon'
import { SoonBadge } from '@/components/ui/SoonBadge'
import { Uwu } from '@/components/uwu/Uwu'

const SURFACE_ICON: Record<(typeof COMMUNITY_SURFACES)[number], IconName> = { helpCenter: 'library', discord: 'chat' }

type CommunityCopy = {
  eyebrow: string
  title: string
  lede: string
  email: string
  today: { eyebrow: string; title: string; body: string; include: string; items: readonly [string, string, string] }
  coming: { eyebrow: string; title: string; lede: string; bodies: Record<(typeof COMMUNITY_SURFACES)[number], string> }
}

const EN: CommunityCopy = {
  eyebrow: 'Support & community',
  title: 'Help when you need it. People who build with you.',
  lede: 'Today, help comes by email from the person who builds the product. A help centre and a Discord community are on the way.',
  email: 'Email support',
  today: {
    eyebrow: 'Today',
    title: 'Write to us, and a builder answers.',
    body: 'Support@UwUMat9.com is read by the person who builds UwUMat9, so the answer comes from someone who can change the code.',
    include: 'A good first message has',
    items: ['The email your workspace uses', 'What you were doing when it went wrong', 'For an engine problem, the words the Engines page showed'],
  },
  coming: {
    eyebrow: 'Coming',
    title: 'A place to learn, and a place to talk.',
    lede: 'Both are shown here before they exist, locked and labelled Soon, like everything else we have not built yet.',
    bodies: {
      helpCenter: 'Guides for every engine and workflow, written for people who run a business, and searchable.',
      discord: 'Ask questions, share the workflows you built, and hear first what ships next.',
    },
  },
}

const AR: CommunityCopy = {
  eyebrow: 'الدعم والمجتمع',
  title: 'مساعدة حين تحتاجها. وأناس يبنون معك.',
  lede: 'اليوم تأتي المساعدة بالبريد من الشخص الذي يبني المنتج. ومركز للمساعدة ومجتمع على Discord في الطريق.',
  email: 'راسل الدعم',
  today: {
    eyebrow: 'اليوم',
    title: 'راسلنا، ويجيبك من يبني المنتج.',
    body: 'البريد Support@UwUMat9.com يقرؤه الشخص الذي يبني UwUMat9، فتأتيك الإجابة ممّن يستطيع تغيير الكود.',
    include: 'رسالتك الأولى الجيدة فيها',
    items: ['البريد الذي تستخدمه مساحة عملك', 'ما كنت تفعله حين حدثت المشكلة', 'وفي مشكلة المحرّك: الكلمات التي ظهرت في صفحة المحرّكات'],
  },
  coming: {
    eyebrow: 'قريبًا',
    title: 'مكان لتتعلّم، ومكان لتتحدّث.',
    lede: 'كلاهما معروض هنا قبل أن يوجد، مقفلًا بشارة «قريبًا»، مثل كل ما لم نبنِه بعد.',
    bodies: {
      helpCenter: 'أدلّة لكل محرّك ومسار عمل، مكتوبة لمن يدير عملًا، وقابلة للبحث.',
      discord: 'اسأل، وشارك المسارات التي بنيتها، واعرف أولًا ما الذي يصدر بعدها.',
    },
  },
}

const COPY: Record<Locale, CommunityCopy> = { en: EN, ar: AR }

/**
 * The support and community centre — what exists today (email to the builder)
 * and what is coming (a help centre, a Discord community), each of the two from
 * the registry with its Soon mark. One of the mascot's few places (ADR-084).
 */
export function CommunityView() {
  const { locale } = usePrefs()
  const t = useT()
  const copy = COPY[locale]
  const faq = faqCopy(locale)

  return (
    <SitePageShell body="sections">
      <PageIntro
        icon="chat"
        eyebrow={copy.eyebrow}
        title={copy.title}
        lede={copy.lede}
        actions={
          <>
            <ButtonLink href={`mailto:${SITE_URLS.email}`} variant="solid" icon="send">
              {copy.email}
            </ButtonLink>
            <MoreLink href="/faq">{faq.more}</MoreLink>
          </>
        }
        aside={
          <div className="hidden justify-center lg:flex">
            <Uwu state="welcome" size={196} label={t('mascot.welcome')} />
          </div>
        }
      />

      <Section>
        <div className={cn(SPACE.split, 'lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]')}>
          <SectionHead eyebrow={copy.today.eyebrow} title={copy.today.title} lede={copy.today.body} />
          <RevealBlock className="card group p-6 sm:p-8">
            <div className="flex items-center gap-3">
              <IconTile name="send" tone="ink" />
              <a href={`mailto:${SITE_URLS.email}`} className="text-tile font-semibold text-brand-600 hover:text-brand-700">
                <bdi>{SITE_URLS.email}</bdi>
              </a>
            </div>
            <p className="mt-6 eyebrow">{copy.today.include}</p>
            <ul className="mt-3 flex flex-col">
              {copy.today.items.map((item) => (
                <li key={item} className="rule-dotted flex items-start gap-3 py-3 text-body text-ink-700">
                  <Icon name="check" size={14} strokeWidth={2.4} className="mt-[3px] shrink-0 text-success-ink" />
                  {item}
                </li>
              ))}
            </ul>
          </RevealBlock>
        </div>
      </Section>

      <Section>
        <SectionHead eyebrow={copy.coming.eyebrow} title={copy.coming.title} lede={copy.coming.lede} />
        <RevealGroup className={cn('grid lg:grid-cols-2', SPACE.content, SPACE.cards)}>
          {COMMUNITY_SURFACES.map((id) => (
            <RevealItem key={id} className="flex">
              <article className="card group flex w-full flex-col gap-4 p-6 sm:flex-row sm:gap-6">
                <IconTile name={SURFACE_ICON[id]} tone={stateOf(id) === 'built' ? 'brand' : 'muted'} />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-3">
                    <h3 className="text-tile font-semibold text-ink-900">
                      <bdi>{registryItemName(id, locale)}</bdi>
                    </h3>
                    <SoonBadge id={id} />
                  </div>
                  <p className="mt-2 text-body leading-relaxed text-ink-600">{copy.coming.bodies[id]}</p>
                </div>
              </article>
            </RevealItem>
          ))}
        </RevealGroup>
      </Section>

      <CallToAction />
    </SitePageShell>
  )
}
