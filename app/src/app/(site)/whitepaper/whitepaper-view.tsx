'use client'

import { PageIntro } from '@/app/_site/PageIntro'
import { CONTAINER } from '@/app/_site/Section'
import { SitePageShell } from '@/app/_site/SitePageShell'
import { LEGAL_NAME, builtNames, soonNames } from '@/app/_site/content'
import { CallToAction } from '@/app/_site/sections/CallToAction'
import { cn } from '@/lib/cn'
import type { Locale } from '@/lib/i18n'
import { usePrefs } from '@/lib/prefs'
import { RevealBlock } from '@/components/motion/Reveal'

/**
 * The whitepaper (ADR-084): how the control plane is built, what it keeps and
 * what it never touches, how it is secured, how servers are offered, and what
 * comes next. Every sentence about the product is checked against the code and
 * the ADRs it cites; anything not built says so. Engine names are composed from
 * the registry, so the paper changes the day an adapter ships.
 */

type Chapter = { readonly id: string; readonly title: string; readonly html: string }
type Paper = { eyebrow: string; title: string; lede: string; contents: string; version: string; chapters: readonly Chapter[] }

const BUILT_EN = builtNames('en')
const SOON_EN = soonNames('en')
const BUILT_AR = builtNames('ar')
const SOON_AR = soonNames('ar')

const PAPER_EN: Paper = {
  eyebrow: 'Whitepaper',
  title: 'The automation control plane',
  lede: 'How UwUMat9 is built, what it keeps and what it never touches, how it is secured, and where it is going.',
  contents: 'Contents',
  version: 'Version 1.0 · October 24, 2026',
  chapters: [
    {
      id: 'abstract',
      title: 'Abstract',
      html: `<p>Automation can run most of the routine in a business, and it still asks for a programmer. UwUMat9 is an automation control plane: a layer that connects the engines businesses already use (${BUILT_EN} today), installs and watches workflows on them, and gives the owner one panel to see everything run.</p>
<p>This paper describes how it is built, what it stores and what it never touches, how it is secured, how servers are offered, and what comes next. What is described as built exists in the code today. Everything else is marked as planned.</p>`,
    },
    {
      id: 'problem',
      title: 'The problem',
      html: `<p>Automation engines are powerful and general. Building on them means nodes, credentials, requests between services and the handling of every way they fail. That suits a developer; it does not suit a shop owner, a clinic or a creator who knows exactly what should happen and has no time to learn how.</p>
<p>The usual answers leave a gap. A template shop sells a file and leaves the owner to install it. An agency builds the workflow and leaves nothing to watch. What is missing is someone who builds the workflow with the owner, and one place where the owner can see that it runs.</p>`,
    },
    {
      id: 'control-plane',
      title: 'A control plane, not another engine',
      html: `<p>The idea is borrowed from networking: a data plane carries the traffic, and a control plane configures and observes it. In UwUMat9 the engines are the data plane. They run the workflows and carry the data. UwUMat9 is the control plane: it connects, installs, switches and watches.</p>
<p>Three things follow. A customer’s data stays on the engine, because the control plane never asks for it. Workflows outlive us, because they are ordinary workflows in the engine. And a customer who moves to another engine keeps the same panel.</p>
<p>The control plane itself is a web application on Cloudflare Workers, with its data in a Supabase Postgres database where every row belongs to an organization.</p>`,
    },
    {
      id: 'engines',
      title: 'Engines behind one port',
      html: `<p>Every engine is reached through one interface, the <code>AutomationEnginePort</code>: test a connection, list workflows, read one as a shape, install it, switch it on or off, remove it, and list its runs. Two adapters are built: <strong>n8n</strong>, over its public REST API with the instance’s key, and <strong>Make</strong>, over its API with a token for one zone. ${SOON_EN} are planned.</p>
<p>Every adapter follows the same rules. A remote failure is a result, not an exception. Credentials are passed for each call and never kept by the adapter. The adapter decides where a key may be sent before it is stored. And every request goes through one hardened function: a timeout, no redirect followed, an answer read no further than its size limit and checked against its expected shape.</p>`,
    },
    {
      id: 'data',
      title: 'What is stored, and what never is',
      html: `<p><strong>Stored:</strong> the account (email and name), its organizations and roles, each engine’s address, name and sealed key, the workflows installed and where, and the metadata of runs: status, start, end and the workflow’s name.</p>
<p><strong>Never stored:</strong> the data inside a run, which is never requested; a workflow’s settings and credentials, since the read-only viewer takes names, types and links only; and any key in plain text.</p>`,
    },
    {
      id: 'security',
      title: 'Security model',
      html: `<ul>
<li><strong>Keys.</strong> Encrypted with <span class="whitespace-nowrap">AES-256-GCM</span> in versioned envelopes. The key that seals them can be rotated by a platform administrator without downtime.</li>
<li><strong>Tenancy.</strong> Row-level security in Postgres keeps each organization’s rows to its members. No client role writes to the database: the server checks the person’s role, then writes for the organization.</li>
<li><strong>Network.</strong> An engine address is resolved and checked before it is saved or called; private, internal and local addresses are refused, and redirects are not followed. Answers are capped in size and in the length of every list.</li>
<li><strong>Abuse.</strong> Sign-in, sign-up and recovery are limited per address, and every call to an engine is paced per person.</li>
<li><strong>Browser.</strong> A content security policy with a fresh nonce for every request, HTTPS everywhere, and no framing by other sites.</li>
<li><strong>Process.</strong> Secrets are scanned before a change is saved and again when it is pushed; every database migration runs against a real Postgres in the tests; every page is checked in a browser before a deploy.</li>
</ul>`,
    },
    {
      id: 'servers',
      title: 'Two ways to have a server',
      html: `<p><strong>Managed.</strong> A server dedicated to one customer, on our provider account, billed month by month. n8n is installed on it and kept closed: no editor, no key and no shell for the customer. The customer sees settings, status, insights and analytics in the panel, and we build the workflows.</p>
<p><strong>Self-managed.</strong> The customer installs n8n on a fresh server, from us or from any provider, and connects it. The customer builds in the editor and can take our access away at any time.</p>
<p>Status: the hosting layer and its first provider are in the code, and the connection to the provider can be checked from the dashboard. Ordering a server when a customer pays is not built yet, so servers are arranged by hand until it is.</p>`,
    },
    {
      id: 'honesty',
      title: 'Honest status, by construction',
      html: `<p>One registry says which engines and features are built. The site and the dashboard both read it, and a test checks it against the code in both directions: an entry marked built must have code behind it, and an entry marked planned fails the test on the day its code appears. A page cannot sell what does not exist, and a feature cannot ship without its badge changing.</p>`,
    },
    {
      id: 'roadmap',
      title: 'Roadmap',
      html: `<p>Planned, in no promised order: adapters for ${SOON_EN}; ordering managed servers on payment; capability slots, to connect Google, Microsoft, Meta or a store once for every workflow that needs them; a catalogue that installs in one step; an assistant that drafts a workflow from a description; a help centre; and a Discord community. No dates are published. Each item changes from planned to built on the day its code exists.</p>`,
    },
    {
      id: 'company',
      title: 'The company',
      html: `<p>UwUMat9 is built by <strong>${LEGAL_NAME}</strong>, a single-member company whose founder designs and builds the product and answers its support. Questions about this paper are welcome at <a href="mailto:Support@UwUMat9.com">Support@UwUMat9.com</a>.</p>`,
    },
  ],
}

const PAPER_AR: Paper = {
  eyebrow: 'الورقة البيضاء',
  title: 'طبقة التحكم في الأتمتة',
  lede: 'كيف بُني UwUMat9، وما يحتفظ به وما لا يلمسه أبدًا، وكيف يُحمى، وإلى أين يتّجه.',
  contents: 'المحتويات',
  version: 'الإصدار 1.0 · 24 أكتوبر 2026',
  chapters: [
    {
      id: 'abstract',
      title: 'ملخّص',
      html: `<p>تستطيع الأتمتة أن تدير أغلب الأعمال المتكرّرة في أي نشاط، ولا تزال تحتاج مبرمجًا. UwUMat9 طبقة تحكّم في الأتمتة: طبقة تربط المحرّكات التي تستخدمها الأعمال بالفعل (${BUILT_AR} اليوم)، وتثبّت مسارات العمل عليها وتراقبها، وتعطي صاحب العمل لوحة واحدة يرى منها كل شيء يعمل.</p>
<p>تصف هذه الورقة كيف بُني، وما يخزّنه وما لا يلمسه أبدًا، وكيف يُحمى، وكيف تُقدَّم الخوادم، وما الذي يأتي بعد ذلك. ما يوصف بأنه مبنيّ موجود في الكود اليوم، وكل ما عداه موسوم بأنه مخطَّط.</p>`,
    },
    {
      id: 'problem',
      title: 'المشكلة',
      html: `<p>محرّكات الأتمتة قوية وعامة. والبناء عليها يعني العُقد، والاعتمادات، والطلبات بين الخدمات، والتعامل مع كل طريقة قد تفشل بها. وهذا يناسب المطوّر، ولا يناسب صاحب متجر أو عيادة أو صانع محتوى يعرف بالضبط ما يجب أن يحدث وليس لديه وقت ليتعلّم كيف.</p>
<p>والإجابات المعتادة تترك فجوة. متجر القوالب يبيع ملفًا ويترك صاحب العمل ليثبّته. والوكالة تبني المسار ولا تترك شيئًا للمراقبة. وما ينقص هو من يبني المسار مع صاحب العمل، ومكان واحد يرى فيه صاحب العمل أنه يعمل.</p>`,
    },
    {
      id: 'control-plane',
      title: 'طبقة تحكّم، لا محرّك آخر',
      html: `<p>الفكرة مستعارة من الشبكات: طبقة البيانات تنقل الحركة، وطبقة التحكّم تضبطها وتراقبها. وفي UwUMat9 المحرّكات هي طبقة البيانات: هي التي تشغّل المسارات وتحمل البيانات. وUwUMat9 هو طبقة التحكّم: يربط، ويثبّت، ويشغّل ويوقف، ويراقب.</p>
<p>ويترتّب على ذلك ثلاثة أمور. بيانات العميل تبقى على المحرّك، لأن طبقة التحكّم لا تطلبها أبدًا. والمسارات تبقى بعدنا، لأنها مسارات عادية داخل المحرّك. والعميل الذي ينتقل إلى محرّك آخر يحتفظ باللوحة نفسها.</p>
<p>وطبقة التحكّم نفسها تطبيق ويب على Cloudflare Workers، وبياناتها في قاعدة Supabase تعمل بـ Postgres، وكل صفّ فيها ينتمي إلى مؤسسة.</p>`,
    },
    {
      id: 'engines',
      title: 'المحرّكات خلف منفذ واحد',
      html: `<p>يُوصَل إلى كل محرّك عبر واجهة واحدة: اختبار الاتصال، وسرد المسارات، وقراءة مسار كشكل، وتثبيته، وتشغيله وإيقافه، وإزالته، وسرد تشغيلاته. وهناك موصّلان مبنيّان: <strong>n8n</strong> عبر واجهته البرمجية العامة بمفتاح النسخة، و<strong>Make</strong> عبر واجهته البرمجية برمز لمنطقة واحدة. أما ${SOON_AR} فمخطّط لها.</p>
<p>وكل موصّل يلتزم القواعد نفسها. الفشل البعيد نتيجة لا استثناء. والاعتمادات تُمرَّر مع كل طلب ولا يحتفظ بها الموصّل. والموصّل يقرّر إلى أين يجوز إرسال المفتاح قبل حفظه. وكل طلب يمرّ عبر دالة واحدة محصّنة: مهلة زمنية، ولا تحويل يُتّبع، وإجابة لا تُقرأ بعد حدّ حجمها وتُفحص على شكلها المتوقّع.</p>`,
    },
    {
      id: 'data',
      title: 'ما يُخزَّن، وما لا يُخزَّن أبدًا',
      html: `<p><strong>يُخزَّن:</strong> الحساب (البريد والاسم)، ومؤسساته وأدواره، وعنوان كل محرّك واسمه ومفتاحه المختوم، والمسارات المثبّتة وأين، والبيانات الوصفية للتشغيلات: الحالة والبداية والنهاية واسم المسار.</p>
<p><strong>لا يُخزَّن أبدًا:</strong> البيانات داخل التشغيل، فهي لا تُطلب أبدًا؛ وإعدادات المسار واعتماداته، لأن العارض للقراءة فقط يأخذ الأسماء والأنواع والروابط وحدها؛ وأي مفتاح بلا تشفير.</p>`,
    },
    {
      id: 'security',
      title: 'نموذج الأمان',
      html: `<ul>
<li><strong>المفاتيح.</strong> تُشفَّر بـ <span class="whitespace-nowrap">AES-256-GCM</span> في أغلفة لها إصدارات. ومفتاح الختم نفسه يدوّره مدير المنصّة بلا توقّف.</li>
<li><strong>عزل المؤسسات.</strong> أمان الصفوف في قاعدة البيانات يحصر صفوف كل مؤسسة في أعضائها. ولا يكتب أي دور من المتصفّح في قاعدة البيانات: الخادم يفحص دور الشخص، ثم يكتب باسم المؤسسة.</li>
<li><strong>الشبكة.</strong> عنوان المحرّك يُحلّ ويُفحص قبل حفظه أو الاتصال به؛ والعناوين الخاصة والداخلية والمحلية مرفوضة، والتحويلات لا تُتّبع. والإجابات محدودة في حجمها وفي طول كل قائمة فيها.</li>
<li><strong>إساءة الاستخدام.</strong> تسجيل الدخول وإنشاء الحساب والاسترداد محدودة لكل عنوان، وكل اتصال بمحرّك له إيقاع محدود لكل شخص.</li>
<li><strong>المتصفّح.</strong> سياسة محتوى بختم جديد لكل طلب، واتصال مشفّر في كل مكان، ولا تضمين للصفحات في مواقع أخرى.</li>
<li><strong>طريقة العمل.</strong> الأسرار تُفحص قبل حفظ أي تغيير ومرة أخرى عند رفعه؛ وكل تعديل على قاعدة البيانات يُجرَّب على Postgres حقيقي في الاختبارات؛ وكل صفحة تُفحص في متصفّح قبل النشر.</li>
</ul>`,
    },
    {
      id: 'servers',
      title: 'طريقتان لتملك خادمًا',
      html: `<p><strong>مُدار.</strong> خادم مخصّص لعميل واحد، على حسابنا لدى المزوّد، يُفوتَر شهرًا بشهر. يُثبَّت عليه n8n ويبقى مغلقًا: لا محرّر ولا مفتاح ولا سطر أوامر للعميل. ويرى العميل الإعدادات والحالة والمؤشّرات والتحليلات من لوحته، ونبني نحن المسارات.</p>
<p><strong>بإدارتك.</strong> يثبّت العميل n8n على خادم جديد، منا أو من أي مزوّد، ويربطه. ويبني في المحرّر بنفسه، ويستطيع سحب صلاحيتنا في أي وقت.</p>
<p>الحالة: طبقة الاستضافة وأول مزوّد لها موجودان في الكود، ويمكن فحص الاتصال بالمزوّد من لوحة التحكم. أما طلب الخادم تلقائيًا حين يدفع العميل فلم يُبنَ بعد، فتُرتَّب الخوادم يدويًا حتى يُبنى.</p>`,
    },
    {
      id: 'honesty',
      title: 'حالة صادقة، بالبناء',
      html: `<p>سجلّ واحد يقول أي المحرّكات والمزايا مبنيّ. يقرؤه الموقع ولوحة التحكم معًا، ويفحصه اختبار مقابل الكود في الاتجاهين: ما وُسم مبنيًّا لا بد أن يكون خلفه كود، وما وُسم مخطّطًا يُفشل الاختبار يوم يظهر كوده. فلا تستطيع صفحة أن تبيع ما لا يوجد، ولا تصدر ميزة دون أن تتغيّر شارتها.</p>`,
    },
    {
      id: 'roadmap',
      title: 'خارطة الطريق',
      html: `<p>مخطّط له، دون ترتيب نعِد به: موصّلات ${SOON_AR}؛ وطلب الخوادم المُدارة عند الدفع؛ وفتحات القدرات، لربط Google أو Microsoft أو Meta أو متجر مرة واحدة لكل مسار يحتاجها؛ وكتالوج يُثبَّت بخطوة واحدة؛ ومساعد يكتب مسودة مسار من وصف؛ ومركز للمساعدة؛ ومجتمع على Discord. لا ننشر مواعيد. وكل بند ينتقل من مخطّط إلى مبنيّ يوم يوجد كوده.</p>`,
    },
    {
      id: 'company',
      title: 'الشركة',
      html: `<p>يبني UwUMat9 شركة <strong>${LEGAL_NAME}</strong>، وهي شركة ذات عضو واحد يصمّم مؤسّسها المنتج ويبنيه ويجيب دعمه. والأسئلة عن هذه الورقة مرحّب بها على <a href="mailto:Support@UwUMat9.com">Support@UwUMat9.com</a>.</p>`,
    },
  ],
}

const PAPER: Record<Locale, Paper> = { en: PAPER_EN, ar: PAPER_AR }

/** A contents column that stays in view on a wide screen, and the chapters in one reading column. */
export function WhitepaperView() {
  const { locale } = usePrefs()
  const paper = PAPER[locale]

  return (
    <SitePageShell body="sections">
      <PageIntro icon="library" eyebrow={paper.eyebrow} title={paper.title} lede={paper.lede} />
      <div className={cn(CONTAINER, 'pb-16 lg:pb-24')}>
        <div className="grid gap-8 lg:grid-cols-[220px_minmax(0,1fr)] lg:gap-12">
          <nav aria-label={paper.contents} className="lg:sticky lg:top-28 lg:self-start">
            <p className="eyebrow">{paper.contents}</p>
            <ol className="mt-3 flex flex-col gap-0.5">
              {paper.chapters.map((chapter, i) => (
                <li key={chapter.id}>
                  <a href={`#${chapter.id}`} className="flex gap-2.5 rounded-in px-2 py-1.5 text-body text-ink-600 transition-colors duration-150 ease-brand hover:bg-white/60 hover:text-ink-900">
                    <span className="tnum w-5 shrink-0 text-ink-600">{i + 1}</span>
                    {chapter.title}
                  </a>
                </li>
              ))}
            </ol>
            <p className="mt-5 px-2 text-xs text-ink-600">{paper.version}</p>
          </nav>

          <RevealBlock>
            <article className="card px-6 py-8 sm:px-10 sm:py-12">
              {paper.chapters.map((chapter, i) => (
                <section key={chapter.id} id={chapter.id} className={cn('legal-prose', i > 0 && 'mt-10')}>
                  <h2>
                    <span className="tnum me-2 text-ink-600">{i + 1}.</span>
                    {chapter.title}
                  </h2>
                  <div dangerouslySetInnerHTML={{ __html: chapter.html }} />
                </section>
              ))}
            </article>
          </RevealBlock>
        </div>
      </div>
      <CallToAction />
    </SitePageShell>
  )
}
