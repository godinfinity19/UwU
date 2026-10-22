import type { Metadata } from 'next'

import { engineNamesIn } from '@/app/_site/content'
import { BilingualProse, SitePageShell } from '@/app/_site/SitePageShell'

export const metadata: Metadata = { title: 'Contact Us — UwUMat9' }

/* Support covers what exists: OAuth plus the engines the registry calls built.
   This list used to offer help with Zapier and Albato connections, which no
   one can make yet (ADR-058). */
const SUPPORTED = ['OAuth', ...engineNamesIn('built')].map((name) => `<span>${name}</span>`).join(' / ')

const CONTENT_EN = `<header>
    <h1>Contact Us</h1>
    <p>Questions, partnership ideas, or technical support? Every message is read and answered directly by our engineering and product team.</p>
  </header>

  <section>
    <h2>Email Us Directly</h2>
    <p>The fastest way to reach us is by email. Click the button below to open your mail client with a pre-addressed message.</p>

    <div>
      <div aria-hidden="true">✉</div>
      <h2>Direct Email</h2>
      <p>We typically reply within <strong>1 to 2 business days</strong>. Include your workspace email and a brief summary of your request so we can assist you faster.</p>
      <div>
        <a href="mailto:Support@UwUMat9.com?subject=UwUMat9%20Inquiry">Send an Email</a>
        <a href="mailto:Support@UwUMat9.com"><span>Support@UwUMat9.com</span></a>
      </div>
    </div>
  </section>

  <section>
    <h2>Choose the Right Channel</h2>
    <p>Route your inquiry directly to the right team.</p>

    <div>
      <article>
        <div aria-hidden="true">◔</div>
        <h3>Technical Support</h3>
        <p>Need help with video processing, publishing, or ${SUPPORTED} connections? Include your job ID if available.</p>
        <a href="mailto:Support@UwUMat9.com?subject=Technical%20Support%20—%20UwUMat9">Open Support Ticket</a>
      </article>
      <article>
        <div aria-hidden="true">⇄</div>
        <h3>Partnerships &amp; Agencies</h3>
        <p>Running a content agency, media network, or SaaS tool that wants to integrate with UwUMat9? Explore our Partner Program.</p>
        <a href="/partners">Partner Program</a>
      </article>
      <article>
        <div aria-hidden="true">★</div>
        <h3>Careers</h3>
        <p>We are building a focused team passionate about workflow automation and AI video systems. See how we work.</p>
        <a href="/careers">Careers at UwUMat9</a>
      </article>
    </div>
  </section>

  <section>
    <div>
      <h2>Real Humans Behind Every Reply</h2>
      <p>Your message goes straight to our core team — never a dead-end ticket bot. Thank you for building with <span>UwUMat9</span>.</p>
      <div>
        <a href="mailto:Support@UwUMat9.com?subject=UwUMat9%20Inquiry">Email Us Now</a>
        <a href="/faq">Browse FAQ</a>
      </div>
    </div>
  </section>`

const CONTENT_AR = `<header>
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
        <a href="mailto:Support@UwUMat9.com?subject=UwUMat9%20Inquiry">راسلنا عبر البريد</a>
        <a href="mailto:Support@UwUMat9.com"><span>Support@UwUMat9.com</span></a>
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
        <a href="mailto:Support@UwUMat9.com?subject=Technical%20Support%20%E2%80%94%20UwUMat9">فتح تذكرة دعم</a>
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
    <div>
      <h2>نحن قريبون أكثر مما تظن</h2>
      <p>فريق <span>UwUMat9</span> صغير وفي مراحله الأولى, وهذا يعني أن رسالتك تصل إلى شخص حقيقي — لا نظام آلي. شكرًا لثقتك بنا, ونتطلّع لسماع صوتك.</p>
      <div>
        <a href="mailto:Support@UwUMat9.com?subject=UwUMat9%20Inquiry">راسلنا الآن</a>
        <a href="/faq">تصفّح الأسئلة الشائعة</a>
      </div>
    </div>
  </section>`

export default function Page() {
  return (
    <SitePageShell
      mascotState="welcome"
      mascotLabel="يسعدنا سماعك — نرد على جميع الرسائل خلال يوم إلى يومي عمل."
      mascotLabelEn="We’d love to hear from you — our team responds to every message within 1–2 business days."
    >
      <BilingualProse en={CONTENT_EN} ar={CONTENT_AR} />
    </SitePageShell>
  )
}
