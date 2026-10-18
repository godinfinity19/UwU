import type { Metadata } from 'next'

import { BilingualProse, SitePageShell } from '@/app/_site/SitePageShell'

export const metadata: Metadata = { title: 'FAQ — UwUMat9' }

const CONTENT_EN = `<header>
  <h1>Frequently Asked Questions</h1>
  <p>Everything creators and teams ask before getting started — security, OAuth connections, autonomous publishing, and pricing. Can’t find your answer? Email us directly.</p>
</header>

<section>
  <h2>Privacy &amp; Security</h2>
  <p>Your data and credentials belong to you. Here is how we protect them.</p>

  <section>
    <h2>Is my data secure?</h2>
    <p>Yes. All account access <span>tokens</span> and webhook secrets are encrypted with AES-256-GCM at rest, and sensitive operations execute strictly on the server — never exposed to the browser. We follow least-privilege access and only request the scopes required to process and publish clips at your command.</p>
  </section>

  <section>
    <h2>Do you ever ask for my social account passwords?</h2>
    <p>Never. Account linking uses official platform <span>OAuth</span> flows — <span>TikTok</span>, <span>YouTube</span>, <span>Instagram</span>, <span>Facebook</span>, and <span>Snapchat</span> — so you authenticate directly on the platform’s own website and grant a revocable token.</p>
  </section>

  <section>
    <h2>What happens to my data if I delete my account?</h2>
    <p>Upon a deletion request, we immediately revoke stored access tokens and purge your workspace records in accordance with our Privacy Policy. You can request full account or data deletion at any time by emailing <a href="mailto:Support@UwUMat9.com">Support@UwUMat9.com</a>.</p>
  </section>
</section>

<section>
  <h2>Publishing &amp; Editorial Control</h2>
  <p>You decide what goes live and when. Zero surprise posts.</p>

  <section>
    <h2>Will UwUMat9 publish automatically without my permission?</h2>
    <p>No. By default, every generated clip lands in your review queue for approval. No clip is dispatched to <span>TikTok</span>, <span>YouTube Shorts</span>, or <span>Instagram</span> until you approve it or explicitly enable autonomous publishing in Settings.</p>
  </section>

  <section>
    <h2>Can I disconnect a social account at any time?</h2>
    <p>Yes. You can disconnect any platform with one click from the Connections tab inside the dashboard, which immediately invalidates the stored token and halts any scheduled jobs for that channel.</p>
  </section>
</section>

<section>
  <h2>Integrations &amp; Languages</h2>
  <p>Fast onboarding across social networks and automation engines.</p>

  <section>
    <h2>How do I connect <span>TikTok</span>, <span>YouTube</span>, or <span>n8n</span>?</h2>
    <p>Open the Connections page in your dashboard, select the platform, and click Connect to authorize via official <span>OAuth</span>, or paste your <span>n8n</span> / <span>Zapier</span> / <span>Albato</span> webhook endpoint in Settings. Setup takes less than two minutes.</p>
  </section>

  <section>
    <h2>Does UwUMat9 support both English and Arabic?</h2>
    <p>Yes! Both the web interface and the AI captioning studio natively support English (LTR) and Arabic (RTL) with one-click switching in the navigation bar.</p>
  </section>
</section>

<section>
  <h2>Still Have Questions?</h2>
  <p>Reach out to our engineering and support team anytime.</p>
  <div>
    <a href="/contact">Contact Us</a>
    <a href="mailto:Support@UwUMat9.com">Email Support Directly</a>
  </div>
</section>`

const CONTENT_AR = `<header>
  <h1>الأسئلة الشائعة</h1>
  <p>جمعنا هنا أكثر ما يسألنا عنه المبدعون قبل البدء — الخصوصية, والربط, والنشر, والأسعار. إن لم تجد إجابتك, راسِلنا مباشرة.</p>
</header>

<section>
  <h2>الخصوصية والأمان</h2>
  <p>بياناتك ملكك. نشرح بوضوح ما نصل إليه, وكيف نحميه, وماذا يحدث عند المغادرة.</p>

  <section>
    <h2>هل بياناتي آمنة؟</h2>
    <p>نعم. نُخزّن رموز الوصول (<span>tokens</span>) الخاصة بحساباتك مشفّرة, والعمليات الحسّاسة تتم على الخادم فقط ولا تُكشف للمتصفّح. نتّبع مبدأ أقل صلاحية ممكنة: لا نطلب من المنصّات إلّا الأذونات اللازمة لتحويل الفيديو ونشره بأمرك. لسنا وسيطًا يبيع بياناتك — نحن أداة تعمل نيابةً عنك حين تطلب ذلك فقط.</p>
  </section>

  <section>
    <h2>هل تحتاجون كلمة سرّ حساباتي؟</h2>
    <p>لا, ولن نطلبها أبدًا. الربط يتم عبر تسجيل الدخول الرسمي (<span>OAuth</span>) من المنصّة نفسها — <span>TikTok</span> أو <span>YouTube</span> أو <span>Instagram</span> — فتُدخل كلمة سرّك في صفحة المنصّة الرسمية لا عندنا. نستلم بعدها رمز وصول محدود الصلاحية يمكنك سحبه في أي وقت. نحن لا نرى كلمة سرّك ولا نخزّنها.</p>
  </section>

  <section>
    <h2>ماذا يحدث لبياناتي عند حذف الحساب؟</h2>
    <p>عند طلب الحذف, نُبطل رموز الوصول المرتبطة بحساباتك ونحذف بياناتك من أنظمتنا وفق سياسة الخصوصية. تنتهي بذلك أي قدرة لدينا على الوصول إلى حساباتك على المنصّات. إن رغبت بحذف حسابك أو بياناتك في أي لحظة, راسِلنا على <a href="mailto:Support@UwUMat9.com">Support@UwUMat9.com</a> وننفّذ الطلب.</p>
  </section>
</section>

<section>
  <h2>النشر والتحكّم</h2>
  <p>أنت من يقرّر متى وماذا يُنشر. لا نشر تلقائي دون علمك.</p>

  <section>
    <h2>هل تنشرون تلقائيًا من غير إذني؟</h2>
    <p>لا — النشر يتم بأمرك فقط. نُجهّز المقاطع القصيرة لك ونعرضها للمراجعة, ولا يُرفع أي مقطع إلى <span>TikTok</span> أو <span>YouTube Shorts</span> أو <span>Instagram</span> إلّا حين تختار نشره. أنت المتحكّم في التوقيت والمنصّة والمحتوى في كل خطوة.</p>
  </section>

  <section>
    <h2>هل يمكنني فصل حسابي في أي وقت؟</h2>
    <p>نعم. يمكنك فصل أي منصّة من لوحة التحكّم متى شئت, وعندها نُبطل رمز الوصول فورًا ونتوقّف عن أي نشر نيابةً عنك. كما يمكنك سحب الإذن مباشرةً من إعدادات المنصّة نفسها. الربط دائمًا اختياري وقابل للإلغاء.</p>
  </section>
</section>

<section>
  <h2>الربط والمنصّات</h2>
  <p>خطوات بسيطة للبدء, ومنصّات نشر واضحة.</p>

  <section>
    <h2>كيف أربط حساب <span>TikTok</span> أو <span>YouTube</span>؟</h2>
    <p>من لوحة التحكّم تختار المنصّة وتضغط "ربط", فتُنقل إلى صفحة تسجيل الدخول الرسمية للمنصّة عبر <span>OAuth</span>. توافق على الأذونات المطلوبة, ثم تعود إلى <span>UwUMat9</span> وقد أصبح الحساب مربوطًا وجاهزًا للنشر بأمرك. لا كلمات سر تُدخل عندنا, والعملية تستغرق دقائق.</p>
  </section>

  <section>
    <h2>ما المنصّات المدعومة؟</h2>
    <p>ندعم النشر إلى <span>TikTok</span> و<span>YouTube Shorts</span> و<span>Instagram</span>. المصدر هو فيديو <span>YouTube</span> الطويل الذي نحوّله إلى مقاطع رأسية بمقاس <span>9:16</span>. نحن في مرحلة مبكرة ونُوسّع الدعم تدريجيًا, وسنعلن عن أي منصّات جديدة أوّلًا بأوّل.</p>
  </section>

  <section>
    <h2>هل يدعم اللغة العربية؟</h2>
    <p>نعم, <span>UwUMat9</span> مصمَّم أساسًا للمبدعين العرب. نُضيف ترجمة عربية (<span>captions</span>) على المقاطع, والواجهة عربية بالكامل من اليمين إلى اليسار. هدفنا أن يكون تحويل الفيديو الطويل إلى ريلز يومية تجربةً طبيعية للمحتوى العربي.</p>
  </section>
</section>

<section>
  <h2>الأسعار</h2>
  <p>شفافية في التكلفة, ووصول مبكر نُطلقه تدريجيًا.</p>

  <section>
    <h2>كم يكلّف؟</h2>
    <p>نحن شركة ناشئة في مرحلة مبكرة, ونُطلق الوصول تدريجيًا عبر خطط تناسب المبدعين الأفراد والفرق الصغيرة. تفاصيل الباقات محدَّثة في <a href="/pricing">صفحة الأسعار</a>. إن كنت مهتمًّا بالوصول المبكر أو لديك حجم محتوى كبير, راسِلنا ونرتّب ما يناسبك.</p>
  </section>
</section>

<section>
  <h2>لم تجد إجابتك؟</h2>
  <p>نحن قريبون ونحبّ الأسئلة. راسِلنا بأي استفسار حول الخصوصية أو الربط أو النشر أو الأسعار, ونردّ عليك بوضوح.</p>
  <div>
    <a href="/contact">تواصل معنا</a>
    <a href="mailto:Support@UwUMat9.com">راسلنا مباشرة</a>
  </div>
</section>`

export default function Page() {
  return (
    <SitePageShell>
      <BilingualProse en={CONTENT_EN} ar={CONTENT_AR} />
    </SitePageShell>
  )
}
