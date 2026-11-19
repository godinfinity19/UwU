'use client'

import { IconTile } from '@/app/_site/IconTile'
import { PageIntro } from '@/app/_site/PageIntro'
import { SPACE, Section, SectionHead } from '@/app/_site/Section'
import { SitePageShell } from '@/app/_site/SitePageShell'
import { SITE_URLS, siteCopy } from '@/app/_site/content'
import { CallToAction } from '@/app/_site/sections/CallToAction'
import { PartnerWall } from '@/app/_site/sections/Partners'
import { cn } from '@/lib/cn'
import { engineNamesIn, joinNames } from '@/lib/engines/names'
import type { Locale } from '@/lib/i18n'
import { usePrefs } from '@/lib/prefs'
import { RevealBlock, RevealGroup, RevealItem } from '@/components/motion/Reveal'
import { ButtonLink } from '@/components/ui/Button'
import type { IconName } from '@/components/ui/Icon'

/**
 * ── Partners (the owner's word of 2026-11-18, ADR-123; set as a wall on 2026-11-19, ADR-125) ─────────────────
 *
 * Who supports UwUMat9, as large companies show theirs: an opening that says it in one line with one action, then
 * every partner's logo on one wall (`PartnerWall`: the grants that ask for attribution first, each logo at the same
 * weight, each cell at its own address so a program team can link straight to its entry), the line that says every
 * partnership is non-exclusive, then the three kinds of partner we would like to hear from, and the last ask. No box
 * around any one partner, no company record in the opening, no filter for eight names.
 */

const MAIL = `mailto:${SITE_URLS.email}?subject=Partnership`

type Kind = 'hosting' | 'agencies' | 'vendors'
const KINDS: readonly { kind: Kind; icon: IconName }[] = [
  { kind: 'hosting', icon: 'server' },
  { kind: 'agencies', icon: 'team' },
  { kind: 'vendors', icon: 'engine' },
]

type PartnersCopy = {
  intro: { eyebrow: string; title: string; lede: string; write: string }
  /** the wall's name for a screen reader */
  wall: string
  work: { eyebrow: string; title: string; lede: string; kinds: Record<Kind, { title: string; body: string }>; write: string }
}

const EN = (soon: string): PartnersCopy => ({
  intro: {
    eyebrow: 'Partners',
    title: 'Supported by companies we admire.',
    lede: 'These companies back UwUMat9 through their startup programs. Each logo opens the company’s own site.',
    write: 'Write to us',
  },
  wall: 'Partners and the programs we hold',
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
})

const AR = (soon: string): PartnersCopy => ({
  intro: {
    eyebrow: 'الشركاء',
    title: 'بدعم من شركات نقدّر عملها.',
    lede: 'تدعم هذه الشركات UwUMat9 ببرامجها للشركات الناشئة، وكل شعار يفتح موقع الشركة نفسها.',
    write: 'راسلنا',
  },
  wall: 'الشركاء والبرامج التي نحن فيها',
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
})

const COPY: Record<Locale, (soon: string) => PartnersCopy> = { en: EN, ar: AR }

export function PartnersView() {
  const { locale } = usePrefs()
  const shared = siteCopy(locale).partners
  const copy = COPY[locale](joinNames(engineNamesIn('soon'), locale))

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
      />

      <Section>
        <RevealBlock>
          <PartnerWall label={copy.wall} />
        </RevealBlock>
        <p className="mt-6 max-w-[72ch] text-xs leading-relaxed text-ink-600">{shared.footnote}</p>
      </Section>

      <Section>
        <SectionHead eyebrow={copy.work.eyebrow} title={copy.work.title} lede={copy.work.lede} />
        <RevealGroup className={cn('grid gap-8 lg:grid-cols-3', SPACE.content)}>
          {KINDS.map(({ kind, icon }) => (
            <RevealItem key={kind} className="flex flex-col border-t border-ink-900/[0.08] pt-6">
              <IconTile name={icon} />
              <h3 className="mt-4 text-sub font-semibold text-ink-900">{copy.work.kinds[kind].title}</h3>
              <p className="mt-2 text-body leading-relaxed text-ink-600">{copy.work.kinds[kind].body}</p>
            </RevealItem>
          ))}
        </RevealGroup>
        <RevealBlock className="mt-8">
          <ButtonLink href={MAIL} variant="outline" iconAfter="arrow-right" className="rtl:[&>svg]:-scale-x-100">
            {copy.work.write}
          </ButtonLink>
        </RevealBlock>
      </Section>

      <CallToAction />
    </SitePageShell>
  )
}
