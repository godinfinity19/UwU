import 'server-only'

import { plural, type Locale } from '@/lib/i18n'
import { interpolate, type Params } from '@/lib/messages'
import type { StopStep } from '@/lib/ops/stops'
import type { Connected, ErasureStep, ErasureStop, NoPlan } from '@/lib/org/erasure'
import type { ErasureFate } from '@/types/db'

import { vaultCopy, type VaultCopy } from './vault-copy'

/**
 * The words of the platform page (`/platform`): tools that act on the whole
 * installation, for its platform administrators only (ADR-087).
 *
 * Server-only on purpose. `lib/messages.ts` is one table the browser loads on
 * every page, the public site's included, so whatever is written there can be
 * read by any visitor. These words name the installation's own machinery, so
 * they are rendered on the server for an administrator's request and never
 * enter that table; the page's actions answer in finished sentences for the
 * same reason. The procedures behind the tools (which secret goes where)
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
  /** the Vault cards, in a file of their own */
  vault: VaultCopy
  title: string
  lede: string
  signIn: string
  notAdmin: string
  rotate: ToolCopy & {
    crashed: string
    partial: string
    moved: string
    passedOver: string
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
  /** the one-time hand-over to our own server; goes with `platform/handover/` */
  handover: {
    eyebrow: string
    title: string
    body: string
    hold: string
    working: string
    done: string
    already: string
    stale: string
    noVaultKey: string
    tooLong: string
    failed: string
    /** a request that never answered: it may have been done */
    unanswered: string
  }
  erasure: ToolCopy & {
    field: string
    empty: string
    unplanned: Record<NoPlan['unplanned'], string>
    unnamed: string
    fates: Record<ErasureFate, { label: string; line: string }>
    /** above what an organization to erase still holds outside the database */
    outsideLead: string
    outside: Record<keyof Connected, string>
    verdict: { erase: string; leave: string; none: string; own: string; refuse: string; held: string; servers: string }
    hold: string
    erasing: string
    unreadable: string
    erased: string
    stopped: Record<ErasureStop, string>
    failed: string
    steps: Record<ErasureStep, string>
    job: string
    /** a request that never answered: a plan changes nothing, an erasure may have run in part */
    unanswered: { plan: string; erase: string }
  }
  /** what the cards of servers that wait for a person say alike */
  waiting: { unnamed: string; since: string; failed: string; unreadable: string }
  review: ToolCopy & {
    none: string
    unread: string
    /** above the posts to look for, and one of them */
    lead: string
    post: string
    /** a post left the server and no record says which one it was */
    unmatched: string
    /** the server's engine never said that nothing is under way there */
    silent: string
    done: string
    moved: string
    unanswered: string
  }
  stops: Omit<ToolCopy, 'submit'> & {
    none: string
    unread: string
    /** when an unanswered reinstall was sent */
    sent: string
    /** what stopped the server, and where to look */
    look: Record<StopStep, string>
    /** the buttons: a failed step's one, and what the person found of a reinstall */
    goOn: string
    taken: string
    notTaken: string
    /** what each word did once it was written down */
    heard: { step: string; taken: string; notTaken: string }
    late: string
    unanswered: string
  }
}

const en: PlatformCopy = {
  vault: vaultCopy('en'),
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
    moved: '{moved} changed every time they were written and were left as they were. Run this again, and keep the previous key until nothing is left over.',
    passedOver: 'Passed over, sealed to the new server and not to this key: {count}.',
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
  handover: {
    eyebrow: 'Move',
    title: 'Hand the settings to the new server',
    body: 'Seals a copy of the site’s own keys so that only the new server can open them. Nothing is shown or downloaded, the site keeps working as it is, and this can be done once.',
    hold: 'Seal and hand over',
    working: 'Sealing…',
    done: 'Done. {handed} of {known} settings were sealed for the new server.',
    already: 'This was already done. It happens once, and nothing was changed.',
    stale: 'This needs a sign-in from the last ten minutes. Sign out, sign in again, then press within ten minutes.',
    noVaultKey: 'Nothing was handed over: the key that opens the stored secrets is not set here.',
    tooLong: 'Nothing was handed over: one setting is too long to be sealed.',
    failed: 'It could not be saved. Sign in again and press once more: if it was saved after all, the answer will say so.',
    unanswered: 'No answer came back, so it may have been done. Reload the page and press again: the answer will say so.',
  },
  erasure: {
    eyebrow: 'Accounts',
    title: 'Erase an account',
    body: 'When a person asks to delete their account, type the email they signed up with or their account id. The plan shows what becomes of each of their organizations before anything is erased.',
    submit: 'Show the plan',
    working: 'Reading the plan…',
    field: 'Email or account id',
    empty: 'Type the email the person signed up with, or their account id.',
    unplanned: {
      'no-account': 'No account has that email or id.',
      'two-accounts': 'Two accounts signed up with that email. Type the account id instead.',
      unread: 'The plan could not be read, and nothing was changed. Try again in a minute.',
    },
    unnamed: 'An organization without a name',
    fates: {
      erase: { label: 'Erased', line: 'The account is its only member, so it is erased with everything in it.' },
      leave: { label: 'Stays', line: 'It has other members, so it stays and the account leaves it.' },
      refuse: { label: 'Refused', line: 'The account is its last owner and other people use it. One of them must become an owner first.' },
      held: { label: 'Held', line: 'It keeps records the platform holds for good, so it is not erased until it is decided what such an organization keeps.' },
    },
    outsideLead: 'Disconnected and deleted first:',
    outside: { exportGrants: 'Consents to export from Google', publishing: 'Publishing accounts', engines: 'Engines', clipFiles: 'Clip files', servers: 'Servers still running' },
    verdict: {
      erase: 'Holding the button disconnects and deletes what is listed, erases the organizations marked “Erased”, then erases the account. This cannot be undone.',
      leave: 'Holding the button takes the account out of its organizations, then erases it. This cannot be undone.',
      none: 'The account belongs to no organization. Holding the button erases it. This cannot be undone.',
      own: 'This is your own account. Another platform administrator must erase it.',
      refuse: 'This account cannot be erased yet: it is the last owner of an organization other people use.',
      held: 'This account cannot be erased yet: an organization of it keeps records the platform holds for good.',
      servers: 'This account cannot be erased yet: a server of an organization to erase is still running.',
    },
    hold: 'Erase the account',
    erasing: 'Erasing. Keep this page open until it answers.',
    unreadable: 'The confirmed plan could not be read. Show the plan again before you erase.',
    erased: 'Erased. Organizations erased: {erased}. Organizations the account left: {left}.',
    stopped: {
      refused: 'Stopped: the account is now the last owner of an organization other people use. Show the plan again once one of them is an owner.',
      held: 'Stopped: an organization of the account keeps records the platform holds for good.',
      changed: 'Stopped: the plan changed after you read it. Show the plan again before you erase.',
      servers: 'Stopped: a server of an organization to erase is still running.',
    },
    failed: 'It stopped while {step} and did not finish. What was disconnected or deleted stays so. Show the plan again and hold the button: it goes on from what is left.',
    unanswered: {
      plan: 'No answer came back, and reading a plan changes nothing. Reload the page and show the plan again.',
      erase: 'No answer came back, so the erasure may have run in part or in full. Reload the page and show the plan again: it says what is left, and holding the button goes on from there.',
    },
    steps: {
      plan: 'reading the plan',
      exports: 'ending consents to export from Google',
      publishing: 'disconnecting publishing accounts',
      engines: 'removing engines',
      'clip-files': 'deleting clip files',
      database: 'erasing the organizations',
      account: 'deleting the account',
    },
    job: 'In the log, this run is {job}.',
  },
  waiting: {
    unnamed: 'An organization without a name',
    since: 'Waiting since {when}.',
    failed: 'It could not be saved, and nothing changed. Try again in a minute.',
    unreadable: 'What was sent could not be read, and nothing changed. Reload the page and try again.',
  },
  review: {
    eyebrow: 'Handovers',
    title: 'Posts nobody knows the end of',
    body: 'A server on its way to its owner waits here when a post left it and no answer said whether the platform took it. Look at the account on the platform, then let the handover go on. The button publishes nothing and deletes nothing.',
    submit: 'I looked, continue',
    working: 'Saving…',
    none: 'No handover is waiting.',
    unread: 'The waiting handovers could not be read. Reload the page to try again.',
    lead: 'Look for these posts on the platform:',
    post: '{platform}, {account}: clip {clip}, sent {when}',
    unmatched: 'No record says which post it was. Look at the organization’s accounts for the last posts before {when}.',
    silent: 'The server’s engine did not say within six hours that it had finished. Check that it is running: while it stays silent, the handover comes back here.',
    done: 'Saved. The server is checked again within a few minutes. If nothing is left unknown the handover goes on, and if something is it comes back here.',
    moved: 'This handover changed after the page opened. Reload the page to see what it waits for.',
    unanswered: 'No answer came back, so it may have been saved. Press the button again: saying it twice changes nothing.',
  },
  stops: {
    eyebrow: 'Handovers',
    title: 'Servers that stopped on the way back',
    body: 'A server its owner gives back is wiped and rebuilt. It waits here when the rebuild did not finish, or when no answer said whether it began. Look at the server in the provider’s account, then say what you found.',
    working: 'Saving…',
    none: 'No server is stopped.',
    unread: 'The stopped servers could not be read. Reload the page to try again.',
    sent: 'The reinstall was sent {when}.',
    look: {
      rebuilding: 'The provider took the reinstall, and the server did not come up within three hours. Check that it runs, and start it if it is off.',
      verifying: 'The new system came up once and was not heard from again within three hours. Check that the server runs and reaches the internet, and restart it if it does not.',
      reinstall: 'No answer said whether the provider took the reinstall, and its record does not show it. Look for a reinstall in the server’s history there. If there is none, it is sent again and wipes the server, as its owner approved.',
    },
    goOn: 'I looked, continue',
    taken: 'It was reinstalled',
    notTaken: 'It was not reinstalled',
    heard: {
      step: 'Saved. The rebuild goes on, and if it stops again the server comes back here.',
      taken: 'Saved. The rebuilt server is checked within a few minutes.',
      notTaken: 'Saved. The reinstall is sent again within a few minutes.',
    },
    late: 'This server moved on after the page opened. Reload the page to see where it stands.',
    unanswered: 'No answer came back, so it may have been saved. Reload the page to see where the server stands.',
  },
}

const ar: PlatformCopy = {
  vault: vaultCopy('ar'),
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
    moved: 'قيم تغيّرت عند كل محاولة كتابة فتُركت كما هي، وعددها {moved}. شغّل هذا مرة أخرى، ولا تحذف المفتاح السابق حتى لا يبقى شيء.',
    passedOver: 'صفوف مختومة للخادم الجديد لا بهذا المفتاح، فتُركت كما هي، وعددها {count}.',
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
  handover: {
    eyebrow: 'الانتقال',
    title: 'تسليم الإعدادات للخادم الجديد',
    body: 'يختم نسخة من مفاتيح الموقع فلا يفتحها إلا الخادم الجديد. لا يُعرض شيء ولا يُنزَّل، ويظل الموقع يعمل كما هو، ولا يحدث هذا إلا مرة واحدة.',
    hold: 'اختم وسلّم',
    working: 'جارٍ الختم…',
    done: 'تمّ. خُتم للخادم الجديد {handed} من {known} من الإعدادات.',
    already: 'تمّ هذا من قبل. يحدث مرة واحدة، ولم يتغيّر شيء.',
    stale: 'يلزم لهذا تسجيل دخول خلال آخر عشر دقائق. سجّل الخروج، ثم سجّل الدخول، واضغط خلال عشر دقائق.',
    noVaultKey: 'لم يُسلَّم شيء: المفتاح الذي يفتح الأسرار المحفوظة غير مضبوط هنا.',
    tooLong: 'لم يُسلَّم شيء: أحد الإعدادات أطول من أن يُختم.',
    failed: 'تعذّر الحفظ. سجّل الدخول من جديد واضغط مرة أخرى: إن كان قد حُفظ فسيقول الردّ ذلك.',
    unanswered: 'لم يصل ردّ، فربما تمّ. أعِد تحميل الصفحة واضغط مرة أخرى: سيقول الردّ ذلك.',
  },
  erasure: {
    eyebrow: 'الحسابات',
    title: 'مسح حساب',
    body: 'حين يطلب شخص حذف حسابه، اكتب البريد الإلكتروني الذي سجّل به أو معرّف حسابه. تعرض الخطة ما سيحدث لكل مؤسسة من مؤسساته قبل أن يُمسح أي شيء.',
    submit: 'اعرض الخطة',
    working: 'جارٍ قراءة الخطة…',
    field: 'البريد الإلكتروني أو معرّف الحساب',
    empty: 'اكتب البريد الإلكتروني الذي سجّل به الشخص، أو معرّف حسابه.',
    unplanned: {
      'no-account': 'لا يوجد حساب بهذا البريد أو المعرّف.',
      'two-accounts': 'سجّل حسابان بهذا البريد. اكتب معرّف الحساب بدلًا منه.',
      unread: 'تعذّرت قراءة الخطة ولم يتغيّر شيء. حاول مرة أخرى بعد دقيقة.',
    },
    unnamed: 'مؤسسة بلا اسم',
    fates: {
      erase: { label: 'تُمسح', line: 'الحساب عضوها الوحيد، فتُمسح بكل ما فيها.' },
      leave: { label: 'تبقى', line: 'فيها أعضاء آخرون، فتبقى ويخرج الحساب منها.' },
      refuse: { label: 'مرفوضة', line: 'الحساب آخر مالك لها ويستخدمها آخرون. يجب أن يصبح أحدهم مالكًا أولًا.' },
      held: { label: 'محجوزة', line: 'فيها سجلات تحفظها المنصّة دائمًا، فلا تُمسح حتى يتقرّر ما يبقى من مؤسسة كهذه.' },
    },
    outsideLead: 'يُفصل ويُحذف أولًا:',
    outside: { exportGrants: 'موافقات التصدير من Google', publishing: 'حسابات النشر', engines: 'المحرّكات', clipFiles: 'ملفات المقاطع', servers: 'خوادم ما زالت تعمل' },
    verdict: {
      erase: 'الضغط المطوّل على الزر يفصل ما في القائمة ويحذفه، ثم يمسح المؤسسات المعلَّمة «تُمسح»، ثم يمسح الحساب. لا يمكن التراجع عن ذلك.',
      leave: 'الضغط المطوّل على الزر يُخرج الحساب من مؤسساته ثم يمسحه. لا يمكن التراجع عن ذلك.',
      none: 'الحساب ليس عضوًا في أي مؤسسة. الضغط المطوّل على الزر يمسحه. لا يمكن التراجع عن ذلك.',
      own: 'هذا حسابك أنت، فيمسحه مدير آخر للمنصّة.',
      refuse: 'لا يمكن مسح هذا الحساب بعد: هو آخر مالك لمؤسسة يستخدمها آخرون.',
      held: 'لا يمكن مسح هذا الحساب بعد: في إحدى مؤسساته سجلات تحفظها المنصّة دائمًا.',
      servers: 'لا يمكن مسح هذا الحساب بعد: خادم لمؤسسة ستُمسح ما زال يعمل.',
    },
    hold: 'امسح الحساب',
    erasing: 'جارٍ المسح. أبقِ هذه الصفحة مفتوحة حتى يأتي الرد.',
    unreadable: 'تعذّرت قراءة الخطة المؤكَّدة. اعرض الخطة مرة أخرى قبل المسح.',
    erased: 'تمّ المسح. المؤسسات الممسوحة: {erased}. المؤسسات التي خرج منها الحساب: {left}.',
    stopped: {
      refused: 'توقّف: صار الحساب آخر مالك لمؤسسة يستخدمها آخرون. اعرض الخطة مرة أخرى بعد أن يصبح أحدهم مالكًا.',
      held: 'توقّف: في إحدى مؤسسات الحساب سجلات تحفظها المنصّة دائمًا.',
      changed: 'توقّف: تغيّرت الخطة بعد أن قرأتها. اعرض الخطة مرة أخرى قبل المسح.',
      servers: 'توقّف: خادم لمؤسسة ستُمسح ما زال يعمل.',
    },
    failed: 'توقّف أثناء {step} ولم يكتمل. ما فُصل أو حُذف يبقى كذلك. اعرض الخطة مرة أخرى واضغط على الزر مطوّلًا، فيكمل مما بقي.',
    unanswered: {
      plan: 'لم يصل ردّ، وقراءة الخطة لا تغيّر شيئًا. أعِد تحميل الصفحة واعرض الخطة مرة أخرى.',
      erase: 'لم يصل ردّ، فربما جرى المسح كله أو بعضه. أعِد تحميل الصفحة واعرض الخطة مرة أخرى: تقول ما بقي، والضغط المطوّل على الزر يكمل منه.',
    },
    steps: {
      plan: 'قراءة الخطة',
      exports: 'إنهاء موافقات التصدير من Google',
      publishing: 'فصل حسابات النشر',
      engines: 'إزالة المحرّكات',
      'clip-files': 'حذف ملفات المقاطع',
      database: 'مسح المؤسسات',
      account: 'حذف الحساب',
    },
    job: 'رقم هذه العملية في السجل: {job}.',
  },
  waiting: {
    unnamed: 'مؤسسة بلا اسم',
    since: 'ينتظر منذ {when}.',
    failed: 'تعذّر الحفظ ولم يتغيّر شيء. حاول مرة أخرى بعد دقيقة.',
    unreadable: 'تعذّرت قراءة ما أُرسل ولم يتغيّر شيء. أعِد تحميل الصفحة وحاول مرة أخرى.',
  },
  review: {
    eyebrow: 'التسليم',
    title: 'منشورات لا يُعرف كيف انتهت',
    body: 'ينتظر هنا الخادم الذي يُسلَّم إلى مالكه إذا خرج منه منشور ولم يصل ردّ يقول هل قبلته المنصّة. انظر إلى الحساب على المنصّة، ثم دع التسليم يكمل. الزر لا ينشر شيئًا ولا يحذف شيئًا.',
    submit: 'نظرتُ، أكمِل',
    working: 'جارٍ الحفظ…',
    none: 'لا تسليم ينتظر.',
    unread: 'تعذّرت قراءة عمليات التسليم المنتظرة. أعِد تحميل الصفحة وحاول مرة أخرى.',
    lead: 'ابحث عن هذه المنشورات على المنصّة:',
    post: '{platform}، {account}: المقطع {clip}، أُرسل {when}',
    unmatched: 'لا سجل يقول أي منشور هو. انظر في حسابات المؤسسة إلى آخر المنشورات قبل {when}.',
    silent: 'لم يقل محرّك الخادم خلال ست ساعات إنه أنهى عمله. تأكّد من أنه يعمل، فما دام صامتًا يعود التسليم إلى هنا.',
    done: 'حُفظ. يُفحص الخادم مرة أخرى خلال دقائق، فيكمل التسليم إن لم يبقَ شيء غير معروف، ويعود إلى هنا إن بقي.',
    moved: 'تغيّر هذا التسليم بعد فتح الصفحة. أعِد تحميل الصفحة لترى ما ينتظره.',
    unanswered: 'لم يصل ردّ، فربما حُفظ. اضغط الزر مرة أخرى: تكراره لا يغيّر شيئًا.',
  },
  stops: {
    eyebrow: 'التسليم',
    title: 'خوادم توقّفت في طريق عودتها',
    body: 'الخادم الذي يعيده مالكه يُمسح ويُبنى من جديد. ينتظر هنا إذا لم يكتمل بناؤه، أو إذا لم يصل ردّ يقول هل بدأ. انظر إلى الخادم في حساب المزوّد، ثم قل ما وجدته.',
    working: 'جارٍ الحفظ…',
    none: 'لا خادم متوقّف.',
    unread: 'تعذّرت قراءة الخوادم المتوقّفة. أعِد تحميل الصفحة وحاول مرة أخرى.',
    sent: 'أُرسلت إعادة التثبيت {when}.',
    look: {
      rebuilding: 'قبل المزوّد إعادة التثبيت، ولم يقم الخادم خلال ثلاث ساعات. تأكّد من أنه يعمل، وشغّله إن كان متوقفًا.',
      verifying: 'قام النظام الجديد مرة، ثم لم يُسمع منه خلال ثلاث ساعات. تأكّد من أن الخادم يعمل ويصل إلى الإنترنت، وأعِد تشغيله إن لم يكن كذلك.',
      reinstall: 'لم يصل ردّ يقول هل قبل المزوّد إعادة التثبيت، وسجلّه لا يُظهرها. ابحث عنها في تاريخ الخادم هناك. إن لم تجدها أُرسلت مرة أخرى ومُسح الخادم، كما وافق مالكه.',
    },
    goOn: 'نظرتُ، أكمِل',
    taken: 'أُعيد تثبيته',
    notTaken: 'لم يُعَد تثبيته',
    heard: {
      step: 'حُفظ. يكمل البناء، وإن توقّف مرة أخرى عاد الخادم إلى هنا.',
      taken: 'حُفظ. يُفحص الخادم الجديد خلال دقائق.',
      notTaken: 'حُفظ. تُرسل إعادة التثبيت مرة أخرى خلال دقائق.',
    },
    late: 'انتقل هذا الخادم إلى خطوة أخرى بعد فتح الصفحة. أعِد تحميل الصفحة لترى أين وصل.',
    unanswered: 'لم يصل ردّ، فربما حُفظ. أعِد تحميل الصفحة لترى أين وصل الخادم.',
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
