import type { Metadata } from 'next'

import { engineNamesIn, joinNames } from '@/app/_site/content'
import { BilingualProse, SitePageShell } from '@/app/_site/SitePageShell'

export const metadata: Metadata = { title: 'Careers — UwUMat9' }

/* Which engines the product runs on is read from the engine registry, not typed
   here — this line used to say we orchestrate live Zapier and Albato pipelines,
   and neither has an adapter (ADR-058). The names are registry constants. */
const span = (name: string): string => `<span>${name}</span>`
const BUILT_ENGINES = joinNames(engineNamesIn('built').map(span), 'en')
const SOON_ENGINES = engineNamesIn('soon').map(span)
const NEXT_ENGINES = SOON_ENGINES.length ? ` — and ${joinNames(SOON_ENGINES, 'en')} adapters are next` : ''

const CONTENT_EN = `<header>
  <h1>Careers at UwUMat9</h1>
  <p>We are building a focused, high-ownership engineering and product team crafting the Unified Automation Broker and AI Reels Studio.</p>
</header>

<section>
  <h2>How We Work</h2>
  <p>We are a remote-first company with fast decision cycles and zero bureaucracy. Every team member shapes core product architecture directly.</p>
  <div>
    <article>
      <div aria-hidden="true">◔</div>
      <h3>Small Team, High Impact</h3>
      <p>Every engineer and designer owns meaningful systems end-to-end. Your work ships to production in days, not quarters.</p>
    </article>
    <article>
      <div aria-hidden="true">⇄</div>
      <h3>100% Remote &amp; Async</h3>
      <p>Work from anywhere with flexible hours. We measure outcomes, clarity of thought, and craft — not hours spent in meetings.</p>
    </article>
    <article>
      <div aria-hidden="true">✦</div>
      <h3>Real Production Systems</h3>
      <p><span>UwUMat9</span> is built on real ${BUILT_ENGINES} pipelines, AI video clipping and multi-platform OAuth publishing${NEXT_ENGINES}.</p>
    </article>
  </div>
</section>

<section>
  <h2>Open Roles</h2>
  <p>We grow deliberately as product demand expands.</p>
  <div>
    <h2>General Applications Always Open</h2>
    <p>While we do not list fixed requisitions right now, we are always excited to meet exceptional builders in:</p>
    <ul>
      <li>Full-Stack &amp; Distributed Systems Engineering — <span>Next.js</span>, <span>TypeScript</span>, <span>Cloudflare Workers</span>, and <span>n8n</span> workflow orchestration.</li>
      <li>AI &amp; Media Pipelines — semantic video segmentation, vertical reframing, and audio/caption synthesis.</li>
      <li>Product Design — high-craft bilingual (LTR/RTL) interfaces and motion systems.</li>
    </ul>
    <p>Send your portfolio or GitHub along with a short note on what you would love to build at UwUMat9.</p>
    <div>
      <a href="mailto:Support@UwUMat9.com?subject=Joining%20UwUMat9">Send Your Portfolio</a>
      <a href="/about">Learn About Us</a>
    </div>
  </div>
</section>`

const CONTENT_AR = `<header>
  <h1>الوظائف</h1>
  <p>نبني فريقًا صغيرًا يهتم بالتفاصيل، ويشتغل على منتج حقيقي يستخدمه صنّاع المحتوى العرب كل يوم.</p>
</header>

<section>
  <h2>ثقافة العمل عندنا</h2>
  <p>نحن شركة ناشئة في مرحلة مبكرة. الفريق صغير، والقرارات سريعة، والعمل كله عن بُعد. من ينضم إلينا الآن يشارك في تشكيل المنتج من أساسه، لا في تنفيذ مهام محدّدة سلفًا.</p>
  <div>
    <article>
      <div aria-hidden="true">◔</div>
      <h3>فريق صغير، أثر كبير</h3>
      <p>عدد قليل من الأشخاص يحمل مسؤولية حقيقية. عملك يظهر في المنتج مباشرة، ويصل إلى المستخدمين خلال أيام لا أشهر.</p>
    </article>
    <article>
      <div aria-hidden="true">⇄</div>
      <h3>عن بُعد بالكامل</h3>
      <p>نعمل من أي مكان بأوقات مرنة. المهم هو النتيجة والتواصل الواضح، لا عدد الساعات أمام الشاشة.</p>
    </article>
    <article>
      <div aria-hidden="true">✦</div>
      <h3>نبني منتجًا حقيقيًا</h3>
      <p>ليست فكرة على ورق. <span>UwUMat9</span> منصّة تعمل فعلًا: تحوّل فيديوهات <span>YouTube</span> الطويلة إلى ريلز رأسية جاهزة للنشر.</p>
    </article>
  </div>
</section>

<section>
  <h2>الفرص المتاحة</h2>
  <p>نبني الفريق تدريجيًا وبعناية.</p>
  <div>
    <h2>لا توجد وظائف مفتوحة حاليًا</h2>
    <p>نحن في مرحلة مبكرة، ونضيف أعضاء الفريق واحدًا تلو الآخر عندما نكون واثقين من الحاجة والملاءمة. لكن الموهبة الحقيقية دائمًا موضع ترحيب في المجالات التالية:</p>
    <ul>
      <li>الهندسة البرمجية — <span>Next.js</span> و<span>TypeScript</span> وأتمتة سير العمل عبر <span>n8n</span>.</li>
      <li>الذكاء الاصطناعي ومعالجة الفيديو — اختيار أفضل اللحظات، القص الرأسي، وتحسين الصوت والصورة.</li>
      <li>التصميم والمنتج — تجربة استخدام واضحة ونظيفة.</li>
    </ul>
    <div>
      <a href="mailto:Support@UwUMat9.com?subject=%D8%A7%D9%86%D8%B6%D9%85%D8%A7%D9%85%20%D9%84%D9%81%D8%B1%D9%8A%D9%82%20UwUMat9">أرسل سيرتك الذاتية</a>
      <a href="/about">تعرّف علينا أكثر</a>
    </div>
  </div>
</section>`

export default function Page() {
  return (
    <SitePageShell>
      <BilingualProse en={CONTENT_EN} ar={CONTENT_AR} />
    </SitePageShell>
  )
}
