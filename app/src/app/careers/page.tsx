import type { Metadata } from 'next'

import { engineNamesIn, joinNames } from '@/app/_site/content'
import { BilingualProse, SitePageShell } from '@/app/_site/SitePageShell'

export const metadata: Metadata = {
  title: 'Careers — UwUMat9',
  description: 'UwU Technologies LLC is a one-person company today, with no open roles. How to reach us anyway.',
}

/* The stack names engines from the registry, so this page never claims an adapter that does not exist (ADR-058). */
const BUILT = joinNames(engineNamesIn('built'), 'en')
const BUILT_AR = joinNames(engineNamesIn('built'), 'ar')
const MAIL = 'mailto:Support@UwUMat9.com?subject=Working%20on%20UwUMat9'

const CONTENT_EN = `<h1>Careers</h1>
<p><strong>There are no open roles right now.</strong> UwU Technologies LLC is a one-person company today, and we would rather say so than run a hiring process that does not exist.</p>

<h2>If you want to work on this anyway</h2>
<p>We care about automation for people who do not program, and about building it carefully. If that is your kind of problem — engineering, product design, or writing in English and Arabic — write to us with something you have built and what you would want to work on.</p>

<h2>What the work looks like</h2>
<ul>
  <li><span>Next.js</span> and strict <span>TypeScript</span> on <span>Cloudflare Workers</span>, with <span>Supabase</span> for data, auth and row-level security.</li>
  <li>Engine adapters behind one port — <span>${BUILT}</span> today — and a workspace that never stores the data inside a run.</li>
  <li>An interface in two complete languages, right-to-left included.</li>
</ul>

<p><a href="${MAIL}">Write to us</a></p>`

const CONTENT_AR = `<h1>الوظائف</h1>
<p><strong>لا توجد وظائف شاغرة حاليًا.</strong> شركة UwU Technologies LLC اليوم شركة من شخص واحد، ونفضّل أن نقول ذلك بوضوح على أن نُدير عملية توظيف غير موجودة.</p>

<h2>إن أردت العمل على هذا رغم ذلك</h2>
<p>يهمّنا أن تكون الأتمتة في متناول من لا يبرمج، وأن تُبنى بعناية. إن كانت هذه مشكلتك المفضّلة — هندسة، أو تصميم منتج، أو كتابة بالعربية والإنجليزية — راسلنا بشيء بنيته وما الذي تودّ العمل عليه.</p>

<h2>كيف يبدو العمل</h2>
<ul>
  <li><span>Next.js</span> و<span>TypeScript</span> بإعدادات صارمة على <span>Cloudflare Workers</span>، مع <span>Supabase</span> للبيانات والمصادقة وأمان مستوى الصفوف.</li>
  <li>موصّلات محرّكات خلف منفذ واحد — <span>${BUILT_AR}</span> اليوم — ومساحة عمل لا تخزّن أبدًا البيانات داخل التشغيل.</li>
  <li>واجهة بلغتين كاملتين، بما في ذلك الاتجاه من اليمين إلى اليسار.</li>
</ul>

<p><a href="${MAIL}">راسلنا</a></p>`

export default function CareersPage() {
  return (
    <SitePageShell>
      <BilingualProse en={CONTENT_EN} ar={CONTENT_AR} />
    </SitePageShell>
  )
}
