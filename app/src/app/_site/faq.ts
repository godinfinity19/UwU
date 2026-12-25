import type { Locale } from '@/lib/i18n';

import { builtNames, builtOrNames, soonNames } from './content';

/**
 * ── The questions ────────────────────────────────────────────────────────────
 *
 * One list for the landing's five, the FAQ page, the pricing page's billing
 * questions and the FAQ page's structured data (`jsonld.ts`): an answer edited
 * here changes everywhere it is shown, and the answers a search engine reads are
 * the answers on the page. Two complete voices behind one type, like
 * `content.ts`. Engine names are composed from the registry.
 */

export type Faq = { readonly q: string; readonly a: string };

/** The FAQ page's topics beyond the landing's five (which open the page as "Getting started"). */
export const FAQ_GROUPS = ['security', 'engines', 'servers', 'billing'] as const;
export type FaqGroup = (typeof FAQ_GROUPS)[number];

export type FaqCopy = {
  eyebrow: string;
  title: string;
  more: string;
  /** the landing's five — and the FAQ page's first group */
  start: string;
  /** beside the landing's questions: the way to a person */
  ask: { title: string; body: string; action: string };
  items: readonly Faq[];
  groups: Record<FaqGroup, { title: string; items: readonly Faq[] }>;
};

const FAQ_EN: FaqCopy = {
  eyebrow: 'FAQ',
  title: 'Direct answers before you sign up.',
  more: 'All questions',
  start: 'Getting started',
  ask: { title: 'Still have a question?', body: 'Write to us. The person who builds UwUMat9 reads every message and answers it.', action: 'Write to support' },
  items: [
    { q: `Do I need to understand ${builtOrNames('en')}?`, a: 'No. You connect your engine once, with its address and a key, and after that you pick workflows and read a status. If you know it well, nothing is hidden from you: the engine stays yours.' },
    { q: 'What do you store?', a: 'Your engine’s address and a sealed API key, the workflows we installed, and run metadata: status, start, end and name. Not the data that flowed through a run.' },
    { q: 'Which engines work today?', a: `Built today: ${builtNames('en')}. On the roadmap, shown locked with a Soon badge until their adapters ship: ${soonNames('en')}.` },
    { q: 'Can you run the engine for me?', a: 'Yes, that is the managed server: a server dedicated to your business and run by us, powered by n8n. Talk to us and we set it up with you.' },
    { q: 'What does it cost?', a: 'Nothing during launch. Paid plans are shown so you can plan around them, and are marked not live until they are.' },
  ],
  groups: {
    security: {
      title: 'Security and your data',
      items: [
        { q: 'How is my engine’s API key protected?', a: 'It is encrypted with AES-256-GCM before it is stored, decrypted only on our server at the moment a request is made, and sent only to the host you entered. The key that seals it can be rotated without downtime.' },
        { q: 'Can someone point UwUMat9 at a private address?', a: 'No. Before an engine address is saved or called, the server resolves it and refuses anything private, internal or local, and it never follows a redirect to another host.' },
        { q: 'Do you see the data my workflows process?', a: 'No. We read run status, timing and the workflow’s name. The execution data, meaning the orders, messages and records that flowed through a run, is never requested, so it never leaves your engine. Two things do pass through our server, and we keep no copy of either. The first is the clips and stories your runs make: to your browser when you play or download them, to the platforms you chose when they are published, and as small copies to Google, which writes their words and makes their thumbnails on our account. The second is the video file you send us to make clips from: to your engine, and its sound to Cloudflare, which turns the speech into text.' },
        { q: 'Who in my team can do what?', a: 'Four roles: owner, admin, member and viewer. Connecting or removing an engine is an owner or admin action, syncing runs is open to members, and viewers read. Every rule is checked on the server, not only hidden in the interface.' },
        { q: 'How do I delete my data?', a: 'Removing a connection deletes its sealed key, its installed workflows and its synced runs from UwUMat9 at once, and nothing on the engine is touched. To delete your whole account, write to Support@UwUMat9.com or follow the data deletion page.' },
      ],
    },
    engines: {
      title: 'Engines and workflows',
      items: [
        { q: 'What happens to workflows I built myself?', a: 'Nothing changes: they keep running on your engine. Their runs sync next to the ones we installed, marked as yours, so the run history shows everything the engine did.' },
        { q: 'What if my engine is unreachable?', a: 'The connection shows the engine’s own answer (unreachable, key rejected, or an error status) and the run history keeps what it already had. Fix the cause and test the connection again from the Engines page.' },
        { q: `When will ${soonNames('en')} work?`, a: 'They are on the roadmap and shown locked until their adapters ship. We do not publish dates for them; the badge flips the day the code exists, as it did for Make.' },
        { q: 'Can you build a workflow that is not in the catalogue?', a: 'Yes. Describe the job in plain words and we design the workflow with you, install it on your engine, and you watch it run from the same workspace.' },
      ],
    },
    servers: {
      title: 'Managed servers',
      items: [
        { q: 'What is the difference between managed and self-managed?', a: 'Managed: the server is dedicated to you and runs on our account, n8n stays closed, and we build the workflows while you watch them in your panel. Self-managed: you install n8n yourself, build in its editor, and connect it to your panel.' },
        { q: 'Can I open n8n on a managed server?', a: 'No. On a managed server n8n is closed to customers by design; you see status, runs and insights in your panel. If you want the editor, run n8n yourself and connect it. That is the self-managed way.' },
        { q: 'Can I take my access away from you?', a: 'On a self-managed server, yes, at any time: revoke the key or the access you gave us, and we keep only what your panel already synced. A managed server is ours to run, so it ends when you cancel it.' },
      ],
    },
    billing: {
      title: 'Plans and billing',
      items: [
        { q: 'Do you take a card to start?', a: 'No. No card is taken anywhere on the site or in the workspace. Everything is free during the launch period.' },
        { q: 'When will paid plans start?', a: 'Prices will be published on this site before any plan is sold. Until then the Business and Scale tiers are marked not live.' },
        { q: 'How is a managed server paid for?', a: 'Month by month, through us, once ordering opens. Today a server is arranged with you directly, so talk to us first.' },
      ],
    },
  },
};

const FAQ_AR: FaqCopy = {
  eyebrow: 'الأسئلة الشائعة',
  title: 'إجابات مباشرة قبل أن تسجّل.',
  more: 'كل الأسئلة',
  start: 'البداية',
  ask: { title: 'ما زال لديك سؤال؟', body: 'راسلنا. من يبني UwUMat9 يقرأ كل رسالة ويجيب عنها.', action: 'راسل الدعم' },
  items: [
    { q: `هل أحتاج أن أفهم ${builtOrNames('ar')}؟`, a: 'لا. تربط محرّكك مرة واحدة بعنوانه ومفتاح، وبعدها تختار مسارات وتقرأ حالة. وإن كنت تعرفه جيدًا فلا شيء مخفيّ عنك: المحرّك يبقى ملكك.' },
    { q: 'ماذا تخزّنون؟', a: 'عنوان محرّكك ومفتاح الواجهة البرمجية مختومًا، ومسارات العمل التي ثبّتناها، وبيانات التشغيل الوصفية: الحالة والبداية والنهاية والاسم. لا البيانات التي مرّت في التشغيل.' },
    { q: 'أي المحرّكات يعمل اليوم؟', a: `المبنيّ اليوم: ${builtNames('ar')}. وعلى خارطة الطريق، معروضة مقفلة بشارة «قريبًا» حتى تصدر موصّلاتها: ${soonNames('ar')}.` },
    { q: 'هل تشغّلون المحرّك بدلًا مني؟', a: 'نعم، هذا هو الخادم المُدار: خادم مخصّص لعملك ونديره نحن، يعمل بـ n8n. تواصل معنا ونجهّزه معك.' },
    { q: 'كم التكلفة؟', a: 'لا شيء خلال الإطلاق. الخطط المدفوعة معروضة لتخطّط حولها، وموسومة «غير متاح بعد» حتى تصبح كذلك.' },
  ],
  groups: {
    security: {
      title: 'الأمان وبياناتك',
      items: [
        { q: 'كيف يُحمى مفتاح محرّكي؟', a: 'يُشفَّر بـ AES-256-GCM قبل حفظه، ولا يُفكّ إلا على خادمنا لحظة إرسال الطلب، ولا يُرسل إلا إلى المضيف الذي أدخلته. ومفتاح الختم نفسه يمكن تدويره بلا توقّف.' },
        { q: 'هل يمكن توجيه UwUMat9 إلى عنوان داخلي؟', a: 'لا. قبل حفظ عنوان المحرّك أو الاتصال به، يحلّ الخادم العنوان ويرفض أي عنوان خاص أو داخلي أو محلي، ولا يتبع أبدًا تحويلًا إلى مضيف آخر.' },
        { q: 'هل ترون البيانات التي تعالجها مساراتي؟', a: 'لا. نقرأ حالة التشغيل وتوقيته واسم المسار. أما بيانات التنفيذ، أي الطلبات والرسائل والسجلات التي مرّت في التشغيل، فلا نطلبها أبدًا، فلا تغادر محرّكك. ويمرّ عبر خادمنا شيئان لا نحتفظ بنسخة من أيّ منهما. الأول هو المقاطع والقصص التي تصنعها تشغيلاتك: إلى متصفّحك حين تشغّلها أو تنزّلها، وإلى المنصات التي اخترتها حين تُنشر، ونسخ صغيرة منها إلى Google التي تكتب كلماتها وتصنع صورها المصغّرة على حسابنا. والثاني هو ملف الفيديو الذي ترسله لنصنع منه المقاطع: إلى محرّكك، وصوته إلى Cloudflare التي تحوّل الكلام إلى نص.' },
        { q: 'من في فريقي يستطيع فعل ماذا؟', a: 'أربعة أدوار: مالك، ومدير، وعضو، ومشاهد. ربط محرّك أو إزالته من صلاحيات المالك أو المدير، ومزامنة التشغيلات متاحة للأعضاء، والمشاهد يقرأ فقط. وكل قاعدة تُفحص على الخادم، لا تُخفى في الواجهة فحسب.' },
        { q: 'كيف أحذف بياناتي؟', a: 'إزالة اتصال تحذف مفتاحه المختوم ومساراته المثبّتة وتشغيلاته المزامَنة من UwUMat9 فورًا، دون المساس بأي شيء على المحرّك. ولحذف حسابك بالكامل راسل Support@UwUMat9.com أو اتّبع صفحة حذف البيانات.' },
      ],
    },
    engines: {
      title: 'المحرّكات ومسارات العمل',
      items: [
        { q: 'ماذا يحدث للمسارات التي بنيتها بنفسي؟', a: 'لا يتغيّر شيء: تستمر في العمل على محرّكك. وتُزامَن تشغيلاتها بجوار ما ثبّتناه نحن، موسومة بأنها لك، فيعرض سجل التشغيلات كل ما فعله المحرّك.' },
        { q: 'ماذا لو تعذّر الوصول إلى محرّكي؟', a: 'يعرض الاتصال إجابة المحرّك نفسه (تعذّر الوصول، أو رُفض المفتاح، أو حالة خطأ) ويحتفظ سجل التشغيلات بما لديه. أصلح السبب ثم اختبر الاتصال مجددًا من صفحة المحرّكات.' },
        { q: `متى يعمل ${soonNames('ar')}؟`, a: 'هي على خارطة الطريق وتُعرض مقفلة حتى تصدر موصّلاتها. لا ننشر لها مواعيد؛ تنقلب الشارة يوم يوجد الكود، كما حدث مع Make.' },
        { q: 'هل تبنون مسارًا غير موجود في الكتالوج؟', a: 'نعم. اشرح المهمة بكلمات بسيطة ونصمّم المسار معك، ونثبّته على محرّكك، وتراقبه يعمل من مساحة العمل نفسها.' },
      ],
    },
    servers: {
      title: 'الخوادم المُدارة',
      items: [
        { q: 'ما الفرق بين المُدار والذي أديره بنفسي؟', a: 'المُدار: الخادم مخصّص لك ويعمل على حسابنا، ويبقى n8n مغلقًا، ونبني نحن المسارات وتراقبها أنت من لوحتك. وبإدارتك: تثبّت n8n بنفسك، وتبني في محرّره، وتربطه بلوحتك.' },
        { q: 'هل أستطيع فتح n8n على الخادم المُدار؟', a: 'لا. على الخادم المُدار يبقى n8n مغلقًا أمام العملاء عن قصد، وترى الحالة والتشغيلات والمؤشّرات من لوحتك. وإن أردت المحرّر فشغّل n8n بنفسك واربطه، وهذه هي الطريقة الثانية.' },
        { q: 'هل أستطيع سحب صلاحيتكم؟', a: 'على الخادم الذي تديره بنفسك، نعم، في أي وقت: اسحب المفتاح أو الصلاحية التي أعطيتنا إياها، ولا يبقى لدينا إلا ما زامنته لوحتك بالفعل. أما الخادم المُدار فنحن من يشغّله، وينتهي حين تلغيه.' },
      ],
    },
    billing: {
      title: 'الخطط والفوترة',
      items: [
        { q: 'هل تأخذون بطاقة للبدء؟', a: 'لا. لا تُؤخذ بطاقة في أي مكان من الموقع أو مساحة العمل. كل شيء مجاني خلال فترة الإطلاق.' },
        { q: 'متى تبدأ الخطط المدفوعة؟', a: 'ستُنشر الأسعار على هذا الموقع قبل بيع أي خطة. وحتى ذلك الحين تبقى مستويات الأعمال والتوسّع موسومة «غير متاح بعد».' },
        { q: 'كيف يُدفع ثمن الخادم المُدار؟', a: 'شهرًا بشهر، عبرنا، حين يُفتح الطلب. واليوم يُرتَّب الخادم معك مباشرة، فتواصل معنا أولًا.' },
      ],
    },
  },
};

const FAQ: Record<Locale, FaqCopy> = { en: FAQ_EN, ar: FAQ_AR };

export function faqCopy(locale: Locale): FaqCopy {
  return FAQ[locale];
}

export type FaqSection = { readonly id: 'start' | FaqGroup; readonly title: string; readonly items: readonly Faq[] };

/**
 * The FAQ page, in order: the landing's five as "Getting started", then each
 * topic. The page renders it and its structured data describes it — one list,
 * so the answers a search engine reads are the answers on the page.
 */
export function faqSections(locale: Locale): readonly FaqSection[] {
  const faq = FAQ[locale];
  return [{ id: 'start', title: faq.start, items: faq.items }, ...FAQ_GROUPS.map((id) => ({ id, ...faq.groups[id] }))];
}
