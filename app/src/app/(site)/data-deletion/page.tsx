import type { Metadata } from 'next'

import { sitePageMetadata } from '@/app/_site/metadata'
import { BilingualProse, SitePageShell } from '@/app/_site/SitePageShell'

/**
 * How data is deleted — rewritten on 2026-10-23 (ISSUES `PRD-10`). The old page
 * promised that removing the app in Facebook deleted our tokens automatically;
 * the endpoint that did it (`api/data-deletion/meta`) left `main` with the clip
 * factory (ADR-061), so the promise had become false. The 30-day account
 * deletion commitment is kept word for word. Section 2, disconnecting a
 * publishing account, came with publishing (ADR-108, ISSUES `PRD-24`,
 * 2026-11-14) and covers every platform since ADR-118…ADR-121 (2026-11-18, at
 * the owner's word) and Vimeo since ADR-136 (2026-11-25, at his word), and names
 * what else goes with an account since 2026-12-24 (ISSUES `CL-303`); the
 * publishing app registers this page as its deletion
 * INSTRUCTIONS, with no callback, which is why section 2 asks for Disconnect
 * or an email. `legal-pages.test.tsx` holds its withdrawal sentence to the
 * platforms whose sign-in has a revoke.
 *
 * ⚠️ This URL is registered in the Meta app console. Editing the WORDING is
 * fine; changing the PATH means re-submitting.
 */
export const metadata: Metadata = sitePageMetadata('/data-deletion')

const CONTENT_EN = `<h1>Data Deletion</h1>
<p>Last updated: December 24, 2026</p>

<h2>1. Removing an engine connection</h2>
<p>In your workspace, open <em>Engines</em>, choose the connection and select <strong>Remove</strong> (owners and admins can do this). It deletes, at once and permanently:</p>
<ul>
  <li>the engine's API key, which we stored encrypted;</li>
  <li>the record of the workflows we installed through that connection;</li>
  <li>the runs we synced from it.</li>
</ul>
<p>Nothing on the engine itself is touched: the workflows keep existing there until you delete them in the engine. We never stored the data your runs processed, so there is none of it to delete.</p>

<h2>2. Disconnecting a publishing account</h2>
<p>In your workspace, open <em>Publishing</em>, choose the account and select <strong>Disconnect</strong> (owners and admins can do this). It deletes, at once and permanently:</p>
<ul>
  <li>the account's access token, and the token that renews it where the platform issued one, which we stored encrypted (disconnecting a Facebook Page also disconnects the Instagram account connected through it);</li>
  <li>the record of what was published to the accounts it removes;</li>
  <li>the account's name and the address of its picture, and for a YouTube channel the list of its videos and the automation that takes them.</li>
</ul>
<p>For YouTube, TikTok, X and Vimeo, <strong>Disconnect</strong> also asks the platform to withdraw our access. Posts already published stay on the platform until you delete them there. Removing UwUMat9 in a platform's own settings stops our access at once, but the platform does not tell us, so use <strong>Disconnect</strong> as well, or write to us.</p>

<h2>3. Deleting everything, including your workspace</h2>
<p>To erase your account and all of its data, email <a href="mailto:Support@UwUMat9.com">Support@UwUMat9.com</a> from the address you signed up with, with the subject <strong>“Delete my account”</strong>. We complete the deletion within <span>30</span> days and confirm by email when it is done.</p>

<h2>4. Accounts connected to the earlier clip service, before October 23, 2026</h2>
<p>UwUMat9 used to offer a video-clip service that connected to Facebook, Instagram, TikTok and YouTube. That service is retired. If you connected one of them to it before that date:</p>
<ul>
  <li>Revoke our access in the platform itself — for Facebook: <em>Settings &amp; privacy → Settings → Apps and websites → UwUMat9 → Remove</em>.</li>
  <li>Email <a href="mailto:Support@UwUMat9.com">Support@UwUMat9.com</a> with the subject <strong>“Delete my platform data”</strong> and we delete any credential and identifier we still hold for that connection, then confirm by email.</li>
</ul>
<p>Revoking in the platform no longer notifies us automatically, which is why the email matters. Posts already published on those platforms stay there and are yours to delete in the platform.</p>

<h2>5. Contact</h2>
<p>Any question about your data: <a href="mailto:Support@UwUMat9.com">Support@UwUMat9.com</a></p>`

const CONTENT_AR = `<h1>حذف البيانات</h1>
<p>آخر تحديث: 24 ديسمبر 2026</p>

<h2>1. إزالة اتصال محرّك</h2>
<p>في مساحة عملك افتح <em>المحرّكات</em>، واختر الاتصال ثم <strong>إزالة</strong> (للمالك والمدير). يُحذف فورًا ونهائيًّا:</p>
<ul>
  <li>مفتاح API الخاص بالمحرّك، الذي كنا نخزّنه مشفّرًا؛</li>
  <li>سجلّ المسارات التي ثبّتناها عبر هذا الاتصال؛</li>
  <li>التشغيلات التي زامنّاها منه.</li>
</ul>
<p>لا يُمسّ شيء على المحرّك نفسه: تبقى المسارات موجودة هناك حتى تحذفها من المحرّك. ولم نخزّن أبدًا البيانات التي عالجتها تشغيلاتك، فلا شيء منها يُحذف.</p>

<h2>2. فصل حساب نشر</h2>
<p>في مساحة عملك افتح <em>النشر</em>، واختر الحساب ثم <strong>افصل</strong> (للمالك والمدير). يُحذف فورًا ونهائيًّا:</p>
<ul>
  <li>رمز الوصول الخاص بالحساب، ومعه رمز التجديد حين أصدرته المنصة، وكنا نخزّنهما مشفّرين (وفصل صفحة Facebook يفصل معها حساب Instagram المربوط عبرها)؛</li>
  <li>سجلّ ما نُشر على الحسابات التي يحذفها؛</li>
  <li>اسم الحساب وعنوان صورته، وفي قناة YouTube قائمة فيديوهاتها والأتمتة التي تأخذ منها.</li>
</ul>
<p>وفي YouTube وTikTok وX وVimeo يطلب <strong>افصل</strong> من المنصة أيضًا أن تسحب وصولنا. ما نُشر فعلًا يبقى على المنصة حتى تحذفه هناك. وإزالة UwUMat9 من إعدادات المنصة نفسها توقف وصولنا فورًا، لكن المنصة لا تُبلغنا بذلك، فاستخدم <strong>افصل</strong> أيضًا أو راسلنا.</p>

<h2>3. حذف كل شيء، بما فيه مساحة العمل</h2>
<p>لمحو حسابك وكل بياناته، أرسل بريدًا إلى <a href="mailto:Support@UwUMat9.com">Support@UwUMat9.com</a> من العنوان الذي سجّلت به، بعنوان <strong>«Delete my account»</strong>. ننفّذ الحذف خلال <span>30</span> يومًا ونؤكّد لك بالبريد عند اكتماله.</p>

<h2>4. الحسابات المربوطة بخدمة المقاطع السابقة قبل 23 أكتوبر 2026</h2>
<p>كان UwUMat9 يقدّم خدمة مقاطع فيديو تتصل بفيسبوك وإنستجرام وتيك توك ويوتيوب. تلك الخدمة أُوقفت. إن كنت ربطت إحداها بها قبل ذلك التاريخ:</p>
<ul>
  <li>ألغِ وصولنا من المنصّة نفسها — في فيسبوك: <em>الإعدادات والخصوصية ← الإعدادات ← التطبيقات والمواقع ← UwUMat9 ← إزالة</em>.</li>
  <li>راسل <a href="mailto:Support@UwUMat9.com">Support@UwUMat9.com</a> بعنوان <strong>«Delete my platform data»</strong> فنحذف أي اعتماد أو معرّف ما زلنا نحتفظ به لذلك الاتصال، ثم نؤكّد لك بالبريد.</li>
</ul>
<p>الإلغاء من المنصّة لم يعد يُبلغنا تلقائيًّا، ولذلك البريد مهم. أما ما نُشر فعلًا على تلك المنصّات فيبقى هناك وحذفه بيدك من المنصّة نفسها.</p>

<h2>5. التواصل</h2>
<p>لأي سؤال عن بياناتك: <a href="mailto:Support@UwUMat9.com">Support@UwUMat9.com</a></p>`

export default function DataDeletionPage() {
  return (
    <SitePageShell>
      <BilingualProse en={CONTENT_EN} ar={CONTENT_AR} />
    </SitePageShell>
  )
}
