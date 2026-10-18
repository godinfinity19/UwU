import type { Metadata } from 'next'

import { BilingualProse, SitePageShell } from '@/app/_site/SitePageShell'

export const metadata: Metadata = { title: 'Pricing — UwUMat9' }

const CONTENT_EN = `<header>
  <h1>Simple Pricing, Zero Surprises</h1>
  <p>Start free and scale when your publishing volume grows. We are currently in Early Access, and the rates below reflect our launch beta tiers.</p>
</header>

<section>
  <h2>Choose Your Plan</h2>
  <p>Three tiers covering everything from your first automated video to multi-brand agency operations. All prices in USD per month.</p>
  <div>

    <article>
      <div aria-hidden="true">◔</div>
      <h3>Starter — <span>Free</span></h3>
      <p><strong>$0</strong> / month · Early Access Launch</p>
      <p>Test the complete Automation Broker and AI Reels pipeline on a starter monthly quota before committing to any paid plan.</p>
      <ul>
        <li>✓ Convert up to 2 long-form <span>YouTube</span> source videos per month</li>
        <li>✓ Automatic vertical <span>1080×1920</span> (<span>9:16</span>) smart framing</li>
        <li>✓ AI captions &amp; platform-native hooks</li>
        <li>✓ Manual or scheduled publishing to connected social channels</li>
      </ul>
      <a href="https://dashboard.uwumat9.com/signup">Start Free</a>
    </article>

    <article>
      <div aria-hidden="true">★</div>
      <h3>Creator — <span>Creator</span></h3>
      <p><strong>~$19</strong> / month · Early Access</p>
      <p>Built for daily creators who want high-retention Reels and Shorts ready every morning without manual editing.</p>
      <ul>
        <li>✓ Expanded monthly source video &amp; clip allowance</li>
        <li>✓ Semantic AI virality scoring for best moments</li>
        <li>✓ Automatic audio leveling &amp; visual enhancement</li>
        <li>✓ Simultaneous publishing to <span>TikTok</span>, <span>YouTube Shorts</span>, <span>Instagram</span>, <span>Facebook</span> &amp; <span>Snapchat</span></li>
        <li>✓ Official <span>OAuth</span> account linking with AES-256 encrypted token storage</li>
      </ul>
      <a href="https://dashboard.uwumat9.com/signup">Start with Creator</a>
    </article>

    <article>
      <div aria-hidden="true">⚡</div>
      <h3>Teams &amp; Agencies — <span>Studio</span></h3>
      <p><strong>~$49</strong> / month · Early Access</p>
      <p>For agencies and media teams managing multiple brands, custom n8n/Zapier/Albato workflows, and collaborative review queues.</p>
      <ul>
        <li>✓ High-volume monthly video &amp; short-clip production</li>
        <li>✓ Multi-account &amp; multi-workspace orchestration</li>
        <li>✓ Priority cloud rendering queues</li>
        <li>✓ Direct engineering &amp; onboarding support</li>
      </ul>
      <a href="/contact">Contact Sales</a>
    </article>

  </div>
</section>

<section>
  <h2>Billing FAQ</h2>
  <p>Straightforward answers about how Early Access pricing works.</p>
  <div>

    <article>
      <div aria-hidden="true">◷</div>
      <h3>Why are prices marked Early Access?</h3>
      <p>We are rolling out capacity gradually. Early Access members lock in priority onboarding and are notified well in advance of any pricing updates.</p>
    </article>

    <article>
      <div aria-hidden="true">⇄</div>
      <h3>Can I upgrade or downgrade anytime?</h3>
      <p>Yes. Start on the Free tier and upgrade when your volume grows, or step down at any time with zero long-term lock-in.</p>
    </article>

    <article>
      <div aria-hidden="true">✓</div>
      <h3>What is included in the Free account?</h3>
      <p>The Free tier gives you real access to the AI clipping studio and Automation Broker on a starter monthly quota — no credit card required.</p>
    </article>

    <article>
      <div aria-hidden="true">▤</div>
      <h3>How does billing work?</h3>
      <p>Billing is monthly in USD with zero hidden fees. Every plan’s exact server-enforced quota is displayed inside your dashboard before any commitment.</p>
    </article>

  </div>
</section>

<section>
  <h2>Ready to Get Started?</h2>
  <p>Open your free workspace today and turn your first long-form video into vertical Reels in minutes.</p>
  <div>
    <a href="https://dashboard.uwumat9.com/signup">Start Free</a>
    <a href="/features">Explore Architecture</a>
  </div>
</section>`

const CONTENT_AR = `<header>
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
      <a href="https://dashboard.uwumat9.com/signup">ابدأ مجانًا</a>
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
      <a href="https://dashboard.uwumat9.com/signup">ابدأ بخطة المبدع</a>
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
    <a href="https://dashboard.uwumat9.com/signup">ابدأ مجانًا</a>
    <a href="/features">استعرض المميزات</a>
  </div>
</section>`

export default function Page() {
  return (
    <SitePageShell
      mascotState="offers"
      mascotLabel="عروض الوصول المبكر — ابدأ مجانًا وترقَّ مع نمو محركات الأتمتة ومصنع الريلز."
      mascotLabelEn="Early Access Offers — start free and scale alongside our Automation Broker & AI Reels Studio."
    >
      <BilingualProse en={CONTENT_EN} ar={CONTENT_AR} />
    </SitePageShell>
  )
}
