import 'server-only'

import type { Locale } from '@/lib/i18n'

/** The words of the platform page's Vault cards: server-only, as the rest of that page's (ADR-087). */

export type VaultCopy = {
  eyebrow: string
  title: string
  body: string
  org: string
  show: string
  working: string
  noOrg: string
  unread: string
  failed: string
  invalid: string
  unanswered: string
  nobody: string
  consumers: string
  consumerName: string
  consumerKind: string
  kinds: { server: string; standalone: string }
  issue: string
  issued: string
  secretLabel: string
  secretOnce: string
  copy: string
  copied: string
  revoke: string
  revoked: string
  revokedNow: string
  grants: string
  noGrants: string
  grantFunction: string
  grantBudget: string
  grantDays: string
  give: string
  given: string
  /** `{used}`, `{budget}`, `{date}` */
  usage: string
  ended: string
  waiting: {
    eyebrow: string
    title: string
    body: string
    none: string
    unread: string
    /** `{date}` */
    since: string
    ran: string
    notRun: string
    charged: string
    released: string
    moved: string
  }
}

const EN: VaultCopy = {
  eyebrow: 'Vault',
  title: 'Consumers and grants',
  body: 'A consumer is a program that calls a Vault function, known by its own secret. A grant gives it one function, a budget and an end. Type an organization’s id to see what stands.',
  org: 'Organization id',
  show: 'Show',
  working: 'Working…',
  noOrg: 'No organization has that id.',
  unread: 'It could not be read. Try again in a minute.',
  failed: 'It could not be saved. Try again in a minute.',
  invalid: 'Check what was typed and try again.',
  unanswered: 'No answer came back, so it may have been done. Press Show to see what stands.',
  nobody: 'No consumer yet.',
  consumers: 'Consumers',
  consumerName: 'Name',
  consumerKind: 'Kind',
  kinds: { server: 'On a server', standalone: 'Standalone' },
  issue: 'Issue a consumer',
  issued: 'The consumer was issued. Copy its secret now.',
  secretLabel: 'Secret of the new consumer',
  secretOnce: 'It is shown this once and cannot be read again. Hand it over somewhere private.',
  copy: 'Copy',
  copied: 'Copied',
  revoke: 'Revoke',
  revoked: 'Revoked',
  revokedNow: 'Revoked.',
  grants: 'Grants',
  noGrants: 'No grant yet, so its calls are refused.',
  grantFunction: 'Function',
  grantBudget: 'Budget, in units',
  grantDays: 'Ends after, in days',
  give: 'Give a grant',
  given: 'The grant was given.',
  usage: '{used} of {budget} units used. Ends {date}.',
  ended: 'Ended',
  waiting: {
    eyebrow: 'Vault',
    title: 'Calls that wait for a person',
    body: 'Nobody knows whether these ran, and each holds its units until someone says. Look at what the function does before you answer.',
    none: 'No call is waiting.',
    unread: 'The waiting calls could not be read.',
    since: 'Waiting since {date}',
    ran: 'It ran: charge it',
    notRun: 'It did not run',
    charged: 'Written down: it ran and is charged.',
    released: 'Written down: it did not run, and its units are free.',
    moved: 'That call has already ended. Reload the page.',
  },
}

const AR: VaultCopy = {
  eyebrow: 'الخزنة',
  title: 'المستهلكون والمنح',
  body: 'المستهلك برنامج يستدعي دالة من الخزنة، ويُعرف بسرّه الخاص. والمنحة تعطيه دالة واحدة وميزانية وتاريخ انتهاء. اكتب معرّف المؤسسة لترى القائم لها.',
  org: 'معرّف المؤسسة',
  show: 'اعرض',
  working: 'جارٍ التنفيذ…',
  noOrg: 'لا توجد مؤسسة بهذا المعرّف.',
  unread: 'تعذّرت القراءة. أعد المحاولة بعد دقيقة.',
  failed: 'تعذّر الحفظ. أعد المحاولة بعد دقيقة.',
  invalid: 'راجع ما كتبته ثم أعد المحاولة.',
  unanswered: 'لم يصل ردّ، فربما تم التنفيذ. اضغط «اعرض» لترى القائم.',
  nobody: 'لا مستهلك بعد.',
  consumers: 'المستهلكون',
  consumerName: 'الاسم',
  consumerKind: 'النوع',
  kinds: { server: 'على خادم', standalone: 'مستقل' },
  issue: 'أصدر مستهلكًا',
  issued: 'صدر المستهلك. انسخ سرّه الآن.',
  secretLabel: 'سرّ المستهلك الجديد',
  secretOnce: 'يظهر هذه المرة فقط ولا يمكن قراءته ثانية. سلّمه في مكان خاص.',
  copy: 'انسخ',
  copied: 'تم النسخ',
  revoke: 'ألغِ',
  revoked: 'أُلغي',
  revokedNow: 'تم الإلغاء.',
  grants: 'المنح',
  noGrants: 'لا منحة بعد، فاستدعاءاته مرفوضة.',
  grantFunction: 'الدالة',
  grantBudget: 'الميزانية بالوحدات',
  grantDays: 'تنتهي بعد (بالأيام)',
  give: 'امنح',
  given: 'أُعطيت المنحة.',
  usage: 'استُخدم {used} من {budget} وحدة. تنتهي {date}.',
  ended: 'انتهت',
  waiting: {
    eyebrow: 'الخزنة',
    title: 'استدعاءات تنتظر شخصًا',
    body: 'لا أحد يعرف إن كانت قد نُفّذت، وكل منها يحجز وحداته حتى يقول أحد ما حدث. انظر ماذا تفعل الدالة قبل أن تجيب.',
    none: 'لا استدعاء ينتظر.',
    unread: 'تعذّرت قراءة الاستدعاءات المنتظرة.',
    since: 'ينتظر منذ {date}',
    ran: 'نُفّذ: احتسبه',
    notRun: 'لم يُنفّذ',
    charged: 'سُجّل أنه نُفّذ واحتُسب.',
    released: 'سُجّل أنه لم يُنفّذ، وتحرّرت وحداته.',
    moved: 'انتهى هذا الاستدعاء من قبل. حدّث الصفحة.',
  },
}

export const vaultCopy = (locale: Locale): VaultCopy => (locale === 'ar' ? AR : EN)
