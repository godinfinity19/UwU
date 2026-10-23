import type { Metadata } from 'next'

import { BilingualProse, SitePageShell } from '@/app/_site/SitePageShell'

export const metadata: Metadata = {
  title: 'Contact — UwUMat9',
  description: 'Reach UwUMat9 at Support@UwUMat9.com — support, managed servers, custom workflows, partnerships and data deletion.',
}

const mail = (subject: string): string => `mailto:Support@UwUMat9.com?subject=${encodeURIComponent(subject)}`

const CONTENT_EN = `<h1>Contact</h1>
<p>Write to <a href="mailto:Support@UwUMat9.com">Support@UwUMat9.com</a>. Every message is read by the person who builds the product.</p>

<h2>What to write about</h2>
<ul>
  <li><strong>Support.</strong> Include your workspace email, what you were doing, and — for an engine problem — the message the Engines page showed. <a href="${mail('Support')}">Email support</a></li>
  <li><strong>A managed server.</strong> Tell us roughly what you want to automate; provisioning is arranged with you directly while it is not automated. <a href="${mail('Managed server')}">Ask about a server</a></li>
  <li><strong>A custom workflow.</strong> Describe the job in plain words — what starts it, what should happen, and where the result goes. <a href="${mail('Custom workflow')}">Describe a workflow</a></li>
  <li><strong>A partnership.</strong> Hosting, agencies, engine and app vendors — see <a href="/partners">Partners</a>. <a href="${mail('Partnership')}">Write about a partnership</a></li>
  <li><strong>Deleting your data.</strong> See <a href="/data-deletion">Data deletion</a> for what you can remove yourself and what to send us.</li>
</ul>

<h2>Never send us a key or a password</h2>
<p>We will never ask for your engine’s API key, a password or a payment card by email. Keys are entered only inside your workspace, where they are sealed before they are stored.</p>`

const CONTENT_AR = `<h1>تواصل معنا</h1>
<p>راسلنا على <a href="mailto:Support@UwUMat9.com">Support@UwUMat9.com</a>. كل رسالة يقرؤها من يبني المنتج نفسه.</p>

<h2>عمّ تكتب</h2>
<ul>
  <li><strong>الدعم.</strong> اذكر بريد مساحة عملك، وما كنت تفعله، وفي مشكلة المحرّك: الرسالة التي ظهرت في صفحة المحرّكات. <a href="${mail('Support')}">راسل الدعم</a></li>
  <li><strong>خادم مُدار.</strong> أخبرنا تقريبًا بما تريد أتمتته؛ يُرتَّب التجهيز معك مباشرة ما دام غير مؤتمت. <a href="${mail('Managed server')}">اسأل عن خادم</a></li>
  <li><strong>مسار عمل مخصّص.</strong> اشرح المهمة بكلمات بسيطة — ما الذي يبدؤها، وما الذي يجب أن يحدث، وأين تذهب النتيجة. <a href="${mail('Custom workflow')}">صِف مسارًا</a></li>
  <li><strong>شراكة.</strong> الاستضافة والوكالات ومطوّرو المحرّكات والتطبيقات — راجع <a href="/partners">الشركاء</a>. <a href="${mail('Partnership')}">راسلنا بشأن شراكة</a></li>
  <li><strong>حذف بياناتك.</strong> راجع <a href="/data-deletion">حذف البيانات</a> لمعرفة ما تستطيع حذفه بنفسك وما ترسله إلينا.</li>
</ul>

<h2>لا ترسل لنا مفتاحًا أو كلمة مرور أبدًا</h2>
<p>لن نطلب منك أبدًا عبر البريد مفتاح API لمحرّكك أو كلمة مرور أو بطاقة دفع. المفاتيح تُدخَل فقط داخل مساحة عملك، حيث تُختم قبل حفظها.</p>`

export default function ContactPage() {
  return (
    <SitePageShell>
      <BilingualProse en={CONTENT_EN} ar={CONTENT_AR} />
    </SitePageShell>
  )
}
