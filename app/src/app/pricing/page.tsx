import type { Metadata } from 'next'

/**
 * Ported from uwumat9-site/pricing.html (install brief D4).
 *
 * The <main> region is reproduced verbatim apart from its class attributes, which
 * named the old static site's stylesheet. Content is unchanged.
 */
export const metadata: Metadata = { title: "الأسعار" }

const CONTENT = `<header>
  <h1>أسعار بسيطة، بلا مفاجآت</h1>
  <p>ابدأ مجانًا وترقَّ حين تحتاج المزيد. نحن في مرحلة الوصول المبكر، والأسعار أدناه مبدئية وقابلة للتغيير.</p>
</header>

<section>
  <h2>اختر خطتك</h2>
  <p>ثلاث خطط تغطّي من التجربة الأولى إلى الفريق المتكامل. كل الأسعار بالدولار الأمريكي شهريًا.</p>
  <div>

    <article>
      <div aria-hidden="true">◔</div>
      <h3>مجاني — <span>Starter</span></h3>
      <p><strong>$0</strong> شهريًا · أسعار مبدئية — الوصول المبكر</p>
      <p>جرّب المنصّة كاملة على عدد محدود من الفيديوهات، وتعرّف على طريقة عملها قبل أن تلتزم بأي خطة.</p>
      <ul>
        <li>✓ تحويل حتى فيديوهين من <span>YouTube</span> شهريًا</li>
        <li>✓ قصّ عمودي تلقائي <span>1080×1920</span> بصيغة <span>9:16</span></li>
        <li>✓ ترجمة عربية تلقائية على المقاطع</li>
        <li>✓ نشر يدوي إلى منصّة واحدة</li>
      </ul>
      <a href="https://dashboard.uwumat9.com/login">ابدأ مجانًا</a>
    </article>

    <article>
      <div aria-hidden="true">★</div>
      <h3>للمبدع — <span>Creator</span></h3>
      <p><strong>~$19</strong> شهريًا · أسعار مبدئية — الوصول المبكر</p>
      <p>مصمّمة للمبدع الفردي الذي ينشر بانتظام ويريد ريلز جاهزة كل يوم دون عناء التحرير.</p>
      <ul>
        <li>✓ عدد أكبر من الفيديوهات شهريًا</li>
        <li>✓ اختيار الذكاء الاصطناعي لأفضل اللحظات</li>
        <li>✓ تحسين الصوت والفيديو تلقائيًا</li>
        <li>✓ نشر إلى <span>TikTok</span> و<span>YouTube Shorts</span> و<span>Instagram</span></li>
        <li>✓ ربط الحسابات عبر <span>OAuth</span> رسمي وتخزين مشفّر للصلاحيات</li>
      </ul>
      <a href="https://dashboard.uwumat9.com/overview">ابدأ بخطة المبدع</a>
    </article>

    <article>
      <div aria-hidden="true">⚡</div>
      <h3>للفرق — <span>Studio</span></h3>
      <p><strong>~$49</strong> شهريًا · أسعار مبدئية — الوصول المبكر</p>
      <p>للفرق والوكالات التي تدير عدّة حسابات وتحتاج حجمًا أكبر وتعاونًا منظّمًا.</p>
      <ul>
        <li>✓ حجم إنتاج موسّع للفيديوهات والمقاطع</li>
        <li>✓ إدارة عدّة حسابات ومنصّات معًا</li>
        <li>✓ أولوية في طوابير المعالجة</li>
        <li>✓ دعم مباشر عبر البريد</li>
      </ul>
      <a href="/contact">تواصل معنا للبدء</a>
    </article>

  </div>
</section>

<section>
  <h2>أسئلة سريعة عن الفوترة</h2>
  <p>إجابات صادقة عمّا تعنيه هذه الأسعار في مرحلتنا الحالية.</p>
  <div>

    <article>
      <div aria-hidden="true">◷</div>
      <h3>لماذا الأسعار مبدئية؟</h3>
      <p>نحن شركة ناشئة في مرحلة مبكرة، ونُطلق تدريجيًا. الأرقام أعلاه تقريبية للوصول المبكر وقد تتغيّر مع تطوّر المنصّة. سنُعلمك مسبقًا بأي تعديل.</p>
    </article>

    <article>
      <div aria-hidden="true">⇄</div>
      <h3>هل أستطيع الترقية أو النزول؟</h3>
      <p>نعم. تبدأ من الخطة المجانية وترقّي حين تحتاج طاقة أكبر، ويمكنك النزول لخطة أقل في أي وقت دون ارتباط طويل الأمد.</p>
    </article>

    <article>
      <div aria-hidden="true">✓</div>
      <h3>ماذا يشمل الحساب المجاني؟</h3>
      <p>الخطة المجانية تمنحك تجربة حقيقية للمنصّة كاملة على عدد محدود من الفيديوهات، بلا بطاقة دفع، لتقرّر إن كانت تناسب سير عملك.</p>
    </article>

    <article>
      <div aria-hidden="true">▤</div>
      <h3>كيف تُحتسب الفوترة؟</h3>
      <p>الفوترة شهرية بالدولار الأمريكي. لا رسوم خفية، وتفاصيل ما تشمله كل خطة تظهر بوضوح داخل الداشبورد قبل أي التزام.</p>
    </article>

  </div>
</section>

<section>
  <h2>جاهز تبدأ؟</h2>
  <p>افتح حسابك المجاني اليوم وحوّل أول فيديو طويل إلى ريلز عمودية بترجمة عربية خلال دقائق. لا التزام، ويمكنك الترقية لاحقًا متى شئت.</p>
  <div>
    <a href="https://dashboard.uwumat9.com/login">ابدأ مجانًا</a>
    <a href="/features">استعرض المميزات</a>
  </div>
</section>`

export default function Page() {
  return (
    <main className="mx-auto w-full max-w-prose px-5 py-16">
      <div className="legal-prose" dangerouslySetInnerHTML={{ __html: CONTENT }} />
    </main>
  )
}
