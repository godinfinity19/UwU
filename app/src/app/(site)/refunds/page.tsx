import type { Metadata } from 'next'

import { sitePageMetadata } from '@/app/_site/metadata'
import { BilingualProse, SitePageShell } from '@/app/_site/SitePageShell'

/**
 * The refund and cancellation policy (ADR-084). Nothing is sold yet, so it
 * says so first, and then how cancelling and refunds will work once plans and
 * managed servers are sold — month by month, as the owner decided (ADR-081).
 * A payment provider asks for this page before it accepts a business. Pending
 * the owner's review with the other legal pages (OWNER_TASKS د-١٠).
 */
export const metadata: Metadata = sitePageMetadata('/refunds')

const CONTENT_EN = `<h1>Refund &amp; Cancellation Policy</h1>
<p>Last updated: October 24, 2026</p>

<h2>1. Today: nothing is charged</h2>
<p><strong>UwUMat9</strong> is free during its launch. No card is taken anywhere on the site or in the product, so there is nothing to refund today. The rest of this page is how cancelling and refunds will work once paid plans and managed servers are sold, and it is published now so you can read it before you ever pay.</p>

<h2>2. Plans</h2>
<ul>
  <li>Paid plans will be billed <strong>month by month, in advance</strong>. There is no long contract.</li>
  <li>You can cancel at any time from your workspace or by writing to us. The plan stays active until the end of the month you paid for, and nothing more is charged after that.</li>
  <li>A month already started is not refunded in part, unless the law where you live says otherwise.</li>
</ul>

<h2>3. Managed servers</h2>
<ul>
  <li>A managed server will be billed <strong>month by month, in advance</strong>. When you pay, we order a server from our hosting provider for you, and the provider charges us for that month.</li>
  <li>If we cannot deliver the server you paid for, we refund that payment in full.</li>
  <li>Once a server is running, the month it runs in is not refunded, because it has already been paid for on your behalf. Cancelling stops every following month.</li>
  <li>When a managed server ends, its workflows stop with it. Ask us before you cancel if you want them as files: whether they are handed over is part of the agreement for your server.</li>
</ul>

<h2>4. Custom work</h2>
<p>Workflows we design and build for you are quoted and agreed in writing before work starts. That agreement says what is delivered and what is refunded if it is not.</p>

<h2>5. When we refund</h2>
<ul>
  <li>A charge made in error, or twice, is refunded in full.</li>
  <li>A service you paid for that we did not deliver is refunded in full.</li>
  <li>Refunds go back to the payment method you used.</li>
</ul>

<h2>6. How to ask</h2>
<p>Write to <a href="mailto:Support@UwUMat9.com">Support@UwUMat9.com</a> with the email of your workspace, the date and the amount. Please write to us before you dispute a charge with your bank: most questions are answered faster that way.</p>

<h2>7. Your rights and changes</h2>
<p>Nothing on this page takes away a right you have under the consumer law where you live. When this policy changes, the new version is published here before it applies, and it never applies to a month you have already paid for. UwUMat9 is operated by UwU Technologies LLC. See also our <a href="/terms">Terms of Service</a>.</p>`

const CONTENT_AR = `<h1>سياسة الاسترداد والإلغاء</h1>
<p>آخر تحديث: 24 أكتوبر 2026</p>

<h2>١. اليوم: لا شيء يُحصَّل</h2>
<p><strong>UwUMat9</strong> مجاني خلال فترة إطلاقه. لا تُؤخذ بطاقة في أي مكان من الموقع أو المنتج، فلا شيء يُسترد اليوم. وما يلي في هذه الصفحة هو كيف سيعمل الإلغاء والاسترداد حين تُباع الخطط المدفوعة والخوادم المُدارة، ونشرناه الآن لتقرأه قبل أن تدفع أي شيء.</p>

<h2>٢. الخطط</h2>
<ul>
  <li>ستُفوتَر الخطط المدفوعة <strong>شهرًا بشهر، مقدّمًا</strong>. بلا عقود طويلة.</li>
  <li>تستطيع الإلغاء في أي وقت من مساحة عملك أو برسالة إلينا. وتبقى الخطة فعّالة حتى نهاية الشهر الذي دفعته، ولا يُحصَّل شيء بعده.</li>
  <li>الشهر الذي بدأ لا يُسترد جزء منه، ما لم يقضِ القانون في بلدك بغير ذلك.</li>
</ul>

<h2>٣. الخوادم المُدارة</h2>
<ul>
  <li>سيُفوتَر الخادم المُدار <strong>شهرًا بشهر، مقدّمًا</strong>. وحين تدفع نطلب لك خادمًا من مزوّد الاستضافة، ويحاسبنا المزوّد على ذلك الشهر.</li>
  <li>إن لم نستطع تسليمك الخادم الذي دفعت ثمنه، نردّ لك المبلغ كاملًا.</li>
  <li>حين يعمل الخادم، لا يُسترد الشهر الذي يعمل فيه، لأنه دُفع بالفعل نيابة عنك. والإلغاء يوقف كل شهر بعده.</li>
  <li>حين ينتهي الخادم المُدار تتوقّف مساراته معه. اسألنا قبل الإلغاء إن أردتها ملفات: تسليمها جزء من الاتفاق الخاص بخادمك.</li>
</ul>

<h2>٤. العمل المخصّص</h2>
<p>المسارات التي نصمّمها ونبنيها لك يُتّفق على سعرها كتابةً قبل بدء العمل. وذلك الاتفاق يحدّد ما يُسلَّم وما يُسترد إن لم يُسلَّم.</p>

<h2>٥. متى نردّ المبلغ</h2>
<ul>
  <li>المبلغ المُحصَّل خطأً، أو مرتين، يُردّ كاملًا.</li>
  <li>والخدمة التي دفعت ثمنها ولم نسلّمها يُردّ ثمنها كاملًا.</li>
  <li>ويُعاد المبلغ إلى وسيلة الدفع التي استخدمتها.</li>
</ul>

<h2>٦. كيف تطلب</h2>
<p>راسل <a href="mailto:Support@UwUMat9.com">Support@UwUMat9.com</a> ببريد مساحة عملك، والتاريخ، والمبلغ. ونرجو أن تراسلنا قبل أن تعترض على مبلغ لدى مصرفك: أغلب الأسئلة تُحلّ أسرع هكذا.</p>

<h2>٧. حقوقك والتغييرات</h2>
<p>لا شيء في هذه الصفحة يسلبك حقًّا يمنحك إياه قانون حماية المستهلك في بلدك. وحين تتغيّر هذه السياسة تُنشر النسخة الجديدة هنا قبل أن تُطبَّق، ولا تُطبَّق أبدًا على شهر دفعته بالفعل. ويشغّل UwUMat9 شركة UwU Technologies LLC. وراجع أيضًا <a href="/terms">شروط الخدمة</a>.</p>`

export default function RefundsPage() {
  return (
    <SitePageShell>
      <BilingualProse en={CONTENT_EN} ar={CONTENT_AR} />
    </SitePageShell>
  )
}
