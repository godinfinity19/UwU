import type { Metadata } from 'next'

import { engineNamesIn, joinNames } from '@/app/_site/content'
import { BilingualProse, SitePageShell } from '@/app/_site/SitePageShell'

export const metadata: Metadata = {
  title: 'Partners — UwUMat9',
  description: 'Hosting providers, agencies and engine vendors who want to work with the UwUMat9 automation broker.',
}

const SOON = joinNames(engineNamesIn('soon'), 'en')
const SOON_AR = joinNames(engineNamesIn('soon'), 'ar')
const MAIL = 'mailto:Support@UwUMat9.com?subject=Partnership'

const CONTENT_EN = `<h1>Partners</h1>
<p>UwUMat9 sits between businesses and the tools that run their automations. Three kinds of partner make that work. <strong>No partner program is live yet</strong> — if you want to be early, write to us and tell us what you have in mind.</p>

<h2>Hosting providers</h2>
<p>Every managed server we offer is a server we resell: billed through us, owned by the customer, administered by our platform, with n8n installed. We are looking for providers whose reseller terms and provisioning APIs make that possible per customer.</p>

<h2>Agencies and automation builders</h2>
<p>If you build automations for clients, UwUMat9 can do the parts that repeat on every project — connecting the engine, asking for exactly the permissions a workflow needs, and giving your client a simple panel that shows it running.</p>

<h2>Engine and app vendors</h2>
<p>Each engine is one adapter behind one port. <span>${SOON}</span> are next on the roadmap; apps join as capability slots a workflow can ask for. If you maintain one of them, we would like to get the integration right with you.</p>

<p><a href="${MAIL}">Write to us about a partnership</a></p>`

const CONTENT_AR = `<h1>الشركاء</h1>
<p>يقع UwUMat9 بين الأعمال والأدوات التي تشغّل أتمتتها. ثلاثة أنواع من الشركاء تجعل ذلك ممكنًا. <strong>لا يوجد برنامج شراكة مفعّل بعد</strong> — إن أردت أن تكون من الأوائل، راسلنا وأخبرنا بما تفكّر فيه.</p>

<h2>مزوّدو الاستضافة</h2>
<p>كل خادم مُدار نقدّمه هو خادم نعيد بيعه: يُفوتَر عبرنا، ويملكه العميل، وتديره منصّتنا، وعليه n8n مثبَّت. نبحث عن مزوّدين تسمح شروط إعادة البيع وواجهات التجهيز لديهم بذلك لكل عميل على حدة.</p>

<h2>الوكالات وبُناة الأتمتة</h2>
<p>إن كنت تبني أتمتة لعملائك، يستطيع UwUMat9 أن يتولّى الأجزاء التي تتكرّر في كل مشروع — ربط المحرّك، وطلب الصلاحيات التي يحتاجها المسار بالضبط، ومنح عميلك لوحة بسيطة تُريه المسار وهو يعمل.</p>

<h2>مطوّرو المحرّكات والتطبيقات</h2>
<p>كل محرّك هو موصّل واحد خلف منفذ واحد. <span>${SOON_AR}</span> هي التالية على خارطة الطريق، والتطبيقات تنضمّ كفتحات قدرات يطلبها المسار. إن كنت تطوّر أحدها، نودّ أن نبني التكامل معك بشكل صحيح.</p>

<p><a href="${MAIL}">راسلنا بشأن شراكة</a></p>`

export default function PartnersPage() {
  return (
    <SitePageShell>
      <BilingualProse en={CONTENT_EN} ar={CONTENT_AR} />
    </SitePageShell>
  )
}
