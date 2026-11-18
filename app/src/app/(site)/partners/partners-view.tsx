'use client'

import { useEffect, useId, useState } from 'react'

import { IconTile } from '@/app/_site/IconTile'
import { PageIntro } from '@/app/_site/PageIntro'
import { CARD_PAD, SPACE, Section, SectionHead } from '@/app/_site/Section'
import { SitePageShell } from '@/app/_site/SitePageShell'
import { LEGAL_NAME, SITE_URLS, siteCopy } from '@/app/_site/content'
import { FEATURED_PARTNERS, PARTNERS, PARTNER_CATEGORIES, partnersIn, type PartnerCategory } from '@/app/_site/partners'
import { CallToAction } from '@/app/_site/sections/CallToAction'
import { PartnerCard } from '@/app/_site/sections/Partners'
import { cn } from '@/lib/cn'
import { engineNamesIn, joinNames } from '@/lib/engines/names'
import type { Locale } from '@/lib/i18n'
import { usePrefs } from '@/lib/prefs'
import { RevealBlock, RevealGroup, RevealItem } from '@/components/motion/Reveal'
import { ButtonLink } from '@/components/ui/Button'
import type { IconName } from '@/components/ui/Icon'
import { Segmented } from '@/components/ui/Segmented'

/**
 * ── Partners (the owner's word of 2026-11-18, ADR-123) ───────────────────────
 *
 * Who supports UwUMat9 and how, for a visitor and for a program's reviewer: the company's record beside the opening,
 * then every partner (the grants that ask for attribution first), filtered by what they work on, each at its own
 * address so a program team can link straight to its entry; then the three kinds of partner we would like to hear
 * from, which is what this page said before; then a word to partner teams. What each partner is and where it
 * stands comes from `partners.ts`, which the landing's block reads too.
 */

/** The company's public record, as the Colorado registry holds it. */
const RECORD = {
  entityId: '20268277234',
  address: '1500 N Grant St Ste N, Denver, CO 80203, USA',
} as const

const MAIL = `mailto:${SITE_URLS.email}?subject=Partnership`

type Kind = 'hosting' | 'agencies' | 'vendors'
const KINDS: readonly { kind: Kind; icon: IconName }[] = [
  { kind: 'hosting', icon: 'server' },
  { kind: 'agencies', icon: 'team' },
  { kind: 'vendors', icon: 'engine' },
]

type PartnersCopy = {
  intro: { eyebrow: string; title: string; lede: string; write: string }
  record: {
    title: string
    company: string
    registered: string
    registeredIn: string
    entity: string
    address: string
    product: string
    partnerships: string
    nonExclusive: string
    contact: string
  }
  programs: { eyebrow: string; title: string; lede: string; filter: string; all: string }
  work: { eyebrow: string; title: string; lede: string; kinds: Record<Kind, { title: string; body: string }>; write: string }
  review: { eyebrow: string; title: string; body: string; addresses: string }
}

const EN = (soon: string): PartnersCopy => ({
  intro: {
    eyebrow: 'Partners',
    title: 'Who supports UwUMat9, and how.',
    lede: `${LEGAL_NAME} builds UwUMat9. Eight companies support it through their startup programs. Each card says what the company makes, which program we hold, and where it stands with the product today.`,
    write: 'Write to us',
  },
  record: {
    title: 'Company record',
    company: 'Company',
    registered: 'Registered in',
    registeredIn: 'Colorado, United States',
    entity: 'Entity ID',
    address: 'Registered address',
    product: 'Product',
    partnerships: 'Partnerships',
    nonExclusive: 'Non-exclusive',
    contact: 'Contact',
  },
  programs: {
    eyebrow: 'Programs',
    title: 'What each partner makes, and where it stands with us.',
    lede: 'The startup grants whose terms ask us to name them come first. Every card links to the company’s own site.',
    filter: 'Show partners by what they work on',
    all: 'All',
  },
  work: {
    eyebrow: 'Work with us',
    title: 'Three kinds of partner we would like to hear from.',
    lede: 'No partner program of ours is live yet. If you want to be early, write to us and tell us what you have in mind.',
    kinds: {
      hosting: {
        title: 'Hosting providers',
        body: 'Every managed server we offer is one we resell: on our own provider account, dedicated to one customer, billed month by month, with n8n installed and run by us. We would like to hear from providers whose reseller terms and provisioning APIs make that work in more regions.',
      },
      agencies: {
        title: 'Agencies and automation builders',
        body: 'If you build automations for clients, UwUMat9 can do the parts that repeat on every project: connecting the engine, asking for exactly the permissions a workflow needs, and giving your client a simple panel that shows it running.',
      },
      vendors: {
        title: 'Engine and app vendors',
        body: `Each engine is one adapter behind one port. Next on the roadmap: ${soon}. Apps join as capability slots a workflow can ask for. If you maintain one of them, we would like to get the integration right with you.`,
      },
    },
    write: 'Write to us about a partnership',
  },
  review: {
    eyebrow: 'For partner teams',
    title: 'Checking an attribution?',
    body: `Each partner has its own address on this page, so a program team can link straight to its entry. If anything here should read differently, write to ${SITE_URLS.email} and we will correct it.`,
    addresses: 'Addresses on this page',
  },
})

const AR = (soon: string): PartnersCopy => ({
  intro: {
    eyebrow: 'الشركاء',
    title: 'من يدعم UwUMat9، وكيف.',
    lede: `تبني شركة ${LEGAL_NAME} منتج UwUMat9، وتدعمه ثماني شركات ببرامجها للشركات الناشئة. تقول كل بطاقة ماذا تصنع الشركة، وأيّ برامجها نحن فيه، وأين تقف من المنتج اليوم.`,
    write: 'راسلنا',
  },
  record: {
    title: 'سجلّ الشركة',
    company: 'الشركة',
    registered: 'مسجّلة في',
    registeredIn: 'كولورادو، الولايات المتحدة',
    entity: 'رقم الكيان',
    address: 'العنوان المسجّل',
    product: 'المنتج',
    partnerships: 'الشراكات',
    nonExclusive: 'غير حصرية',
    contact: 'التواصل',
  },
  programs: {
    eyebrow: 'البرامج',
    title: 'ماذا يصنع كل شريك، وأين يقف معنا.',
    lede: 'تأتي أولًا منح الشركات الناشئة التي تطلب شروطها أن نذكرها. وكل بطاقة تفتح موقع الشركة نفسها.',
    filter: 'اعرض الشركاء حسب مجال عملهم',
    all: 'الكل',
  },
  work: {
    eyebrow: 'اعمل معنا',
    title: 'ثلاثة أنواع من الشركاء نودّ أن نسمع منهم.',
    lede: 'لا يوجد برنامج شراكة لدينا مفعّل بعد. وإن أردت أن تكون من الأوائل، راسلنا وأخبرنا بما تفكّر فيه.',
    kinds: {
      hosting: {
        title: 'مزوّدو الاستضافة',
        body: 'كل خادم مُدار نقدّمه خادم نعيد بيعه: على حسابنا لدى المزوّد، مخصّص لعميل واحد، يُفوتَر شهرًا بشهر، وعليه n8n نثبّته ونديره. ونرحّب بالمزوّدين الذين تسمح شروط إعادة البيع وواجهات التجهيز لديهم بذلك في مناطق أكثر.',
      },
      agencies: {
        title: 'الوكالات وبُناة الأتمتة',
        body: 'إن كنت تبني أتمتة لعملائك، يستطيع UwUMat9 أن يتولّى الأجزاء التي تتكرّر في كل مشروع: ربط المحرّك، وطلب الصلاحيات التي يحتاجها المسار بالضبط، ومنح عميلك لوحة بسيطة تُريه المسار وهو يعمل.',
      },
      vendors: {
        title: 'مطوّرو المحرّكات والتطبيقات',
        body: `كل محرّك هو موصّل واحد خلف منفذ واحد. التالي على خارطة الطريق: ${soon}. والتطبيقات تنضمّ كفتحات قدرات يطلبها المسار. إن كنت تطوّر أحدها، نودّ أن نبني التكامل معك بشكل صحيح.`,
      },
    },
    write: 'راسلنا بشأن شراكة',
  },
  review: {
    eyebrow: 'لفرق الشركاء',
    title: 'تتحقّق من ذكر برنامجك؟',
    body: `لكل شريك عنوان خاص به في هذه الصفحة، ليصل فريق البرنامج إلى بطاقته مباشرة. وإن كان شيء هنا يجب أن يُكتب بشكل آخر، راسلنا على ${SITE_URLS.email} ونصحّحه.`,
    addresses: 'العناوين في هذه الصفحة',
  },
})

const COPY: Record<Locale, (soon: string) => PartnersCopy> = { en: EN, ar: AR }

type Filter = PartnerCategory | 'all'

export function PartnersView() {
  const { locale } = usePrefs()
  const shared = siteCopy(locale).partners
  const copy = COPY[locale](joinNames(engineNamesIn('soon'), locale))
  const panelId = useId()
  const tabsId = useId()
  const [filter, setFilter] = useState<Filter>('all')
  const shown = partnersIn(filter)

  // a partner's address shows its card whatever the filter: a program team's link never lands on nothing
  useEffect(() => {
    const showAll = (): void => {
      if (PARTNERS.some((partner) => `#${partner.id}` === window.location.hash)) setFilter('all')
    }
    window.addEventListener('hashchange', showAll)
    return () => window.removeEventListener('hashchange', showAll)
  }, [])

  return (
    <SitePageShell body="sections">
      <PageIntro
        icon="link"
        eyebrow={copy.intro.eyebrow}
        title={copy.intro.title}
        lede={copy.intro.lede}
        actions={
          <ButtonLink href={MAIL} variant="solid" iconAfter="arrow-right" className="rtl:[&>svg]:-scale-x-100">
            {copy.intro.write}
          </ButtonLink>
        }
        aside={<CompanyRecord copy={copy.record} />}
      />

      <Section id="programs">
        <SectionHead eyebrow={copy.programs.eyebrow} title={copy.programs.title} lede={copy.programs.lede} />
        <div className={cn(SPACE.content, 'flex flex-col gap-6')}>
          <RevealBlock>
            <Segmented
              value={filter}
              onChange={setFilter}
              label={copy.programs.filter}
              grow={false}
              items={[
                { key: 'all', label: `${copy.programs.all} · ${PARTNERS.length}` },
                ...PARTNER_CATEGORIES.map((category) => ({ key: category, label: `${shared.categories[category]} · ${partnersIn(category).length}` })),
              ]}
              panel={{ id: panelId, tabId: (key) => `${tabsId}-${key}` }}
            />
          </RevealBlock>
          <div id={panelId} role="tabpanel" aria-labelledby={`${tabsId}-${filter}`}>
            <ul className={cn('grid md:grid-cols-2 lg:grid-cols-3', SPACE.cards)}>
              {shown.map((partner) => (
                <li key={partner.id} className="flex">
                  <PartnerCard partner={partner} index={PARTNERS.indexOf(partner)} detail />
                </li>
              ))}
            </ul>
          </div>
          <p className="max-w-[72ch] text-xs leading-relaxed text-ink-600">{shared.footnote}</p>
        </div>
      </Section>

      <Section>
        <SectionHead eyebrow={copy.work.eyebrow} title={copy.work.title} lede={copy.work.lede} />
        <RevealGroup className={cn('grid lg:grid-cols-3', SPACE.content, SPACE.cards)}>
          {KINDS.map(({ kind, icon }) => (
            <RevealItem key={kind} className="flex">
              <article className={cn('card flex w-full flex-col', CARD_PAD)}>
                <IconTile name={icon} />
                <h3 className="mt-4 text-sub font-semibold text-ink-900">{copy.work.kinds[kind].title}</h3>
                <p className="mt-2 text-body leading-relaxed text-ink-600">{copy.work.kinds[kind].body}</p>
              </article>
            </RevealItem>
          ))}
        </RevealGroup>
        <RevealBlock className="mt-8">
          <ButtonLink href={MAIL} variant="outline" iconAfter="arrow-right" className="rtl:[&>svg]:-scale-x-100">
            {copy.work.write}
          </ButtonLink>
        </RevealBlock>
      </Section>

      <Section>
        <RevealBlock>
          <div className={cn('card grid gap-8 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,0.8fr)] lg:gap-16', CARD_PAD, 'sm:p-8')}>
            <div>
              <p className="eyebrow">{copy.review.eyebrow}</p>
              <h2 className="mt-3 text-balance text-site-title font-semibold text-ink-900">{copy.review.title}</h2>
              <p className="mt-4 text-pretty text-site-lede text-ink-600">{copy.review.body}</p>
            </div>
            <div>
              <p className="eyebrow">{copy.review.addresses}</p>
              <ul className="mt-3 flex flex-col">
                {FEATURED_PARTNERS.map((partner) => (
                  <li key={partner.id} className="rule-dotted py-2.5">
                    <a href={`#${partner.id}`} onClick={() => setFilter('all')} className="group flex items-baseline justify-between gap-3 font-medium text-brand-700 hover:text-brand-800">
                      <span dir="ltr">{partner.name}</span>
                      <span dir="ltr" className="font-mono text-mono-sm text-ink-600">
                        /partners#{partner.id}
                      </span>
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </RevealBlock>
      </Section>

      <CallToAction />
    </SitePageShell>
  )
}

/** The company behind the product, set out as a record a reviewer can check against the registry. */
function CompanyRecord({ copy }: { copy: PartnersCopy['record'] }) {
  const rows: readonly { label: string; value: string; ltr?: boolean; href?: string }[] = [
    { label: copy.company, value: LEGAL_NAME, ltr: true },
    { label: copy.registered, value: copy.registeredIn },
    { label: copy.entity, value: RECORD.entityId, ltr: true },
    { label: copy.address, value: RECORD.address, ltr: true },
    { label: copy.product, value: 'UwUMat9', ltr: true },
    { label: copy.partnerships, value: copy.nonExclusive },
    { label: copy.contact, value: SITE_URLS.email, ltr: true, href: `mailto:${SITE_URLS.email}` },
  ]
  return (
    <section aria-labelledby="company-record" className="card p-6">
      <h2 id="company-record" className="eyebrow">
        {copy.title}
      </h2>
      <dl className="mt-3 flex flex-col">
        {rows.map((row) => (
          <div key={row.label} className="rule-dotted grid grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)] items-baseline gap-4 py-2.5">
            <dt className="font-mono text-mono-sm uppercase text-ink-600 ltr:tracking-wide">{row.label}</dt>
            <dd className={cn('min-w-0 break-words text-body font-medium text-ink-900', row.ltr && 'ltr-num align-page')} dir={row.ltr ? 'ltr' : undefined}>
              {row.href ? (
                <a href={row.href} className="text-brand-700 hover:text-brand-800 hover:underline">
                  {row.value}
                </a>
              ) : (
                row.value
              )}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  )
}
