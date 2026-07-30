import type { Metadata } from 'next'

/**
 * Ported from uwumat9-site/features.html (install brief D4).
 *
 * The <main> region is reproduced verbatim apart from its class attributes, which
 * named the old static site's stylesheet. Content is unchanged.
 */
export const metadata: Metadata = { title: "الميزات" }

const CONTENT = `<header>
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
        <div aria-hidden="true">آ</div>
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
    <main className="mx-auto w-full max-w-prose px-5 py-16">
      <div className="legal-prose" dangerouslySetInnerHTML={{ __html: CONTENT }} />
    </main>
  )
}
