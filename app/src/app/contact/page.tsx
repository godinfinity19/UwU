import type { Metadata } from 'next'

/**
 * Ported from uwumat9-site/contact.html (install brief D4).
 *
 * The <main> region is reproduced verbatim apart from its class attributes, which
 * named the old static site's stylesheet. Content is unchanged.
 */
export const metadata: Metadata = { title: "اتصل بنا" }

const CONTENT = `<header>
    <h1>تواصل معنا</h1>
    <p>سؤال, فكرة, أو مشكلة؟ نحن نقرأ كل رسالة — ونرد عليها بأنفسنا.</p>
  </header>

  <section>
    <h2>راسلنا مباشرة</h2>
    <p>أسرع طريقة للوصول إلينا هي البريد الإلكتروني. اضغط الزرّ وسيفتح تطبيق البريد لديك برسالة جاهزة العنوان.</p>

    <div>
      <div aria-hidden="true">✉</div>
      <h2>البريد الإلكتروني</h2>
      <p>نرد عادةً خلال <strong>يوم إلى يومي عمل</strong>. اذكر في رسالتك بريدك المسجّل ووصفًا مختصرًا لطلبك حتى نساعدك بشكل أسرع.</p>
      <div>
        <a href="mailto:godinfinity19@gmail.com?subject=استفسار%20عن%20UwUMat9">راسلنا عبر البريد</a>
        <a href="mailto:godinfinity19@gmail.com"><span>godinfinity19@gmail.com</span></a>
      </div>
    </div>
  </section>

  <section>
    <h2>اختر القناة المناسبة</h2>
    <p>حدّد نوع تواصلك لتصل رسالتك إلى المكان الصحيح مباشرةً.</p>

    <div>
      <article>
        <div aria-hidden="true">◔</div>
        <h3>الدعم الفني</h3>
        <p>مشكلة في المعالجة, النشر, أو ربط حسابك عبر <span>OAuth</span>؟ راسلنا مع رقم المهمة إن وُجد وسنتابع معك خطوة بخطوة.</p>
        <a href="mailto:godinfinity19@gmail.com?subject=دعم%20فني%20—%20UwUMat9">فتح تذكرة دعم</a>
      </article>
      <article>
        <div aria-hidden="true">⇄</div>
        <h3>الشراكات</h3>
        <p>وكالة, أداة, أو منصّة تريد التكامل معنا؟ نبحث عن شركاء يخدمون صنّاع المحتوى بالعربية. تعرّف على برنامج الشراكة لدينا.</p>
        <a href="/partners">صفحة الشركاء</a>
      </article>
      <article>
        <div aria-hidden="true">★</div>
        <h3>الوظائف</h3>
        <p>نبني فريقًا صغيرًا شغوفًا بالأتمتة والمحتوى. إن كانت لديك مهارة تضيف قيمة, يسعدنا أن نسمع منك.</p>
        <a href="/careers">الفرص المتاحة</a>
      </article>
    </div>
  </section>

  <section>
    <h2>ملاحظة صغيرة قبل أن ترسل</h2>
    <p>هذا الموقع صفحات ثابتة بلا خادم يستقبل النماذج — لذلك النموذج أدناه للعرض فقط, والزرّ الفعّال هو زرّ البريد.</p>

    <div>
      <form aria-hidden="true" onsubmit="return false" novalidate>
        <p><label>الاسم<br><input type="text" placeholder="اسمك الكريم" disabled></label></p>
        <p><label>البريد الإلكتروني<br><input type="email" placeholder="you@example.com" disabled></label></p>
        <p><label>رسالتك<br><textarea rows="4" placeholder="اكتب تفاصيل طلبك هنا…" disabled></textarea></label></p>
      </form>
      <p><em>الحقول أعلاه معطّلة عمدًا. لإرسال رسالتك فعليًا استخدم زرّ البريد.</em></p>
      <div>
        <a href="mailto:godinfinity19@gmail.com?subject=رسالة%20من%20موقع%20UwUMat9">أرسل عبر البريد بدلًا من ذلك</a>
      </div>
    </div>
  </section>

  <section>
    <div>
      <h2>نحن قريبون أكثر مما تظن</h2>
      <p>فريق <span>UwUMat9</span> صغير وفي مراحله الأولى, وهذا يعني أن رسالتك تصل إلى شخص حقيقي — لا نظام آلي. شكرًا لثقتك بنا, ونتطلّع لسماع صوتك.</p>
      <div>
        <a href="mailto:godinfinity19@gmail.com?subject=استفسار%20عن%20UwUMat9">راسلنا الآن</a>
        <a href="/faq">تصفّح الأسئلة الشائعة</a>
      </div>
    </div>
  </section>`

export default function Page() {
  return (
    <main className="mx-auto w-full max-w-prose px-5 py-16">
      <div className="legal-prose" dangerouslySetInnerHTML={{ __html: CONTENT }} />
    </main>
  )
}
