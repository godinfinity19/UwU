import type { Metadata } from 'next'

import { sitePageMetadata } from '@/app/_site/metadata'
import { BilingualProse, SitePageShell } from '@/app/_site/SitePageShell'

/**
 * The privacy policy, rewritten on 2026-10-23 to describe what the product
 * stores (ADR-061, ADR-063, ISSUES `PRD-10`). The legal clauses — rights,
 * children, changes, transfers, the 30-day deletion commitment — are kept
 * word for word from the 2026-07-14 version; only the facts about the service
 * and its data changed. Pending the owner's review (OWNER_TASKS).
 *
 * This URL was registered with TikTok, Meta and Google during app review; the
 * PATH must not change. The integrations those registrations describe were
 * retired with the clip factory, which section 7 says in plain words.
 */
export const metadata: Metadata = sitePageMetadata('/privacy')

const CONTENT_EN = `<h1>Privacy Policy</h1>
<p>Last updated: October 24, 2026 · Effective date: October 23, 2026</p>

<h2>1. Who We Are</h2>
<p><strong>UwUMat9</strong> ("we", "us", "our") is an automation control plane operated by <strong>UwU Technologies LLC</strong>. It connects the automation engine you run (such as your own n8n instance), installs workflows on it at your request, and shows you the status of the runs. For any privacy question, contact us at <a href="mailto:Support@UwUMat9.com">Support@UwUMat9.com</a>.</p>

<h2>2. Information We Collect</h2>
<ul>
  <li><strong>Account information:</strong> your email address, the name you give us, and — if you sign in with Google — the name, email address and profile picture Google shares with our authentication provider.</li>
  <li><strong>Workspace information:</strong> your workspace's name, its members, their roles and pending invitations.</li>
  <li><strong>Engine connections:</strong> the address of each engine you connect, the label you give it, and the API key you enter for it. The key is encrypted before it is stored (section 5) and is never shown back to you.</li>
  <li><strong>Workflows and runs:</strong> which workflows we installed for you, and for each run on a connected engine its workflow name, status, start and end times, and the error message the engine reported, if any.</li>
  <li><strong>Server requests:</strong> what you tell us when you ask for a managed server.</li>
  <li><strong>Usage data:</strong> basic technical logs (timestamps, feature usage, error reports) used to keep the service reliable and secure.</li>
</ul>
<p>We do <strong>not</strong> request or store the data your workflows process. When we read your runs, we ask your engine for their status and timing only — never for the execution data (the orders, messages and records that passed through a run), so it never leaves your engine.</p>
<p><strong>Cookies &amp; similar technologies:</strong> the app uses strictly necessary cookies only — your sign-in session, the workspace you have open, and your language choice. There are no advertising or cross-site tracking cookies. Fonts are served from our own domain.</p>

<h2>3. How We Use Your Information</h2>
<ul>
  <li>To provide the service: test and use the engine connections you created, read run status from them, and install, activate or remove workflows <strong>only when you or a member of your workspace with permission asks for it</strong>.</li>
  <li>To show you and your workspace the status of your engines, workflows and runs.</li>
  <li>To answer your requests, including managed-server and custom-workflow requests.</li>
  <li>To secure, debug and improve the service.</li>
</ul>
<p>We do <strong>not</strong> sell your personal data, and we do not use your data for third-party advertising.</p>

<h2>4. Your Engine and Its Key</h2>
<ul>
  <li>An engine's API key is sent only to the address you entered for that engine, and only from our server — it is never sent to your browser after you save it.</li>
  <li>Before an engine address is saved or called, our server checks that it is a public address and refuses private, internal or local ones; it does not follow redirects to another host.</li>
  <li>Removing a connection deletes its key, the record of the workflows we installed through it and its synced runs from UwUMat9 at once. Nothing on the engine itself is changed by removing it.</li>
</ul>

<h2>5. Data Storage &amp; Security</h2>
<ul>
  <li>All traffic between you, our servers and your engine is encrypted in transit (HTTPS/TLS).</li>
  <li>Engine API keys and other secrets are encrypted at rest with <span class="whitespace-nowrap">AES-256-GCM</span>; the encryption key can be rotated.</li>
  <li>Each workspace's records are isolated at the database level, and every action is checked against the member's role on the server.</li>
  <li>Access to production systems is restricted on a least-privilege basis.</li>
</ul>

<h2>6. Data Retention &amp; Deletion</h2>
<ul>
  <li>An engine's key, installed-workflow records and runs are deleted immediately when you remove the connection.</li>
  <li>Your account and workspace information is retained while your account is active so the service can function.</li>
  <li>You may request full deletion of your account and all associated data at any time by emailing <a href="mailto:Support@UwUMat9.com">Support@UwUMat9.com</a>. We complete deletion requests within 30 days. See also <a href="/data-deletion">Data Deletion</a>.</li>
</ul>

<h2>7. Third-Party Services</h2>
<p>UwUMat9 runs on infrastructure providers that process data on our behalf under standard data-protection safeguards: <strong>Supabase</strong> (database and authentication) and <strong>Cloudflare</strong> (hosting and network). If you sign in with Google, Google's own terms and privacy policy apply to that sign-in. The automation engine you connect is yours, and its provider's terms apply to it.</p>
<p>UwUMat9's use of information received from Google APIs adheres to the <a href="https://developers.google.com/terms/api-services-user-data-policy" rel="noopener">Google API Services User Data Policy</a>, including the Limited Use requirements.</p>
<p><strong>Earlier social connections:</strong> until October 23, 2026, UwUMat9 also offered connections to TikTok, YouTube and Meta platforms for a video-clip service. That service has been retired and UwUMat9 no longer connects to those platforms. If you connected one of them before that date, you can revoke our access from the platform's own settings, and write to us to have any credential we still hold deleted.</p>
<p><strong>International transfers:</strong> our infrastructure providers may process data on servers located outside your country. Where that happens, we rely on the providers' standard data-protection safeguards and contractual commitments.</p>

<h2>8. Your Rights</h2>
<p>Depending on your jurisdiction, you may have the right to access, correct, export or delete your personal data, and to object to or restrict certain processing. To exercise any of these rights, contact <a href="mailto:Support@UwUMat9.com">Support@UwUMat9.com</a>. We respond to all legitimate requests within 30 days.</p>

<h2>9. Children's Privacy</h2>
<p>UwUMat9 is not directed to children under 13 (or the minimum age required in your jurisdiction), and we do not knowingly collect data from them. If you believe a child has provided us data, contact us and we will delete it.</p>

<h2>10. Changes to This Policy</h2>
<p>We may update this policy from time to time. Material changes will be announced on this page with an updated "Last updated" date. Continued use of the service after changes means you accept the updated policy.</p>

<h2>11. Contact</h2>
<p>Questions or requests: <a href="mailto:Support@UwUMat9.com">Support@UwUMat9.com</a></p>`

const CONTENT_AR = `<h1>سياسة الخصوصية</h1>
<p>آخر تحديث: 24 أكتوبر 2026 · تاريخ السريان: 23 أكتوبر 2026</p>
<p><em>العربية ترجمة استرشادية، والنسخة الإنجليزية هي المرجع.</em></p>

<h2>1. من نحن</h2>
<p><strong>UwUMat9</strong> طبقة تحكّم في الأتمتة تشغّلها شركة <strong>UwU Technologies LLC</strong>. تربط محرّك الأتمتة الذي تشغّله أنت (مثل نسختك من n8n)، وتثبّت عليه مسارات العمل بطلبك، وتعرض لك حالة تشغيلاتها. للتواصل: <a href="mailto:Support@UwUMat9.com">Support@UwUMat9.com</a>.</p>

<h2>2. البيانات التي نجمعها</h2>
<ul>
  <li><strong>بيانات الحساب:</strong> بريدك الإلكتروني والاسم الذي تعطينا إياه، وإن سجّلت الدخول عبر Google: الاسم والبريد وصورة الملف التي يشاركها Google مع مزوّد المصادقة لدينا.</li>
  <li><strong>بيانات مساحة العمل:</strong> اسم مساحة العمل وأعضاؤها وأدوارهم والدعوات المعلّقة.</li>
  <li><strong>اتصالات المحرّكات:</strong> عنوان كل محرّك تربطه، والاسم الذي تعطيه له، ومفتاح API الذي تدخله. المفتاح يُشفَّر قبل حفظه (البند 5) ولا يُعرض لك مرة أخرى.</li>
  <li><strong>المسارات والتشغيلات:</strong> المسارات التي ثبّتناها لك، ولكل تشغيل على محرّك متصل: اسم المسار وحالته ووقت بدايته ونهايته ورسالة الخطأ التي أبلغ عنها المحرّك إن وُجدت.</li>
  <li><strong>طلبات الخوادم:</strong> ما تخبرنا به حين تطلب خادمًا مُدارًا.</li>
  <li><strong>بيانات الاستخدام:</strong> سجلّات تقنية أساسية (أوقات، استخدام المزايا، تقارير الأخطاء) لضمان موثوقية الخدمة وأمانها.</li>
</ul>
<p><strong>لا</strong> نطلب البيانات التي تعالجها مساراتك ولا نخزّنها. حين نقرأ تشغيلاتك نطلب من محرّكك حالتها وتوقيتها فقط — لا بيانات التنفيذ أبدًا (الطلبات والرسائل والسجلات التي مرّت في التشغيل)، فلا تغادر محرّكك.</p>
<p><strong>ملفات تعريف الارتباط:</strong> نستخدم ملفات ضرورية فقط — جلسة تسجيل الدخول، ومساحة العمل المفتوحة، واختيار اللغة. لا كوكيز إعلانية ولا تتبّع بين المواقع. والخطوط تُقدَّم من نطاقنا نحن.</p>

<h2>3. كيف نستخدم بياناتك</h2>
<ul>
  <li>لتشغيل الخدمة: اختبار اتصالات المحرّكات التي أنشأتها واستخدامها، وقراءة حالة التشغيلات منها، وتثبيت المسارات أو تفعيلها أو إزالتها <strong>فقط حين تطلب ذلك أنت أو عضو في مساحة عملك لديه الصلاحية</strong>.</li>
  <li>لعرض حالة محرّكاتك ومساراتك وتشغيلاتك لك ولمساحة عملك.</li>
  <li>للرد على طلباتك، ومنها طلبات الخوادم المُدارة والمسارات المخصّصة.</li>
  <li>لتأمين الخدمة وإصلاحها وتحسينها.</li>
</ul>
<p><strong>لا نبيع</strong> بياناتك الشخصية، ولا نستخدمها لإعلانات طرف ثالث.</p>

<h2>4. محرّكك ومفتاحه</h2>
<ul>
  <li>مفتاح API للمحرّك يُرسَل فقط إلى العنوان الذي أدخلته لذلك المحرّك، ومن خادمنا فقط — ولا يُرسَل إلى متصفّحك بعد حفظه.</li>
  <li>قبل حفظ عنوان محرّك أو الاتصال به، يتحقّق خادمنا من أنه عنوان عام ويرفض العناوين الخاصة أو الداخلية أو المحلية، ولا يتبع التحويل إلى مضيف آخر.</li>
  <li>إزالة اتصال تحذف مفتاحه، وسجلّ المسارات التي ثبّتناها عبره، وتشغيلاته المزامَنة من UwUMat9 فورًا. ولا يتغيّر شيء على المحرّك نفسه بإزالته.</li>
</ul>

<h2>5. التخزين والأمان</h2>
<ul>
  <li>كل الاتصالات بينك وبين خوادمنا ومحرّكك مشفّرة أثناء النقل (HTTPS/TLS).</li>
  <li>مفاتيح المحرّكات والأسرار الأخرى مشفّرة أثناء التخزين بـ <span class="whitespace-nowrap">AES-256-GCM</span>، ومفتاح التشفير قابل للتدوير.</li>
  <li>سجلّات كل مساحة عمل معزولة على مستوى قاعدة البيانات، وكل فعل يُفحص على الخادم مقابل دور العضو.</li>
  <li>الوصول إلى أنظمة الإنتاج محكوم بمبدأ أقل صلاحية.</li>
</ul>

<h2>6. الاحتفاظ والحذف</h2>
<ul>
  <li>يُحذف مفتاح المحرّك وسجلّات المسارات المثبّتة وتشغيلاته فور إزالة الاتصال.</li>
  <li>بيانات حسابك ومساحة عملك تُحفظ ما دام حسابك نشطًا لتعمل الخدمة.</li>
  <li>يمكنك طلب حذف حسابك وكل بياناته في أي وقت عبر البريد <a href="mailto:Support@UwUMat9.com">Support@UwUMat9.com</a>، وننفّذ الطلب خلال 30 يومًا. راجع أيضًا <a href="/data-deletion">حذف البيانات</a>.</li>
</ul>

<h2>7. الخدمات الخارجية</h2>
<p>يعمل UwUMat9 على مزوّدي بنية تحتية يعالجون البيانات نيابةً عنا بضمانات حماية البيانات المعتادة: <strong>Supabase</strong> (قاعدة البيانات والمصادقة) و<strong>Cloudflare</strong> (الاستضافة والشبكة). وإن سجّلت الدخول عبر Google فشروط Google وسياسة خصوصيته تنطبق على ذلك الدخول. والمحرّك الذي تربطه ملكك، وتنطبق عليه شروط مزوّده.</p>
<p>استخدام UwUMat9 للمعلومات الواردة من واجهات Google يلتزم بـ <a href="https://developers.google.com/terms/api-services-user-data-policy" rel="noopener">سياسة بيانات مستخدمي خدمات Google API</a>، بما في ذلك متطلبات الاستخدام المحدود.</p>
<p><strong>الاتصالات الاجتماعية السابقة:</strong> حتى 23 أكتوبر 2026 كان UwUMat9 يتيح أيضًا ربط TikTok وYouTube ومنصّات Meta لخدمة مقاطع فيديو. تلك الخدمة أُوقفت ولم يعد UwUMat9 يتصل بتلك المنصّات. إن كنت ربطت إحداها قبل ذلك التاريخ، يمكنك إلغاء وصولنا من إعدادات المنصّة نفسها، ومراسلتنا لحذف أي اعتماد ما زلنا نحتفظ به.</p>
<p><strong>نقل البيانات دوليًّا:</strong> قد يعالج مزوّدو البنية التحتية البيانات على خوادم خارج بلدك، وحينها نعتمد على ضماناتهم والتزاماتهم التعاقدية المعتادة لحماية البيانات.</p>

<h2>8. حقوقك</h2>
<p>بحسب ولايتك القضائية، قد يحق لك الاطّلاع على بياناتك الشخصية وتصحيحها وتصديرها وحذفها، والاعتراض على بعض المعالجة أو تقييدها. لممارسة أي من هذه الحقوق تواصل مع <a href="mailto:Support@UwUMat9.com">Support@UwUMat9.com</a>. نستجيب لكل طلب مشروع خلال 30 يومًا.</p>

<h2>9. خصوصية الأطفال</h2>
<p>UwUMat9 غير موجّه للأطفال دون 13 عامًا (أو السن الأدنى المطلوب في ولايتك القضائية)، ولا نجمع بياناتهم عن علم. إن اعتقدت أن طفلًا قدّم لنا بيانات، تواصل معنا وسنحذفها.</p>

<h2>10. تغييرات هذه السياسة</h2>
<p>قد نحدّث هذه السياسة من وقت لآخر. تُعلن التغييرات الجوهرية في هذه الصفحة مع تحديث تاريخ «آخر تحديث». واستمرارك في استخدام الخدمة بعد التغييرات يعني قبولك السياسة المحدّثة.</p>

<h2>11. التواصل</h2>
<p>للأسئلة أو الطلبات: <a href="mailto:Support@UwUMat9.com">Support@UwUMat9.com</a></p>`

export default function PrivacyPage() {
  return (
    <SitePageShell>
      <BilingualProse en={CONTENT_EN} ar={CONTENT_AR} />
    </SitePageShell>
  )
}
