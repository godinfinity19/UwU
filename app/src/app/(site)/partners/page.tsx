import type { Metadata } from 'next'

import { sitePageMetadata } from '@/app/_site/metadata'
import { engineNamesIn, joinNames } from '@/lib/engines/names'
import { BilingualProse, SitePageShell } from '@/app/_site/SitePageShell'

export const metadata: Metadata = sitePageMetadata('/partners')

const SOON = joinNames(engineNamesIn('soon'), 'en')
const SOON_AR = joinNames(engineNamesIn('soon'), 'ar')
const MAIL = 'mailto:Support@UwUMat9.com?subject=Partnership'

const CONTENT_EN = `<h1>Partners</h1>
<p>UwUMat9 sits between businesses and the tools that run their automations. Three kinds of partner make that work. <strong>No partner program is live yet.</strong> If you want to be early, write to us and tell us what you have in mind.</p>

<h2>Hosting providers</h2>
<p>Every managed server we offer is one we resell: on our own provider account, dedicated to one customer, billed month by month, with n8n installed and run by us. Our first provider is in place; we would like to hear from providers whose reseller terms and provisioning APIs make that work across more regions.</p>

<h2>Agencies and automation builders</h2>
<p>If you build automations for clients, UwUMat9 can do the parts that repeat on every project: connecting the engine, asking for exactly the permissions a workflow needs, and giving your client a simple panel that shows it running.</p>

<h2>Engine and app vendors</h2>
<p>Each engine is one adapter behind one port. Next on the roadmap: <span>${SOON}</span>. Apps join as capability slots a workflow can ask for. If you maintain one of them, we would like to get the integration right with you.</p>

<p><a href="${MAIL}">Write to us about a partnership</a></p>`

const CONTENT_AR = `<h1>الشركاء</h1>
<p>يقع UwUMat9 بين الأعمال والأدوات التي تشغّل أتمتتها. ثلاثة أنواع من الشركاء تجعل ذلك ممكنًا. <strong>لا يوجد برنامج شراكة مفعّل بعد.</strong> وإن أردت أن تكون من الأوائل، راسلنا وأخبرنا بما تفكّر فيه.</p>

<h2>مزوّدو الاستضافة</h2>
<p>كل خادم مُدار نقدّمه خادم نعيد بيعه: على حسابنا لدى المزوّد، مخصّص لعميل واحد، يُفوتَر شهرًا بشهر، وعليه n8n نثبّته ونديره. أول مزوّد لدينا جاهز، ونرحّب بالمزوّدين الذين تسمح شروط إعادة البيع وواجهات التجهيز لديهم بذلك في مناطق أكثر.</p>

<h2>الوكالات وبُناة الأتمتة</h2>
<p>إن كنت تبني أتمتة لعملائك، يستطيع UwUMat9 أن يتولّى الأجزاء التي تتكرّر في كل مشروع: ربط المحرّك، وطلب الصلاحيات التي يحتاجها المسار بالضبط، ومنح عميلك لوحة بسيطة تُريه المسار وهو يعمل.</p>

<h2>مطوّرو المحرّكات والتطبيقات</h2>
<p>كل محرّك هو موصّل واحد خلف منفذ واحد. التالي على خارطة الطريق: <span>${SOON_AR}</span>. والتطبيقات تنضمّ كفتحات قدرات يطلبها المسار. إن كنت تطوّر أحدها، نودّ أن نبني التكامل معك بشكل صحيح.</p>

<p><a href="${MAIL}">راسلنا بشأن شراكة</a></p>`

export default function PartnersPage() {
  return (
    <SitePageShell>
      <BilingualProse en={CONTENT_EN} ar={CONTENT_AR} />
    </SitePageShell>
  )
}
