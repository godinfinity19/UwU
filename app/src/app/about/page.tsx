import type { Metadata } from 'next'

import { BilingualProse, SitePageShell } from '@/app/_site/SitePageShell'

export const metadata: Metadata = { title: 'About UwUMat9' }

const CONTENT_EN = `<header>
  <h1>About UwUMat9</h1>
  <p>We build the Unified Automation Broker and AI Content Factory turning long-form recordings into daily multi-platform Reels with minimal human friction.</p>
</header>

<section>
  <h2>Our Story</h2>
  <p>We started from a simple observation: editing and distributing short-form video takes far longer than recording the original long-form session.</p>
  <div>
    <p>Creators, founders, and media teams already sit on high-value long-form assets — <span>YouTube</span> episodes, podcasts, webinars, and interviews packed with standout moments. Yet turning those sessions into daily vertical clips requires hours of scrubbing, cutting, reframing, captioning, and manual uploading across five separate apps.</p>
    <p>We engineered <span>UwUMat9</span> to close that gap. Acting as an intelligent Automation Broker over <span>n8n</span>, <span>Zapier</span>, <span>Albato</span>, and cloud media pipelines, UwUMat9 isolates the strongest moments, reframes them into vertical <span>9:16</span> (<span>1080×1920</span>), generates native captions, and dispatches approved cuts to <span>TikTok</span>, <span>YouTube Shorts</span>, <span>Instagram</span>, <span>Facebook</span>, and <span>Snapchat</span>. You stay in command of every decision while repetitive production runs itself.</p>
  </div>
</section>

<section>
  <h2>Our Core Principles</h2>
  <p>Four engineering and product tenets guiding every decision we make.</p>
  <div>
    <article>
      <div aria-hidden="true">◔</div>
      <h3>Radical Transparency</h3>
      <p>No black boxes. Every clip shows its exact source timestamp, virality score, and workflow state before a single frame is published.</p>
    </article>
    <article>
      <div aria-hidden="true">✓</div>
      <h3>Human-in-the-Loop Control</h3>
      <p>Nothing publishes without your permission. Connections use official <span>OAuth</span> flows, and mutating actions pass through a strict permission guard.</p>
    </article>
    <article>
      <div aria-hidden="true">★</div>
      <h3>Studio-Grade Craft</h3>
      <p>Sentence-boundary cuts, speaker-aware vertical framing, native typography, and broadcast audio normalization built to represent your brand.</p>
    </article>
    <article>
      <div aria-hidden="true">✦</div>
      <h3>Calm Simplicity</h3>
      <p>One clean control plane instead of tangled webhook graphs. Go from raw long-form URL to scheduled 5-platform Reels in three steps.</p>
    </article>
  </div>
</section>

<section>
  <h2>Our Vision</h2>
  <p>Where we are headed and how we build.</p>
  <section>
    <h2>Making Autonomous Short-Form Publishing Accessible to Every Creator &amp; Team</h2>
    <p>We believe daily presence across short-form networks shouldn’t require a ten-person post-production department. Our vision is to give every creator, brand, and agency an enterprise-grade automation broker that turns long-form expertise into a consistent daily stream of native short clips.</p>
    <p>By pairing <span>n8n</span> and multi-engine workflow orchestration under the hood with human editorial sign-off up front, we free creators to focus on what matters most: ideas, voice, and storytelling.</p>
    <h2>Built for Security &amp; Scale</h2>
    <ul>
      <li>Privacy by design: OAuth tokens and webhook secrets are encrypted with AES-256-GCM and isolated per workspace.</li>
      <li>Official integrations: All social publishing routes through official platform <span>OAuth</span> APIs.</li>
      <li>Bilingual native support: Full English and Arabic (RTL/LTR) interface and captioning engine out of the box.</li>
    </ul>
  </section>
</section>

<section>
  <h2>Let’s Build Your Daily Publishing Engine</h2>
  <p>Whether you are launching a new channel or managing a multi-brand archive, our team would love to hear from you.</p>
  <div>
    <a href="https://dashboard.uwumat9.com/overview">Launch Dashboard</a>
    <a href="/contact">Contact Us</a>
  </div>
</section>`

const CONTENT_AR = `<header>
  <h1>من نحن</h1>
  <p>نساعد المبدع العربي يحوّل فيديو واحد إلى ريلز يومية بأقل مجهود.</p>
</header>

<section>
  <h2>قصّتنا</h2>
  <p>بدأنا من مشكلة بسيطة: صناعة المحتوى القصير تستهلك وقتًا أطول بكثير من صناعة المحتوى الطويل.</p>
  <div>
    <p>معظم المبدعين العرب يملكون بالفعل محتوى قيّمًا — حلقات <span>YouTube</span> طويلة، بثوث، ومقابلات مليئة باللحظات المميّزة. لكن تحويل هذا المحتوى إلى ريلز قصيرة يومية يعني ساعات من المشاهدة، القصّ، إعادة التأطير، وكتابة النصوص، ثم النشر يدويًا على كل منصّة. النتيجة أن الكثير من المحتوى الجيّد يبقى حبيس الفيديو الأصلي.</p>
    <p>بنينا <span>UwUMat9</span> لنُغلق هذه الفجوة. تختار المنصّة أفضل اللحظات من الفيديو الطويل، تُعيد تأطيرها عموديًا بمقاس <span>9:16</span> (<span>1080×1920</span>)، تُضيف عناوين عربية واضحة، وتُحسّن الصوت والصورة — ثم تنشر إلى <span>TikTok</span> و<span>YouTube Shorts</span> و<span>Instagram</span> بأمرٍ منك. أنت تبقى صاحب القرار في كل خطوة، ونحن نتكفّل بالمجهود المتكرر.</p>
  </div>
</section>

<section>
  <h2>قيمنا</h2>
  <p>أربعة مبادئ تحكم كل قرار نتّخذه في المنتج.</p>
  <div>
    <article>
      <div aria-hidden="true">◔</div>
      <h3>الشفافية</h3>
      <p>نوضّح ما تفعله المنصّة بالضبط قبل أن تفعله. لا صناديق سوداء ولا خطوات خفية — تعرف كيف يُعالَج محتواك وأين يُنشَر.</p>
    </article>
    <article>
      <div aria-hidden="true">✓</div>
      <h3>التحكّم للمستخدم</h3>
      <p>لا شيء يُنشَر تلقائيًا دون موافقتك. الربط بحساباتك يتم عبر <span>OAuth</span> الرسمي، ويمكنك المراجعة والتعديل قبل أي نشر.</p>
    </article>
    <article>
      <div aria-hidden="true">★</div>
      <h3>الجودة</h3>
      <p>القصّ الذكي، التأطير العمودي، العناوين العربية، وتحسين الصوت والصورة — كلها تخدم مخرجًا نهائيًا يليق باسمك ككاتب محتوى.</p>
    </article>
    <article>
      <div aria-hidden="true">✦</div>
      <h3>البساطة</h3>
      <p>واجهة واضحة وخطوات قليلة. تصل من الفيديو الطويل إلى ريلز جاهزة للنشر دون منحنى تعلّم طويل أو إعدادات معقّدة.</p>
    </article>
  </div>
</section>

<section>
  <h2>رؤيتنا</h2>
  <p>إلى أين نتّجه، وكيف نبني.</p>
  <section>
    <h2>أن يصبح المحتوى القصير في متناول كل مبدع عربي</h2>
    <p>نؤمن أن الحضور اليومي على المنصّات القصيرة لا يجب أن يكون حكرًا على من يملك فريق تحرير كامل. رؤيتنا أن يستطيع أي مبدع — فردًا كان أو علامة صغيرة — أن يحوّل عمله الطويل إلى تدفّق ثابت من الريلز اليومية، بجودة محترمة ومجهود يُذكر.</p>
    <p>نُراهن على الأتمتة الذكية عبر <span>n8n</span> تحت الغطاء، مع الحفاظ على قرار الإنسان في المقدّمة. الهدف ليس استبدال المبدع، بل تحريره من العمل المتكرر ليركّز على ما يجيده: الفكرة والصوت والقصّة.</p>
    <h2>مشروع في مرحلة مبكرة</h2>
    <p>نحن شركة ناشئة في بداياتها. نُطلق المنصّة تدريجيًا عبر وصول مبكر (<span>early access</span>)، ونبني الكثير من الميزات بالاستماع المباشر لأوائل المستخدمين. إن انضممت الآن، فأنت لا تستخدم منتجًا فحسب — بل تشارك في تشكيله.</p>
    <ul>
      <li>خصوصية بالتصميم: نُخزّن رموز الربط مشفّرة، والعمليات الحسّاسة تجري على الخادم فقط.</li>
      <li>ربط رسمي: الاتصال بالمنصّات يتم عبر <span>OAuth</span> الرسمي، دون طلب كلمات مرورك.</li>
      <li>صُمّم للعربية: العناوين والواجهة والمعالجة مبنية أساسًا للمحتوى العربي.</li>
    </ul>
  </section>
</section>

<section>
  <h2>لنبنِ حضورك اليومي معًا</h2>
  <p>سواء كنت تبدأ الآن أو تملك أرشيفًا طويلًا من المحتوى، يسعدنا أن نسمع منك ونساعدك على تحويله إلى ريلز يومية.</p>
  <div>
    <a href="https://dashboard.uwumat9.com/overview">ابدأ الآن</a>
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
