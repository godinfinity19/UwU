import 'server-only'

import { plural, type Locale } from '@/lib/i18n'
import { interpolate, type Params } from '@/lib/messages'

/**
 * The words of the platform page (`/platform`): tools that act on the whole
 * installation, for its platform administrators only (ADR-087).
 *
 * Server-only on purpose. `lib/messages.ts` is one table the browser loads on
 * every page, the public site's included, so whatever is written there can be
 * read by any visitor. These words name the installation's own machinery, so
 * they are rendered on the server for an administrator's request and never
 * enter that table; the page's two actions answer in finished sentences for
 * the same reason. The procedures behind the tools (which secret goes where)
 * are in the owner's runbook, `docs/OWNER_TASKS.md`, not on a screen.
 */

type Forms = Partial<Record<Intl.LDMLPluralRule, string>> & { other: string }

type ToolCopy = {
  eyebrow: string
  title: string
  body: string
  submit: string
  working: string
}

export type PlatformCopy = {
  title: string
  lede: string
  signIn: string
  notAdmin: string
  rotate: ToolCopy & {
    crashed: string
    partial: string
    nothing: string
    done: string
    donePrevious: string
  }
  hosting: ToolCopy & {
    ok: Forms
    missing: string
    unauthorized: string
    unreachable: string
    other: string
  }
}

const en: PlatformCopy = {
  title: 'Platform',
  lede: 'Tools that act on the whole installation, not on one organization. Only platform administrators can open this page.',
  signIn: 'Sign in again to use this tool.',
  notAdmin: 'Only platform administrators can use this tool.',
  rotate: {
    eyebrow: 'Encryption',
    title: 'Re-seal stored secrets',
    body: 'After the encryption key is replaced, re-seal every stored engine key, token and webhook secret with the active key. Running it more than once is safe: values already sealed with it are skipped.',
    submit: 'Re-seal secrets',
    working: 'Re-sealing…',
    crashed: 'It stopped before it finished. Values already re-sealed are fine and the rest are untouched. Run it again to finish.',
    partial: 'Re-sealed {rewritten}. {failed} could not be opened and were left as they were, most likely because the previous key is not set. Set it and run this again.',
    nothing: 'Nothing to re-seal: all {current} values already use key “{key}”.',
    done: 'Re-sealed {rewritten} of {scanned} values with key “{key}”.',
    donePrevious: 'Re-sealed {rewritten} of {scanned} values with key “{key}”. Remove the previous key now: until you do, it still opens everything.',
  },
  hosting: {
    eyebrow: 'Servers',
    title: 'Server provider',
    body: 'Checks that the server provider accepts the platform’s credentials. It signs in and counts the account’s servers, and orders or changes nothing.',
    submit: 'Check the connection',
    working: 'Checking…',
    ok: {
      one: 'Contabo accepted the credentials. The account holds 1 server.',
      other: 'Contabo accepted the credentials. The account holds {n} servers.',
    },
    missing: 'Not set yet: {names}.',
    unauthorized: 'Contabo refused the credentials. The API password is the one set on Contabo’s API page, not the account’s password.',
    unreachable: 'Could not reach Contabo: {detail}',
    other: 'Contabo did not confirm the connection. It said: {detail}',
  },
}

const ar: PlatformCopy = {
  title: 'المنصّة',
  lede: 'أدوات تعمل على المنصّة كلها، لا على مؤسسة واحدة. لا يفتح هذه الصفحة إلا مديرو المنصّة.',
  signIn: 'سجّل الدخول مرة أخرى لتستخدم هذه الأداة.',
  notAdmin: 'هذه الأداة لمديري المنصّة فقط.',
  rotate: {
    eyebrow: 'التشفير',
    title: 'إعادة ختم الأسرار المحفوظة',
    body: 'بعد استبدال مفتاح التشفير، أعِد ختم كل مفاتيح المحرّكات ورموزها وأسرار الويب هوك المحفوظة بالمفتاح النشط. تشغيلها أكثر من مرة آمن، فالقيم المختومة به تُتخطّى.',
    submit: 'أعِد ختم الأسرار',
    working: 'جارٍ إعادة الختم…',
    crashed: 'توقّف قبل أن يكتمل. القيم التي أُعيد ختمها سليمة والباقي لم يُمَس. شغّله مرة أخرى ليكتمل.',
    partial: 'القيم المُعاد ختمها: {rewritten}. وتعذّر فتح {failed} فتُركت كما هي، والأرجح أن المفتاح السابق غير مضبوط. اضبطه وشغّل هذا مرة أخرى.',
    nothing: 'لا شيء لإعادة ختمه: كل القيم ({current}) تستخدم المفتاح «{key}» أصلًا.',
    done: 'القيم المُعاد ختمها بالمفتاح «{key}»: {rewritten} من {scanned}.',
    donePrevious: 'القيم المُعاد ختمها بالمفتاح «{key}»: {rewritten} من {scanned}. احذف المفتاح السابق الآن، فحتى تحذفه يظل يفتح كل شيء.',
  },
  hosting: {
    eyebrow: 'الخوادم',
    title: 'مزوّد الخوادم',
    body: 'تتحقّق من أن مزوّد الخوادم يقبل بيانات دخول المنصّة: تسجّل الدخول وتعدّ خوادم الحساب، ولا تطلب شيئًا ولا تغيّر شيئًا.',
    submit: 'تحقّق من الاتصال',
    working: 'جارٍ التحقّق…',
    ok: {
      zero: 'قبلت Contabo بيانات الدخول. لا خوادم في الحساب بعد.',
      one: 'قبلت Contabo بيانات الدخول. في الحساب خادم واحد.',
      two: 'قبلت Contabo بيانات الدخول. في الحساب خادمان.',
      few: 'قبلت Contabo بيانات الدخول. في الحساب {n} خوادم.',
      many: 'قبلت Contabo بيانات الدخول. في الحساب {n} خادمًا.',
      other: 'قبلت Contabo بيانات الدخول. في الحساب {n} خادم.',
    },
    missing: 'غير مضبوط بعد: {names}.',
    unauthorized: 'رفضت Contabo بيانات الدخول. كلمة مرور الواجهة البرمجية هي التي عيّنتها في صفحتها لدى Contabo، لا كلمة مرور الحساب.',
    unreachable: 'تعذّر الوصول إلى Contabo: {detail}',
    other: 'لم تؤكّد Contabo الاتصال. قالت: {detail}',
  },
}

const PLATFORM_COPY: Record<Locale, PlatformCopy> = { en, ar }

export function platformCopy(locale: Locale): PlatformCopy {
  return PLATFORM_COPY[locale]
}

/** A sentence from the table with its facts filled in. */
export function say(template: string, params?: Params): string {
  return interpolate(template, params)
}

/** A count's sentence in the form the locale wants for that count. */
export function sayCount(locale: Locale, forms: Forms, n: number): string {
  return interpolate(plural(locale, n, forms), { n })
}
