'use client'

import { BilingualProse, SitePageShell } from '@/app/_site/SitePageShell'
import type { Locale } from '@/lib/i18n'
import { usePrefs } from '@/lib/prefs'

type Row = { readonly name: string; readonly what: Record<Locale, string>; readonly where: Record<Locale, string>; readonly lasts: Record<Locale, string> }

/**
 * The cookies, as they are in the code. A name is an identifier, so it stays out of the two voices; `…` stands for
 * the part of a name that varies. `legal-pages.test.tsx` holds this list to the names the code sets.
 */
export const COOKIE_ROWS: readonly Row[] = [
  {
    name: 'rf_locale_v2',
    what: { en: 'Remembers the language you chose, so every page opens in it.', ar: 'يتذكّر اللغة التي اخترتها، فتُفتح كل صفحة بها.' },
    where: { en: 'The site and the dashboard', ar: 'الموقع ولوحة التحكم' },
    lasts: { en: 'One year', ar: 'سنة واحدة' },
  },
  {
    name: '__Host-uwu_session',
    what: {
      en: 'Keeps you signed in. Set when you sign in, removed when you sign out. A long value is split into numbered parts. Only our server can read it.',
      ar: 'يُبقيك مسجّل الدخول. يُضبط حين تسجّل الدخول ويُحذف حين تخرج. والقيمة الطويلة تُقسَم إلى أجزاء مرقّمة. ولا يقرؤه إلا خادمنا.',
    },
    where: { en: 'The dashboard and the sign-in pages', ar: 'لوحة التحكم وصفحات الدخول' },
    lasts: { en: 'Until you sign out, at most 400 days', ar: 'حتى تخرج، و400 يوم على الأكثر' },
  },
  {
    name: '__Host-uwu_org',
    what: { en: 'Remembers which of your organizations is open. Only our server can read it.', ar: 'يتذكّر أيّ مؤسساتك مفتوحة. ولا يقرؤه إلا خادمنا.' },
    where: { en: 'The dashboard', ar: 'لوحة التحكم' },
    lasts: { en: 'One year', ar: 'سنة واحدة' },
  },
  {
    name: 'uwu_…_state',
    what: {
      en: 'Set when you connect an account to publish to, one for each platform, so that only you can finish connecting it. Only our server can read it.',
      ar: 'يُضبط حين تربط حسابًا للنشر عليه، واحد لكل منصة، كي لا يُكمل ربطه أحد غيرك. ولا يقرؤه إلا خادمنا.',
    },
    where: { en: 'The dashboard, only where the platform sends you back', ar: 'لوحة التحكم، وفقط في الصفحة التي تعيدك إليها المنصة' },
    lasts: { en: 'Until you finish connecting, at most ten minutes', ar: 'حتى يكتمل الربط، وعشر دقائق على الأكثر' },
  },
  {
    name: 'uwu_google_signin',
    what: {
      en: 'Set when you sign in with Google, so that only you can finish signing in, and holds the page you were going to. Only our server can read it.',
      ar: 'يُضبط حين تسجّل الدخول بحساب Google، كي لا يُكمل الدخول أحد غيرك، ويحمل الصفحة التي كنت ذاهبًا إليها. ولا يقرؤه إلا خادمنا.',
    },
    where: { en: 'The dashboard, only where Google sends you back', ar: 'لوحة التحكم، وفقط في الصفحة التي يعيدك إليها Google' },
    lasts: { en: 'Until you finish signing in, at most ten minutes', ar: 'حتى يكتمل الدخول، وعشر دقائق على الأكثر' },
  },
  {
    name: 'uwu_meta_pick',
    what: {
      en: 'Holds your Facebook sign-in, encrypted, while you choose which of your Pages to connect. Set only when you manage more than one Page. Only our server can read it.',
      ar: 'يحمل تسجيل دخولك إلى Facebook مشفّرًا بينما تختار أيّ صفحاتك تربط. ولا يُضبط إلا إن كنت تدير أكثر من صفحة. ولا يقرؤه إلا خادمنا.',
    },
    where: { en: 'The dashboard', ar: 'لوحة التحكم' },
    lasts: { en: 'Until you choose a Page, at most ten minutes', ar: 'حتى تختار صفحة، وعشر دقائق على الأكثر' },
  },
  {
    name: '__cf_bm · cf_clearance',
    what: {
      en: 'Set by Cloudflare, which delivers the site, when it checks that a visitor is a person. They hold nothing about what you do here.',
      ar: 'تضبطها Cloudflare التي توصل الموقع، حين تتحقّق من أن الزائر إنسان. ولا تحمل شيئًا عمّا تفعله هنا.',
    },
    where: { en: 'Any page, only when Cloudflare checks', ar: 'أي صفحة، وفقط حين تتحقّق Cloudflare' },
    lasts: { en: 'Up to 30 minutes, or as Cloudflare sets', ar: 'حتى 30 دقيقة، أو كما تحدّد Cloudflare' },
  },
]

const HEAD: Record<Locale, readonly [string, string, string, string]> = {
  en: ['Cookie', 'What it does', 'Where', 'How long'],
  ar: ['الملف', 'ماذا يفعل', 'أين', 'إلى متى'],
}

const INTRO_EN = `<h1>Cookie Policy</h1>
<p>Last updated: December 24, 2026</p>
<p>This policy lists every cookie <strong>UwUMat9</strong> sets, why it is needed, and how long it lasts. We set only cookies the site and the product need in order to work. There are no advertising or tracking cookies, and none of ours is shared with anyone.</p>
<h2>1. The cookies</h2>`

const INTRO_AR = `<h1>سياسة ملفات تعريف الارتباط</h1>
<p>آخر تحديث: 24 ديسمبر 2026</p>
<p>تسرد هذه السياسة كل ملف تعريف ارتباط يضبطه <strong>UwUMat9</strong>، ولماذا نحتاجه، وكم يبقى. لا نضبط إلا الملفات التي يحتاجها الموقع والمنتج ليعملا. لا ملفات إعلانية ولا ملفات تتبّع، ولا نشارك أيًّا من ملفاتنا مع أحد.</p>
<h2>١. الملفات</h2>`

const REST_EN = `<h2>2. No consent banner, and why</h2>
<p>Every cookie above is strictly necessary for something you asked for: a language, a sign-in, an organization, connecting an account to publish to, or a site that stays up. Under the EU ePrivacy rules and similar laws, cookies that are strictly necessary for a service you requested do not need consent, so the site shows no consent banner. If we ever add a cookie that is not strictly necessary, we will ask you first and update this page before it is set.</p>
<h2>3. Other browser storage</h2>
<p>Your browser also remembers three things for you, in its local storage: whether the side menu is folded, that you have seen the page’s tour, and your last choices under “Customise”, the accounts you ticked among them. They only bring the page back as you left it, and are not used to follow you. Clearing this site’s data in your browser removes them.</p>
<h2>4. Controlling cookies</h2>
<p>You can delete or block cookies in your browser’s settings. Blocking the sign-in cookie means you cannot stay signed in; blocking the language cookie means pages open in English.</p>
<h2>5. Changes and contact</h2>
<p>When this list changes, this page changes first. Questions go to <a href="mailto:Support@UwUMat9.com">Support@UwUMat9.com</a>. UwUMat9 is operated by UwU Technologies LLC. See also our <a href="/privacy">Privacy Policy</a>.</p>`

const REST_AR = `<h2>٢. لا نافذة موافقة، ولماذا</h2>
<p>كل ملف أعلاه ضروري تمامًا لشيء طلبته: لغة، أو تسجيل دخول، أو مؤسسة، أو ربط حساب للنشر عليه، أو موقع يبقى متاحًا. وبحسب قواعد الخصوصية الإلكترونية في الاتحاد الأوروبي والقوانين المشابهة، لا تحتاج الملفات الضرورية تمامًا لخدمة طلبتها إلى موافقة، لذلك لا يعرض الموقع نافذة موافقة. وإن أضفنا يومًا ملفًا غير ضروري تمامًا، فسنطلب موافقتك أولًا ونحدّث هذه الصفحة قبل ضبطه.</p>
<h2>٣. تخزين آخر في المتصفّح</h2>
<p>ويتذكّر متصفّحك لك أيضًا ثلاثة أشياء في تخزينه المحلي: هل القائمة الجانبية مطويّة، وأنك شاهدت جولة الصفحة، وآخر اختياراتك في «خصّص» ومنها الحسابات التي علّمت عليها. وهي تعيد الصفحة كما تركتها فقط، ولا تُستخدم لتتبّعك. ومسح بيانات هذا الموقع من متصفّحك يزيلها.</p>
<h2>٤. التحكّم في الملفات</h2>
<p>تستطيع حذف ملفات تعريف الارتباط أو حجبها من إعدادات متصفّحك. وحجب ملف تسجيل الدخول يعني أنك لا تبقى مسجّل الدخول، وحجب ملف اللغة يعني أن الصفحات تُفتح بالإنجليزية.</p>
<h2>٥. التغييرات والتواصل</h2>
<p>حين تتغيّر هذه القائمة تتغيّر هذه الصفحة أولًا. والأسئلة إلى <a href="mailto:Support@UwUMat9.com">Support@UwUMat9.com</a>. ويشغّل UwUMat9 شركة UwU Technologies LLC. وراجع أيضًا <a href="/privacy">سياسة الخصوصية</a>.</p>`

/**
 * The policy is prose around one table; the table is built from the rows above
 * so a cookie's name is written once. Four columns do not fit a phone, so below
 * 640px the same rows are a list of term and description pairs.
 */
export function CookiesView() {
  const { locale } = usePrefs()
  const head = HEAD[locale]
  return (
    <SitePageShell>
      <BilingualProse en={INTRO_EN} ar={INTRO_AR} />
      <div className="legal-prose mx-auto">
        <div className="sm:hidden">
          {COOKIE_ROWS.map((row) => (
            <dl key={row.name} className="border-b border-ink-150 py-3">
              {/* every pair in its own div: a list holds either bare pairs or divs, never both */}
              <div>
                <dt className="sr-only">{head[0]}</dt>
                <dd>
                  <code dir="ltr">{row.name}</code>
                </dd>
              </div>
              {([['what', 1], ['where', 2], ['lasts', 3]] as const).map(([field, column]) => (
                <div key={field} className="mt-2">
                  <dt className="text-xs font-semibold text-ink-900">{head[column]}</dt>
                  <dd>{row[field][locale]}</dd>
                </div>
              ))}
            </dl>
          ))}
        </div>
        <table className="hidden sm:table">
          <thead>
            <tr>
              {head.map((cell) => (
                <th key={cell} scope="col">
                  {cell}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {COOKIE_ROWS.map((row) => (
              <tr key={row.name}>
                <td>
                  <code dir="ltr">{row.name}</code>
                </td>
                <td>{row.what[locale]}</td>
                <td>{row.where[locale]}</td>
                <td>{row.lasts[locale]}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <BilingualProse en={REST_EN} ar={REST_AR} />
    </SitePageShell>
  )
}
