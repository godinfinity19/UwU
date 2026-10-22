import type { Metadata } from 'next'

import { BilingualProse, SitePageShell } from '@/app/_site/SitePageShell'

export const metadata: Metadata = { title: 'Features & Architecture — UwUMat9' }

const CONTENT_EN = `<header>
    <h1>Features &amp; Broker Architecture</h1>
    <p>Everything you need to turn one long-form recording into daily short-form content — from semantic AI clipping to workflow orchestration on your automation engine.</p>
  </header>

  <section>
    <h2>From Long-Form Video to Ready-to-Publish Reels</h2>
    <p>AI handles the heavy lifting — you keep final editorial sign-off</p>
    <div>
      <article>
        <div aria-hidden="true">✦</div>
        <h3>Semantic AI Moment Selection</h3>
        <p>Analyzes full-length recordings and isolates complete conversational hooks with the highest virality potential — without hours of manual scrubbing.</p>
      </article>
      <article>
        <div aria-hidden="true">▤</div>
        <h3>Automatic <span>9:16</span> Vertical Framing</h3>
        <p>Intelligent <span>1080×1920</span> reframing keeps the active speaker centered dynamically across cuts without manual keyframing.</p>
      </article>
      <article>
        <div aria-hidden="true">Aa</div>
        <h3>Native Bilingual Captions</h3>
        <p>Frame-accurate Arabic and English captions burned in or exported as sidecar tracks, styled to match your channel identity.</p>
      </article>
      <article>
        <div aria-hidden="true">⚡</div>
        <h3>Audio &amp; Visual Polish</h3>
        <p>Automated loudness normalization, vocal clarity boost, and color-ready encoding tuned for vertical feeds.</p>
      </article>
      <article>
        <div aria-hidden="true">◷</div>
        <h3>Smart Peak-Time Scheduling</h3>
        <p>Builds a balanced weekly publishing calendar and dispatches clips during each platform’s highest-retention window.</p>
      </article>
      <article>
        <div aria-hidden="true">⇄</div>
        <h3>5-Platform Publishing</h3>
        <p>Dispatch approved cuts to <span>YouTube Shorts</span>, <span>TikTok</span>, <span>Instagram Reels</span>, <span>Facebook Reels</span>, and <span>Snapchat Spotlight</span> from one control plane.</p>
      </article>
    </div>
  </section>

  <section>
    <h2>Governance, Broker Control &amp; Security</h2>
    <p>Your accounts and automation engines stay under your lock and key</p>
    <div>
      <article>
        <div aria-hidden="true">◔</div>
        <h3>Unified Cross-Platform Analytics</h3>
        <p>Track clip velocity, completion rates, and workflow health across all connected networks and your automation engine in one dashboard.</p>
      </article>
      <article>
        <div aria-hidden="true">✓</div>
        <h3>Official <span>OAuth</span> Connections</h3>
        <p>Connect social channels via official platform <span>OAuth</span> flows — we never ask for your password, and you can revoke access in one click.</p>
      </article>
      <article>
        <div aria-hidden="true">★</div>
        <h3>AES-256-GCM Encrypted Vault</h3>
        <p>All OAuth tokens and automation engine keys are encrypted at rest on the server and never exposed to the browser.</p>
      </article>
    </div>
  </section>

  <section>
    <h2>Ready to Experience <span>UwUMat9</span>?</h2>
    <p>Launch your workspace on the dashboard now, or contact our team for custom enterprise and agency orchestration.</p>
    <div>
      <a href="https://dashboard.uwumat9.com/overview">Open Dashboard</a>
      <a href="/contact">Contact Us</a>
    </div>
  </section>`

const CONTENT_AR = `<header>
    <h1>المميزات</h1>
    <p>كل ما تحتاجه لتحويل فيديو واحد طويل إلى محتوى قصير يومي — من اختيار اللحظة إلى النشر.</p>
  </header>

  <section>
    <h2>من الفيديو الطويل إلى المقطع الجاهز</h2>
    <p>الذكاء الاصطناعي يتولّى الجزء الثقيل — أنت تراجع وتنشر</p>
    <div>
      <article>
        <div aria-hidden="true">✦</div>
        <h3>اختيار اللحظات بالذكاء الاصطناعي</h3>
        <p>يحلّل الفيديو الطويل كاملًا ويرشّح المقاطع الأعلى فرصة للانتشار. تحصل على أفضل اللحظات دون مشاهدة الساعات الطويلة يدويًا.</p>
      </article>
      <article>
        <div aria-hidden="true">▤</div>
        <h3>قصّ رأسي تلقائي <span>9:16</span></h3>
        <p>إعادة تأطير ذكية إلى مقاس <span>1080×1920</span> تُبقي المتحدّث في منتصف الكادر أثناء الحركة، بلا قصّ يدوي لكل لقطة.</p>
      </article>
      <article>
        <div aria-hidden="true">Aa</div>
        <h3>كابشن عربي احترافي</h3>
        <p>ترجمة نصّية عربية دقيقة تُضاف على المقطع تلقائيًا، بخطوط وألوان قابلة للتخصيص لتناسب هوية قناتك.</p>
      </article>
      <article>
        <div aria-hidden="true">⚡</div>
        <h3>تحسين صوت وصورة</h3>
        <p>معالجة تلقائية ترفع وضوح الصوت وتوازن مستوى الجهارة، مع تحسين للصورة يجعل المقطع جاهزًا للنشر مباشرة.</p>
      </article>
      <article>
        <div aria-hidden="true">◷</div>
        <h3>جدولة تلقائية</h3>
        <p>خطة نشر يومية تنظّم مقاطعك على مدار الأسبوع، مع أوقات مناسبة لجمهورك بدل النشر اليدوي في كل مرّة.</p>
      </article>
      <article>
        <div aria-hidden="true">⇄</div>
        <h3>نشر متعدّد المنصّات</h3>
        <p>انشر المقطع نفسه إلى <span>TikTok</span> و<span>YouTube Shorts</span> و<span>Instagram</span> من مكان واحد — بأمر صريح منك وتحت تحكّمك الكامل.</p>
      </article>
    </div>
  </section>

  <section>
    <h2>التحكّم والأمان</h2>
    <p>حساباتك تبقى ملكك — بربط رسمي وتخزين مشفّر</p>
    <div>
      <article>
        <div aria-hidden="true">◔</div>
        <h3>تحليلات موحّدة</h3>
        <p>أداء كل مقاطعك عبر كل المنصّات في لوحة واحدة — لتعرف ما ينجح وتضاعف ما يعمل دون تنقّل بين التطبيقات.</p>
      </article>
      <article>
        <div aria-hidden="true">✓</div>
        <h3>ربط آمن بالحسابات <span>(OAuth)</span></h3>
        <p>تربط حساباتك عبر تسجيل الدخول الرسمي <span>(OAuth)</span> للمنصّات — دون أن تشاركنا كلمة المرور، مع إمكانية فصل أي حساب متى شئت.</p>
      </article>
      <article>
        <div aria-hidden="true">★</div>
        <h3>تخزين مشفّر</h3>
        <p>تُحفظ مفاتيح الوصول (التوكن) مشفّرة، وتُستخدم فقط لتنفيذ أوامرك. لا نشر ولا وصول خارج ما تأذن به صراحةً.</p>
      </article>
    </div>
  </section>

  <section>
    <h2>جاهز تجرّب <span>UwUMat9</span>؟</h2>
    <p>نحن منصّة في بداياتها ونُطلق تدريجيًا للمبدعين العرب. ادخل الداشبورد لتبدأ، أو راسلنا إن أردت وصولًا مبكرًا.</p>
    <div>
      <a href="https://dashboard.uwumat9.com/overview">ابدأ من الداشبورد</a>
      <a href="/contact">تواصل معنا</a>
    </div>
  </section>`

export default function Page() {
  return (
    <SitePageShell>
      <BilingualProse en={CONTENT_EN} ar={CONTENT_AR} />
    </SitePageShell>
  )
}
