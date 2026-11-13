import type { Metadata } from 'next'

import { sitePageMetadata } from '@/app/_site/metadata'
import { engineNamesIn, joinNames } from '@/lib/engines/names'
import { BilingualProse, SitePageShell } from '@/app/_site/SitePageShell'
import { accountLinks } from '@/lib/urls'

export const metadata: Metadata = sitePageMetadata('/about')

/* Engine names are registry constants, composed rather than typed (ADR-058). */
const BUILT = joinNames(engineNamesIn('built'), 'en')
const SOON = joinNames(engineNamesIn('soon'), 'en')
const BUILT_AR = joinNames(engineNamesIn('built'), 'ar')
const SOON_AR = joinNames(engineNamesIn('soon'), 'ar')

const CONTENT_EN = `<h1>About UwUMat9</h1>
<p>Automation can run almost any part of a business: orders, reminders, reports, follow-ups. It still asks for a programmer to set it up. UwUMat9 exists to change who can use it: a business owner describes a goal, connects their accounts in a few clear steps, and gets an automation they can run and watch, without learning nodes, HTTP or APIs.</p>

<h2>What we are building</h2>
<ul>
  <li><strong>A control plane, not another engine.</strong> Workflows run on an automation engine you own or rent: <span>${BUILT}</span> today, <span>${SOON}</span> as their adapters ship. We install, configure and watch them there; the data they process stays on that engine.</li>
  <li><strong>A catalogue, and custom work.</strong> Templates we install for you, and workflows we design with you when the catalogue does not have what you need.</li>
  <li><strong>Managed servers.</strong> For businesses that would rather not run an engine: a server dedicated to you and run by us, powered by n8n. Or install n8n yourself and connect it. Either way, we set it up with you.</li>
</ul>

<h2>How we work</h2>
<ul>
  <li><strong>Honest status.</strong> Everything that is not built is shown, locked, with a “Soon” badge, on this site and inside the product. Nothing is sold before it works.</li>
  <li><strong>Security as a default.</strong> Engine keys are sealed with <span class="whitespace-nowrap">AES-256-GCM</span>, the data inside your runs is never copied, and every action is checked on the server.</li>
  <li><strong>Two complete languages.</strong> English first and Arabic complete, with right-to-left layouts built in rather than bolted on.</li>
</ul>

<h2>The company</h2>
<p>UwUMat9 is built by <strong>UwU Technologies LLC</strong>, a single-member company whose founder is its sole member and manager. Today that founder is the whole team: design, engineering and support. A message to <a href="mailto:Support@UwUMat9.com">Support@UwUMat9.com</a> is read by the person who builds the product.</p>
<p><a href="{signup}">Start free</a> · <a href="/contact">Contact us</a></p>`

const CONTENT_AR = `<h1>عن UwUMat9</h1>
<p>الأتمتة قادرة على تشغيل أي جزء تقريبًا من العمل: الطلبات والتذكيرات والتقارير والمتابعات، ولا تزال تحتاج مبرمجًا لإعدادها. وُجد UwUMat9 ليغيّر من يستطيع استخدامها: صاحب العمل يشرح هدفه، ويربط حساباته في خطوات واضحة قليلة، ويحصل على أتمتة يشغّلها ويراقبها، دون أن يتعلّم العُقد أو بروتوكولات الويب أو واجهات البرمجة.</p>

<h2>ماذا نبني</h2>
<ul>
  <li><strong>طبقة تحكّم، لا محرّك آخر.</strong> مسارات العمل تعمل على محرّك أتمتة تملكه أو تستأجره: <span>${BUILT_AR}</span> اليوم، و<span>${SOON_AR}</span> حين تصدر موصّلاتها. نحن نثبّتها ونضبطها ونراقبها هناك، والبيانات التي تعالجها تبقى على ذلك المحرّك.</li>
  <li><strong>كتالوج، وعمل مخصّص.</strong> قوالب نثبّتها لك، ومسارات نصمّمها معك حين لا يحتوي الكتالوج ما تحتاجه.</li>
  <li><strong>خوادم مُدارة.</strong> لمن لا يريد تشغيل محرّك بنفسه: خادم مخصّص لك ونديره نحن، يعمل بـ n8n. أو ثبّت n8n بنفسك واربطه. وفي الحالتين نجهّزه معك.</li>
</ul>

<h2>كيف نعمل</h2>
<ul>
  <li><strong>حالة صادقة.</strong> كل ما لم يُبنَ يُعرض مقفلًا بشارة «قريبًا»، في هذا الموقع وداخل المنتج. لا شيء يُباع قبل أن يعمل.</li>
  <li><strong>الأمان افتراضيًا.</strong> مفاتيح المحرّكات مختومة بـ <span class="whitespace-nowrap">AES-256-GCM</span>، والبيانات داخل تشغيلاتك لا تُنسخ أبدًا، وكل فعل يُفحص على الخادم.</li>
  <li><strong>لغتان كاملتان.</strong> الإنجليزية أولًا والعربية كاملة، باتجاه من اليمين إلى اليسار مبنيّ من الأساس لا مُضاف لاحقًا.</li>
</ul>

<h2>الشركة</h2>
<p>يبني UwUMat9 شركة <strong>UwU Technologies LLC</strong>، وهي شركة ذات عضو واحد مؤسّسها هو عضوها الوحيد ومديرها، وهو اليوم فريقها كله: التصميم والهندسة والدعم. الرسالة إلى <a href="mailto:Support@UwUMat9.com">Support@UwUMat9.com</a> يقرؤها من يبني المنتج نفسه.</p>
<p><a href="{signup}">ابدأ مجانًا</a> · <a href="/contact">تواصل معنا</a></p>`

/** A value for an HTML attribute: the prose is set as markup, so a character that closes the attribute is escaped. */
function attribute(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/'/g, '&#39;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

/**
 * The prose with this deployment's sign-up address in place of `{signup}`
 * (`accountLinks`, ADR-101). The address comes from the deployment's own
 * configuration, never from a visitor, and is still escaped: the prose is set
 * as markup. A function, so a `$` in it is not read as a replacement pattern.
 */
function withLinks(html: string): string {
  const signup = attribute(accountLinks().signup)
  return html.replaceAll('{signup}', () => signup)
}

export default function AboutPage() {
  return (
    <SitePageShell>
      <BilingualProse en={withLinks(CONTENT_EN)} ar={withLinks(CONTENT_AR)} />
    </SitePageShell>
  )
}
