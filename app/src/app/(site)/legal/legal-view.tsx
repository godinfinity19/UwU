'use client'

import Link from 'next/link'

import { IconTile } from '@/app/_site/IconTile'
import { PageIntro } from '@/app/_site/PageIntro'
import { SPACE, Section } from '@/app/_site/Section'
import { SitePageShell } from '@/app/_site/SitePageShell'
import { LEGAL_NAME, SITE_URLS, type SiteHref } from '@/app/_site/content'
import { cn } from '@/lib/cn'
import type { Locale } from '@/lib/i18n'
import { usePrefs } from '@/lib/prefs'
import { RevealGroup, RevealItem } from '@/components/motion/Reveal'
import { Icon, type IconName } from '@/components/ui/Icon'

type Policy = { readonly href: SiteHref; readonly icon: IconName }

/** The policies, in the order a reader usually needs them. */
const POLICIES: readonly Policy[] = [
  { href: '/terms', icon: 'file' },
  { href: '/privacy', icon: 'eye' },
  { href: '/cookies', icon: 'settings' },
  { href: '/refunds', icon: 'coin' },
  { href: '/aup', icon: 'shield' },
  { href: '/data-deletion', icon: 'trash' },
]

type LegalCopy = {
  eyebrow: string
  title: string
  lede: string
  read: string
  company: string
  policies: Record<string, { title: string; body: string }>
}

const EN: LegalCopy = {
  eyebrow: 'Legal centre',
  title: 'Every policy, in one place, in plain words.',
  lede: 'What you agree to, what we keep and why, and what you can ask us to delete. Each page is written in English and Arabic.',
  read: 'Read',
  company: `UwUMat9 is operated by ${LEGAL_NAME}.`,
  policies: {
    '/terms': { title: 'Terms of Service', body: 'The agreement between you and us: the service, your account, your workflows and data, and the limits of what we promise.' },
    '/privacy': { title: 'Privacy Policy', body: 'What we collect, why, where it is kept, for how long, and your rights over it.' },
    '/cookies': { title: 'Cookie Policy', body: 'The few cookies the site and the product need, what each one does, and how long it lasts.' },
    '/refunds': { title: 'Refunds & cancellation', body: 'Nothing is charged today. How cancelling and refunds will work for plans and managed servers.' },
    '/aup': { title: 'Acceptable Use Policy', body: 'What the platform may not be used for, and what happens when it is.' },
    '/data-deletion': { title: 'Data deletion', body: 'What you can delete yourself, what we delete on request, and how to ask.' },
  },
}

const AR: LegalCopy = {
  eyebrow: 'المركز القانوني',
  title: 'كل السياسات في مكان واحد، بكلمات واضحة.',
  lede: 'ما توافق عليه، وما نحتفظ به ولماذا، وما تستطيع أن تطلب منا حذفه. وكل صفحة مكتوبة بالإنجليزية والعربية.',
  read: 'اقرأ',
  company: `يشغّل UwUMat9 شركة ${LEGAL_NAME}.`,
  policies: {
    '/terms': { title: 'شروط الخدمة', body: 'الاتفاق بينك وبيننا: الخدمة، وحسابك، ومساراتك وبياناتك، وحدود ما نعِد به.' },
    '/privacy': { title: 'سياسة الخصوصية', body: 'ما نجمعه، ولماذا، وأين يُحفظ، وإلى متى، وحقوقك عليه.' },
    '/cookies': { title: 'سياسة ملفات تعريف الارتباط', body: 'الملفات القليلة التي يحتاجها الموقع والمنتج، وما يفعله كل منها، وكم يبقى.' },
    '/refunds': { title: 'الاسترداد والإلغاء', body: 'لا يُحصَّل شيء اليوم. وكيف سيعمل الإلغاء والاسترداد للخطط والخوادم المُدارة.' },
    '/aup': { title: 'سياسة الاستخدام المقبول', body: 'ما لا يجوز استخدام المنصّة فيه، وما يحدث حين يُستخدم.' },
    '/data-deletion': { title: 'حذف البيانات', body: 'ما تستطيع حذفه بنفسك، وما نحذفه عند الطلب، وكيف تطلب.' },
  },
}

const COPY: Record<Locale, LegalCopy> = { en: EN, ar: AR }

/** The legal centre: one card per policy, and who stands behind them. */
export function LegalView() {
  const { locale } = usePrefs()
  const copy = COPY[locale]

  return (
    <SitePageShell body="sections">
      <PageIntro icon="file" eyebrow={copy.eyebrow} title={copy.title} lede={copy.lede} />
      <Section pad="tight">
        <RevealGroup className={cn('grid sm:grid-cols-2 lg:grid-cols-3', SPACE.cards)}>
          {POLICIES.map((policy) => {
            const words = copy.policies[policy.href]
            return (
              <RevealItem key={policy.href} className="flex">
                <Link
                  href={policy.href}
                  className="card group flex w-full flex-col p-6 transition-[transform,box-shadow] duration-240 ease-brand hover:-translate-y-0.5 hover:shadow-card"
                >
                  <IconTile name={policy.icon} size="sm" />
                  <span className="mt-4 text-sub font-semibold text-ink-900">{words?.title}</span>
                  <span className="mt-2 text-body leading-relaxed text-ink-600">{words?.body}</span>
                  <span className="mt-auto inline-flex items-center gap-1.5 pt-5 text-body font-semibold text-brand-700">
                    {copy.read}
                    <Icon name="arrow-right" size={14} className="transition-transform duration-240 ease-brand group-hover:translate-x-1 rtl:-scale-x-100 rtl:group-hover:-translate-x-1" />
                  </span>
                </Link>
              </RevealItem>
            )
          })}
        </RevealGroup>
        <p className="mt-8 text-body text-ink-600">
          {copy.company}{' '}
          <a href={`mailto:${SITE_URLS.email}`} className="font-semibold text-brand-700 hover:text-brand-800">
            <bdi>{SITE_URLS.email}</bdi>
          </a>
        </p>
      </Section>
    </SitePageShell>
  )
}
