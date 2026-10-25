'use client'

import { IconTile } from '@/app/_site/IconTile'
import { PageIntro } from '@/app/_site/PageIntro'
import { SPACE, Section, SectionHead } from '@/app/_site/Section'
import { SitePageShell } from '@/app/_site/SitePageShell'
import { SERVER_MODES, SITE_URLS } from '@/app/_site/content'
import { faqCopy } from '@/app/_site/faq'
import { CallToAction } from '@/app/_site/sections/CallToAction'
import { FaqList } from '@/app/_site/sections/Faq'
import { ModeCard } from '@/app/_site/sections/Servers'
import { cn } from '@/lib/cn'
import type { Locale } from '@/lib/i18n'
import { usePrefs, useT } from '@/lib/prefs'
import { RevealGroup, RevealItem } from '@/components/motion/Reveal'
import { ButtonLink } from '@/components/ui/Button'
import type { IconName } from '@/components/ui/Icon'
import { SoonBadge } from '@/components/ui/SoonBadge'

/** The dashboard's own points (`srv.point.*`), so the offer reads the same on the site and in the product. */
const POINTS = [
  { key: 'srv.point.dedicated', icon: 'shield' },
  { key: 'srv.point.installed', icon: 'engine' },
  { key: 'srv.point.addons', icon: 'layers' },
  { key: 'srv.point.selfManaged', icon: 'key' },
] as const satisfies readonly { key: string; icon: IconName }[]

type ServersCopy = {
  eyebrow: string
  title: string
  lede: string
  status: string
  modes: { eyebrow: string; title: string; lede: string }
  points: { eyebrow: string; title: string }
}

const EN: ServersCopy = {
  eyebrow: 'Managed servers',
  title: 'A server for your automations, without running one.',
  lede: 'We run a server dedicated to your business, powered by n8n, and you watch it from your panel. Or you install n8n yourself and let us in. You choose who holds the keys.',
  status: 'Tell us what you need and we set it up with you.',
  modes: {
    eyebrow: 'Two ways',
    title: 'Who runs the engine is the whole difference.',
    lede: 'On a managed server n8n stays closed and we build the workflows. On your own, the editor is yours and so is our access.',
  },
  points: { eyebrow: 'What comes with it', title: 'Everything a server needs, kept by us.' },
}

const AR: ServersCopy = {
  eyebrow: 'الخوادم المُدارة',
  title: 'خادم لأتمتتك، دون أن تديره بنفسك.',
  lede: 'نشغّل خادمًا مخصّصًا لعملك يعمل بـ n8n، وتراقبه من لوحتك. أو تثبّت n8n بنفسك وتسمح لنا بالدخول. وأنت تختار من يحمل المفاتيح.',
  status: 'أخبرنا بما تحتاجه ونجهّزه معك.',
  modes: {
    eyebrow: 'طريقتان',
    title: 'من يشغّل المحرّك هو كل الفرق.',
    lede: 'على الخادم المُدار يبقى n8n مغلقًا ونبني نحن المسارات. وعلى خادمك أنت، المحرّر لك وصلاحيتنا بيدك.',
  },
  points: { eyebrow: 'ماذا يأتي معه', title: 'كل ما يحتاجه الخادم، نتولّاه نحن.' },
}

const COPY: Record<Locale, ServersCopy> = { en: EN, ar: AR }

/** Managed servers (ADR-080, ADR-081): the two modes, what comes with them, and the questions. Ordering is Soon. */
export function ManagedServersView() {
  const { locale } = usePrefs()
  const t = useT()
  const copy = COPY[locale]
  const faq = faqCopy(locale)

  return (
    <SitePageShell body="sections">
      <PageIntro
        icon="server"
        eyebrow={copy.eyebrow}
        title={copy.title}
        lede={copy.lede}
        actions={
          <ButtonLink href={SITE_URLS.contact} variant="solid" iconAfter="arrow-right" className="rtl:[&>svg]:-scale-x-100">
            {t('action.contactSales')}
          </ButtonLink>
        }
        aside={
          <div className="card flex flex-col gap-3 p-6">
            <SoonBadge id="managedServers" className="self-start" />
            <p className="text-card leading-relaxed text-ink-700">{copy.status}</p>
          </div>
        }
      />

      <Section>
        <SectionHead eyebrow={copy.modes.eyebrow} title={copy.modes.title} lede={copy.modes.lede} />
        <RevealGroup className={cn('grid lg:grid-cols-2', SPACE.content, SPACE.cards)}>
          {SERVER_MODES.map((mode) => (
            <RevealItem key={mode} className="flex">
              <ModeCard mode={mode} />
            </RevealItem>
          ))}
        </RevealGroup>
      </Section>

      <Section>
        <SectionHead eyebrow={copy.points.eyebrow} title={copy.points.title} />
        <RevealGroup className={cn('grid sm:grid-cols-2 lg:grid-cols-4', SPACE.content, SPACE.cards)}>
          {POINTS.map((point) => (
            <RevealItem key={point.key} className="flex">
              <article className="card group flex w-full flex-col p-6">
                <IconTile name={point.icon} />
                <h3 className="mt-4 text-sub font-semibold text-ink-900">{t(point.key)}</h3>
                <p className="mt-2 text-body leading-relaxed text-ink-600">{t(`${point.key}.sub`)}</p>
              </article>
            </RevealItem>
          ))}
        </RevealGroup>
      </Section>

      <Section>
        <div className={cn(SPACE.split, 'lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]')}>
          <SectionHead eyebrow={faq.eyebrow} title={faq.groups.servers.title} />
          <FaqList items={faq.groups.servers.items} />
        </div>
      </Section>

      <CallToAction />
    </SitePageShell>
  )
}
