import type { Metadata } from 'next'

import { BilingualProse, SitePageShell } from '@/app/_site/SitePageShell'

export const metadata: Metadata = { title: 'Partners & Integrations — UwUMat9' }

const CONTENT_EN = `<header>
    <h1>Partners &amp; Agencies</h1>
    <p>We partner with content agencies, media networks, and automation consultancies around one mission: one source video, daily multi-platform Reels.</p>
  </header>

  <section>
    <h2>Why Partner with UwUMat9</h2>
    <div>
      <p>
        <span>UwUMat9</span> unites global workflow engines (<span>n8n</span>, <span>Zapier</span>, <span>Albato</span>, <span>Make</span>) with an autonomous <span>9:16</span> AI Reels studio and official <span>OAuth</span> publishing across <span>YouTube Shorts</span>, <span>TikTok</span>, <span>Instagram</span>, <span>Facebook</span>, and <span>Snapchat</span>. Our Partner Program is designed for three groups:
      </p>
    </div>

    <div>
      <article>
        <div aria-hidden="true">▤</div>
        <h3>Content &amp; Talent Agencies</h3>
        <p>Manage multiple client channels from isolated workspaces with volume pricing, shared editorial review queues, and dedicated onboarding.</p>
      </article>
      <article>
        <div aria-hidden="true">⇄</div>
        <h3>Marketing &amp; Automation Consultancies</h3>
        <p>Add autonomous Reels production and managed n8n/Zapier/Albato broker workflows to your client retainer without building custom video infrastructure.</p>
      </article>
      <article>
        <div aria-hidden="true">★</div>
        <h3>High-Volume Creators &amp; Media Networks</h3>
        <p>Get priority rendering queues, custom monthly quotas, and direct engineering slack/email channels for custom workflow triggers.</p>
      </article>
    </div>
  </section>

  <section>
    <h2>How to Become a Partner</h2>
    <p>Four straightforward steps to provision your agency or partner environment.</p>

    <div>
      <article>
        <div aria-hidden="true">◔</div>
        <h3>1. Reach Out</h3>
        <p>Share a brief overview of your agency or network and your expected monthly video volume.</p>
      </article>
      <article>
        <div aria-hidden="true">◷</div>
        <h3>2. Architecture Discovery</h3>
        <p>We align on your workflow requirements, social channels, and automation engine integrations.</p>
      </article>
      <article>
        <div aria-hidden="true">⚡</div>
        <h3>3. Workspace Provisioning</h3>
        <p>We activate your multi-seat partner workspace and configure official <span>OAuth</span> and encrypted webhook connections.</p>
      </article>
      <article>
        <div aria-hidden="true">✓</div>
        <h3>4. Scale Production</h3>
        <p>Launch your first automated client channels with priority engineering support.</p>
      </article>
    </div>
  </section>

  <section>
    <div>
      <h2>Ready to Partner?</h2>
      <p>Get in touch with our team to discuss agency tiers, custom integrations, and early partner benefits.</p>
      <div>
        <a href="mailto:Support@UwUMat9.com?subject=UwUMat9%20Partner%20Program">Email Partner Team</a>
        <a href="/contact">Contact Page</a>
      </div>
    </div>
  </section>`

const CONTENT_AR = `<header>
    <h1>الشركاء</h1>
    <p>نبني برنامج شراكة يجمع الوكالات وصنّاع المحتوى والمنصّات حول فكرة واحدة: فيديو واحد، ريلز كل يوم.</p>
  </header>

  <section>
    <h2>لماذا نشارِك</h2>
    <div>
      <p>
        <span>UwUMat9</span> يحوّل الفيديوهات الطويلة من <span>YouTube</span> إلى مقاطع رأسية بصيغة <span>9:16</span> — اختيار ذكي لأفضل اللحظات، قصّ رأسي تلقائي، كابشن عربي، وتحسين للصوت والصورة — ثم نشر إلى <span>TikTok</span> و<span>YouTube Shorts</span> و<span>Instagram</span> بأمر صاحب الحساب.
      </p>
    </div>

    <div>
      <article>
        <div aria-hidden="true">▤</div>
        <h3>وكالات المحتوى</h3>
        <p>تديرون عدّة حسابات لعملاء مختلفين؟ الشراكة تمنحكم لوحة تحكّم واحدة لإدارة أكثر من قناة، مع أسعار خاصة تتناسب مع حجم الاستخدام.</p>
      </article>
      <article>
        <div aria-hidden="true">⇄</div>
        <h3>الوكالات التسويقية</h3>
        <p>أضيفوا أتمتة الريلز إلى حزمة خدماتكم دون بناء أدوات من الصفر. نوفّر دعمًا مخصّصًا للتهيئة ونموذج عمولة إحالة.</p>
      </article>
      <article>
        <div aria-hidden="true">★</div>
        <h3>المبدعون الكبار</h3>
        <p>لصنّاع المحتوى ذوي الإنتاج الكثيف: أولوية في المعالجة، وأسعار خاصة على الحجم الكبير، وقناة تواصل مباشرة معنا.</p>
      </article>
    </div>
  </section>

  <section>
    <div>
      <h2>البرنامج في بدايته — وهذه ميزة</h2>
      <p>نُطلق الشراكات تدريجيًا مع دفعات صغيرة من الشركاء الأوائل. تواصل معنا وسنعود إليك.</p>
      <div>
        <a href="mailto:Support@UwUMat9.com">راسِلنا عبر البريد</a>
        <a href="/contact">صفحة التواصل</a>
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
