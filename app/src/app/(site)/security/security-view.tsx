'use client'

import { IconTile } from '@/app/_site/IconTile'
import { MoreLink } from '@/app/_site/MoreLink'
import { PageIntro } from '@/app/_site/PageIntro'
import { SPACE, Section, SectionHead } from '@/app/_site/Section'
import { SitePageShell } from '@/app/_site/SitePageShell'
import { keepNamesWhole } from '@/app/_site/keep-names-whole'
import { SITE_URLS } from '@/app/_site/content'
import { faqCopy } from '@/app/_site/faq'
import { CallToAction } from '@/app/_site/sections/CallToAction'
import { Capabilities } from '@/app/_site/sections/Capabilities'
import { FaqList } from '@/app/_site/sections/Faq'
import { cn } from '@/lib/cn'
import type { Locale } from '@/lib/i18n'
import { usePrefs } from '@/lib/prefs'
import { RevealBlock, RevealGroup, RevealItem } from '@/components/motion/Reveal'
import { Icon, type IconName } from '@/components/ui/Icon'

type Measure = { readonly icon: IconName; readonly title: string; readonly body: string }

type SecurityCopy = {
  eyebrow: string
  title: string
  lede: string
  measures: { eyebrow: string; title: string; items: readonly Measure[] }
  ledger: { eyebrow: string; title: string; stored: string; never: string; storedItems: readonly string[]; neverItems: readonly string[] }
  report: { title: string; body: string; action: string }
  paper: string
}

const EN: SecurityCopy = {
  eyebrow: 'Security',
  title: 'Your keys sealed. Your data where it is.',
  lede: 'What we keep, what we never ask for, and how each rule is enforced on the server rather than promised on a page.',
  measures: {
    eyebrow: 'In detail',
    title: 'Eight rules the code keeps.',
    items: [
      { icon: 'key', title: 'Keys sealed at rest', body: 'Every engine key is encrypted with AES-256-GCM before it is stored, and opened only on our server for the one request that needs it.' },
      { icon: 'refresh', title: 'Keys that rotate', body: 'The key that seals them can be replaced at any time, without interrupting a single workflow.' },
      { icon: 'shield', title: 'No run data', body: 'We read status, timing and names. The data inside a run is never requested, and a workflow’s settings and credentials never leave the engine.' },
      { icon: 'globe', title: 'Guarded addresses', body: 'A key is sent only to the address it was saved for, and private or internal network addresses are refused.' },
      { icon: 'team', title: 'Checked on the server', body: 'Every action checks the person’s role on our servers. Hiding a button is never the only guard.' },
      { icon: 'gauge', title: 'Paced requests', body: 'Sign-in, sign-up and every call to an engine are limited per person, so a script cannot hammer an account or an engine through us.' },
      { icon: 'lock', title: 'A strict browser policy', body: 'Every page is served over HTTPS, runs only our own scripts, and cannot be embedded in another site.' },
      { icon: 'eye', title: 'Secrets kept out of code', body: 'No password or key is ever written into our code, and every change is checked for one before it ships.' },
    ],
  },
  ledger: {
    eyebrow: 'What we keep',
    title: 'The whole list.',
    stored: 'Stored',
    never: 'Never stored',
    storedItems: ['Your account: email, name, your organizations and roles', 'Each engine’s address, name and sealed key', 'The workflows we installed, and where', 'Run history: status, start, end and the workflow’s name'],
    neverItems: ['The orders, messages and records a run carried', 'An engine key in plain text', 'A workflow’s settings or credentials', 'A payment card: nothing is sold yet'],
  },
  report: {
    title: 'Found a weakness?',
    body: 'Write to us with what you found and how to see it. We read every report and reply, and we fix before we explain.',
    action: 'Report a security issue',
  },
  paper: 'Read the whitepaper',
}

const AR: SecurityCopy = {
  eyebrow: 'الأمان',
  title: 'مفاتيحك مختومة. وبياناتك في مكانها.',
  lede: 'ما نحتفظ به، وما لا نطلبه أبدًا، وكيف تُفرض كل قاعدة على الخادم بدل أن تكون وعدًا في صفحة.',
  measures: {
    eyebrow: 'بالتفصيل',
    title: 'ثماني قواعد يلتزمها الكود.',
    items: [
      { icon: 'key', title: 'مفاتيح مختومة في التخزين', body: 'كل مفتاح محرّك يُشفَّر بـ AES-256-GCM قبل حفظه، ولا يُفتح إلا على خادمنا للطلب الواحد الذي يحتاجه.' },
      { icon: 'refresh', title: 'مفاتيح تُدوَّر', body: 'مفتاح الختم نفسه يمكن استبداله في أي وقت، دون أن يتوقّف مسار واحد.' },
      { icon: 'shield', title: 'بلا بيانات تشغيل', body: 'نقرأ الحالة والتوقيت والأسماء. أما البيانات داخل التشغيل فلا نطلبها أبدًا، وإعدادات المسار واعتماداته لا تغادر المحرّك.' },
      { icon: 'globe', title: 'عناوين محروسة', body: 'المفتاح لا يُرسل إلا إلى العنوان الذي حُفظ له، وعناوين الشبكات الخاصة والداخلية مرفوضة.' },
      { icon: 'team', title: 'يُفحص على الخادم', body: 'كل فعل يفحص دور صاحبه على خوادمنا. وإخفاء زر ليس الحارس الوحيد أبدًا.' },
      { icon: 'gauge', title: 'طلبات بإيقاع محدود', body: 'تسجيل الدخول وإنشاء الحساب وكل اتصال بمحرّك محدودة لكل شخص، فلا يستطيع برنامج أن يُغرق حسابًا أو محرّكًا عبرنا.' },
      { icon: 'lock', title: 'سياسة صارمة للمتصفّح', body: 'كل صفحة تُقدَّم عبر اتصال مشفّر، ولا تشغّل إلا برامجنا، ولا يمكن تضمينها في موقع آخر.' },
      { icon: 'eye', title: 'أسرار خارج الكود', body: 'لا تُكتب كلمة مرور أو مفتاح في كودنا أبدًا، وكل تغيير يُفحص بحثًا عنها قبل أن يُنشر.' },
    ],
  },
  ledger: {
    eyebrow: 'ما نحتفظ به',
    title: 'القائمة كاملة.',
    stored: 'يُخزَّن',
    never: 'لا يُخزَّن أبدًا',
    storedItems: ['حسابك: البريد والاسم ومؤسساتك وأدوارك', 'عنوان كل محرّك واسمه ومفتاحه المختوم', 'المسارات التي ثبّتناها، وأين', 'سجل التشغيلات: الحالة والبداية والنهاية واسم المسار'],
    neverItems: ['الطلبات والرسائل والسجلات التي حملها التشغيل', 'مفتاح محرّك بلا تشفير', 'إعدادات المسار أو اعتماداته', 'بطاقة دفع: لا يُباع شيء بعد'],
  },
  report: {
    title: 'وجدت ثغرة؟',
    body: 'راسلنا بما وجدته وكيف نراه. نقرأ كل بلاغ ونردّ عليه، ونُصلح قبل أن نشرح.',
    action: 'أبلغ عن مشكلة أمنية',
  },
  paper: 'اقرأ الورقة البيضاء',
}

const COPY: Record<Locale, SecurityCopy> = { en: EN, ar: AR }

/** Security, as a page: the claims as tiles, the rules behind them, the whole ledger of what is kept, and where to report. */
export function SecurityView() {
  const { locale } = usePrefs()
  const copy = COPY[locale]
  const faq = faqCopy(locale)

  return (
    <SitePageShell body="sections">
      <PageIntro icon="shield" eyebrow={copy.eyebrow} title={copy.title} lede={copy.lede} actions={<MoreLink href="/whitepaper">{copy.paper}</MoreLink>} />

      <Capabilities onward={false} />

      <Section>
        <SectionHead eyebrow={copy.measures.eyebrow} title={copy.measures.title} />
        <RevealGroup className={cn('grid sm:grid-cols-2 lg:grid-cols-4', SPACE.content, SPACE.cards)}>
          {copy.measures.items.map((item) => (
            <RevealItem key={item.title} className="flex">
              <article className="card group flex w-full flex-col p-6">
                <IconTile name={item.icon} size="sm" />
                <h3 className="mt-4 text-card font-semibold text-ink-900">{item.title}</h3>
                <p className="mt-2 text-body leading-relaxed text-ink-600">{keepNamesWhole(item.body)}</p>
              </article>
            </RevealItem>
          ))}
        </RevealGroup>
      </Section>

      <Section>
        <SectionHead eyebrow={copy.ledger.eyebrow} title={copy.ledger.title} />
        <RevealGroup className={cn('grid lg:grid-cols-2', SPACE.content, SPACE.cards)}>
          <RevealItem className="flex">
            <Ledger title={copy.ledger.stored} items={copy.ledger.storedItems} icon="check" tone="text-success-ink" />
          </RevealItem>
          <RevealItem className="flex">
            <Ledger title={copy.ledger.never} items={copy.ledger.neverItems} icon="x-circle" tone="text-critical-ink" />
          </RevealItem>
        </RevealGroup>
      </Section>

      <Section>
        <div className={cn(SPACE.split, 'lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]')}>
          <div className={SPACE.column}>
            <SectionHead eyebrow={faq.eyebrow} title={faq.groups.security.title} />
            <RevealBlock className="card p-6">
              <h3 className="text-sub font-semibold text-ink-900">{copy.report.title}</h3>
              <p className="mt-2 text-body leading-relaxed text-ink-600">{copy.report.body}</p>
              <a
                href={`mailto:${SITE_URLS.email}?subject=${encodeURIComponent('Security report')}`}
                className="mt-4 inline-flex items-center gap-1.5 text-body font-semibold text-brand-700 hover:text-brand-800"
              >
                <Icon name="send" size={14} className="rtl:-scale-x-100" />
                {copy.report.action}
              </a>
            </RevealBlock>
          </div>
          <FaqList items={faq.groups.security.items} />
        </div>
      </Section>

      <CallToAction />
    </SitePageShell>
  )
}

function Ledger({ title, items, icon, tone }: { title: string; items: readonly string[]; icon: IconName; tone: string }) {
  return (
    <div className="card w-full p-6">
      <h3 className="text-sub font-semibold text-ink-900">{title}</h3>
      <ul className="mt-4 flex flex-col">
        {items.map((item) => (
          <li key={item} className="rule-dotted flex items-start gap-3 py-3 text-body text-ink-700">
            <Icon name={icon} size={15} strokeWidth={2} className={`mt-[2px] shrink-0 ${tone}`} />
            {item}
          </li>
        ))}
      </ul>
    </div>
  )
}
