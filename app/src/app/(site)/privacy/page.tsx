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
 * PATH must not change. The clip factory's integrations were retired (section
 * 8 says so in plain words); publishing to Facebook and Instagram came back
 * with ADR-108 and is section 5 (ISSUES `PRD-24`, 2026-11-14), pending the
 * owner's reading like the rest.
 */
export const metadata: Metadata = sitePageMetadata('/privacy')

const CONTENT_EN = `<h1>Privacy Policy</h1>
<p>Last updated: November 14, 2026 · Effective date: October 23, 2026</p>

<h2>1. Who We Are</h2>
<p><strong>UwUMat9</strong> ("we", "us", "our") is an automation control plane operated by <strong>UwU Technologies LLC</strong>. It connects the automation engine you run (such as your own n8n instance), installs workflows on it at your request, shows you the status of the runs and, when you connect a Facebook Page, publishes the clips you choose to it and to the Instagram account linked to it. For any privacy question, contact us at <a href="mailto:Support@UwUMat9.com">Support@UwUMat9.com</a>.</p>

<h2>2. Information We Collect</h2>
<ul>
  <li><strong>Account information:</strong> your email address, the name you give us, and — if you sign in with Google — the name, email address and profile picture Google shares with our authentication provider.</li>
  <li><strong>Workspace information:</strong> your workspace's name, its members, their roles and pending invitations.</li>
  <li><strong>Engine connections:</strong> the address of each engine you connect, the label you give it, and the API key you enter for it. The key is encrypted before it is stored (section 6) and is never shown back to you.</li>
  <li><strong>Workflows and runs:</strong> which workflows we installed for you, and for each run on a connected engine its workflow name, status, start and end times, and the error message the engine reported, if any.</li>
  <li><strong>Publishing accounts:</strong> when you connect a Facebook Page, its id and name, the id and username of the Instagram professional account linked to it, who connected it and when, and the Page's access token. The token is encrypted before it is stored (section 6) and is sent only to Meta. We never store your own Facebook sign-in: if you manage several Pages, it is kept encrypted in your browser for at most ten minutes while you choose one.</li>
  <li><strong>Publications:</strong> for each clip you publish, which clip went to which account, its status, the post's id and link on Facebook or Instagram, the words you sent with it, and who published it and when. We do not keep the video.</li>
  <li><strong>Server requests:</strong> what you tell us when you ask for a managed server.</li>
  <li><strong>Usage data:</strong> basic technical logs (timestamps, feature usage, error reports) used to keep the service reliable and secure.</li>
</ul>
<p>We do <strong>not</strong> request or store the data your workflows process. When we read your runs, we ask your engine for their status and timing only — never for the execution data (the orders, messages and records that passed through a run), so it never leaves your engine. The one exception is a clip you choose to publish: when you press <strong>Publish</strong>, it passes through our server from your engine to Meta, and we keep no copy.</p>
<p><strong>Cookies &amp; similar technologies:</strong> the app uses strictly necessary cookies only — your sign-in session, the workspace you have open, and your language choice. There are no advertising or cross-site tracking cookies. Fonts are served from our own domain.</p>

<h2>3. How We Use Your Information</h2>
<ul>
  <li>To provide the service: test and use the engine connections you created, read run status from them, and install, activate or remove workflows <strong>only when you or a member of your workspace with permission asks for it</strong>.</li>
  <li>To publish a clip to the Facebook Page or Instagram account you choose, <strong>only when you or a member of your workspace with permission presses Publish</strong>, and to show where each clip was published.</li>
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

<h2>5. Publishing to Facebook and Instagram</h2>
<ul>
  <li>An owner or admin connects a Facebook Page on the <em>Publishing</em> page with <strong>Connect Facebook and Instagram</strong>. Meta shows you what UwUMat9 Publishing asks for before you agree. We use it only to list the Pages you manage, to publish the clips you choose, and to read back each post's status and link. We do not read your posts, your followers or your messages.</li>
  <li>When you publish, the video and the words you wrote go from your engine, through our server, to Meta. Meta's own terms and privacy policy apply to what is published there.</li>
  <li>A Page's access token is sent only to Meta, and only from our server. It never reaches your browser.</li>
  <li><strong>Disconnect</strong> on the <em>Publishing</em> page deletes at once the Page's token, the Instagram account connected through it, and the record of what was published to them. Posts already published stay on Facebook and Instagram until you delete them there.</li>
  <li>Removing UwUMat9 Publishing in your Facebook settings stops our access at once, but Facebook does not tell us. To delete what we keep, use <strong>Disconnect</strong> or write to us.</li>
</ul>

<h2>6. Data Storage &amp; Security</h2>
<ul>
  <li>All traffic between you, our servers and your engine is encrypted in transit (HTTPS/TLS).</li>
  <li>Engine API keys, Page access tokens and other secrets are encrypted at rest with <span class="whitespace-nowrap">AES-256-GCM</span>; the encryption key can be rotated.</li>
  <li>Each workspace's records are isolated at the database level, and every action is checked against the member's role on the server.</li>
  <li>Access to production systems is restricted on a least-privilege basis.</li>
</ul>

<h2>7. Data Retention &amp; Deletion</h2>
<ul>
  <li>An engine's key, installed-workflow records and runs are deleted immediately when you remove the connection.</li>
  <li>A Facebook Page's token, the Instagram account connected through it and the record of what was published to them are deleted immediately when you disconnect the Page.</li>
  <li>Your account and workspace information is retained while your account is active so the service can function.</li>
  <li>You may request full deletion of your account and all associated data at any time by emailing <a href="mailto:Support@UwUMat9.com">Support@UwUMat9.com</a>. We complete deletion requests within 30 days. See also <a href="/data-deletion">Data Deletion</a>.</li>
</ul>

<h2>8. Third-Party Services</h2>
<p>UwUMat9 runs on infrastructure providers that process data on our behalf under standard data-protection safeguards: <strong>Supabase</strong> (database and authentication) and <strong>Cloudflare</strong> (hosting and network). If you sign in with Google, Google's own terms and privacy policy apply to that sign-in. The automation engine you connect is yours, and its provider's terms apply to it.</p>
<p>UwUMat9's use of information received from Google APIs adheres to the <a href="https://developers.google.com/terms/api-services-user-data-policy" rel="noopener">Google API Services User Data Policy</a>, including the Limited Use requirements.</p>
<p><strong>Meta:</strong> when you publish, the clip and its words go to Meta (Facebook and Instagram), whose terms and privacy policy apply to what is published (section 5). UwUMat9 does not connect to TikTok or YouTube today.</p>
<p><strong>Earlier social connections:</strong> until October 23, 2026, UwUMat9 offered connections to TikTok, YouTube and Meta platforms for an earlier video-clip service, which has been retired. If you connected one of them before that date, you can revoke that access from the platform's own settings, and write to us to have any credential we still hold deleted.</p>
<p><strong>International transfers:</strong> our infrastructure providers may process data on servers located outside your country. Where that happens, we rely on the providers' standard data-protection safeguards and contractual commitments.</p>

<h2>9. Your Rights</h2>
<p>Depending on your jurisdiction, you may have the right to access, correct, export or delete your personal data, and to object to or restrict certain processing. To exercise any of these rights, contact <a href="mailto:Support@UwUMat9.com">Support@UwUMat9.com</a>. We respond to all legitimate requests within 30 days.</p>

<h2>10. Children's Privacy</h2>
<p>UwUMat9 is not directed to children under 13 (or the minimum age required in your jurisdiction), and we do not knowingly collect data from them. If you believe a child has provided us data, contact us and we will delete it.</p>

<h2>11. Changes to This Policy</h2>
<p>We may update this policy from time to time. Material changes will be announced on this page with an updated "Last updated" date. Continued use of the service after changes means you accept the updated policy.</p>

<h2>12. Contact</h2>
<p>Questions or requests: <a href="mailto:Support@UwUMat9.com">Support@UwUMat9.com</a></p>`

const CONTENT_AR = `<h1>سياسة الخصوصية</h1>
<p>آخر تحديث: 14 نوفمبر 2026 · تاريخ السريان: 23 أكتوبر 2026</p>
<p><em>العربية ترجمة استرشادية، والنسخة الإنجليزية هي المرجع.</em></p>

<h2>1. من نحن</h2>
<p><strong>UwUMat9</strong> طبقة تحكّم في الأتمتة تشغّلها شركة <strong>UwU Technologies LLC</strong>. تربط محرّك الأتمتة الذي تشغّله أنت (مثل نسختك من n8n)، وتثبّت عليه مسارات العمل بطلبك، وتعرض لك حالة تشغيلاتها، وحين تربط صفحة Facebook تنشر عليها المقاطع التي تختارها، وعلى حساب Instagram المرتبط بها. للتواصل: <a href="mailto:Support@UwUMat9.com">Support@UwUMat9.com</a>.</p>

<h2>2. البيانات التي نجمعها</h2>
<ul>
  <li><strong>بيانات الحساب:</strong> بريدك الإلكتروني والاسم الذي تعطينا إياه، وإن سجّلت الدخول عبر Google: الاسم والبريد وصورة الملف التي يشاركها Google مع مزوّد المصادقة لدينا.</li>
  <li><strong>بيانات مساحة العمل:</strong> اسم مساحة العمل وأعضاؤها وأدوارهم والدعوات المعلّقة.</li>
  <li><strong>اتصالات المحرّكات:</strong> عنوان كل محرّك تربطه، والاسم الذي تعطيه له، ومفتاح API الذي تدخله. المفتاح يُشفَّر قبل حفظه (البند 6) ولا يُعرض لك مرة أخرى.</li>
  <li><strong>المسارات والتشغيلات:</strong> المسارات التي ثبّتناها لك، ولكل تشغيل على محرّك متصل: اسم المسار وحالته ووقت بدايته ونهايته ورسالة الخطأ التي أبلغ عنها المحرّك إن وُجدت.</li>
  <li><strong>حسابات النشر:</strong> حين تربط صفحة Facebook نحفظ رقمها واسمها، ورقم حساب Instagram الاحترافي المرتبط بها واسم المستخدم فيه، ومن ربطها ومتى، ورمز الوصول الخاص بالصفحة. الرمز يُشفَّر قبل حفظه (البند 6) ولا يُرسَل إلا إلى Meta. ولا نحفظ تسجيل دخولك أنت إلى Facebook أبدًا: إن كنت تدير أكثر من صفحة، يبقى مشفّرًا في متصفّحك عشر دقائق على الأكثر حتى تختار واحدة.</li>
  <li><strong>المنشورات:</strong> لكل مقطع تنشره: أيّ مقطع ذهب إلى أيّ حساب، وحالته، ورقم المنشور ورابطه على Facebook أو Instagram، والنص الذي أرسلته معه، ومن نشره ومتى. ولا نحتفظ بالفيديو.</li>
  <li><strong>طلبات الخوادم:</strong> ما تخبرنا به حين تطلب خادمًا مُدارًا.</li>
  <li><strong>بيانات الاستخدام:</strong> سجلّات تقنية أساسية (أوقات، استخدام المزايا، تقارير الأخطاء) لضمان موثوقية الخدمة وأمانها.</li>
</ul>
<p><strong>لا</strong> نطلب البيانات التي تعالجها مساراتك ولا نخزّنها. حين نقرأ تشغيلاتك نطلب من محرّكك حالتها وتوقيتها فقط — لا بيانات التنفيذ أبدًا (الطلبات والرسائل والسجلات التي مرّت في التشغيل)، فلا تغادر محرّكك. والاستثناء الوحيد مقطع تختار نشره: حين تضغط <strong>«انشر»</strong> يمرّ عبر خادمنا من محرّكك إلى Meta، ولا نحتفظ بنسخة منه.</p>
<p><strong>ملفات تعريف الارتباط:</strong> نستخدم ملفات ضرورية فقط — جلسة تسجيل الدخول، ومساحة العمل المفتوحة، واختيار اللغة. لا كوكيز إعلانية ولا تتبّع بين المواقع. والخطوط تُقدَّم من نطاقنا نحن.</p>

<h2>3. كيف نستخدم بياناتك</h2>
<ul>
  <li>لتشغيل الخدمة: اختبار اتصالات المحرّكات التي أنشأتها واستخدامها، وقراءة حالة التشغيلات منها، وتثبيت المسارات أو تفعيلها أو إزالتها <strong>فقط حين تطلب ذلك أنت أو عضو في مساحة عملك لديه الصلاحية</strong>.</li>
  <li>لنشر مقطع على صفحة Facebook أو حساب Instagram الذي تختاره، <strong>فقط حين تضغط «انشر» أنت أو عضو في مساحة عملك لديه الصلاحية</strong>، ولعرض أين نُشر كل مقطع.</li>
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

<h2>5. النشر على Facebook وInstagram</h2>
<ul>
  <li>يربط المالك أو المدير صفحة Facebook من صفحة <em>النشر</em> بزر <strong>«اربط Facebook وInstagram»</strong>. ويعرض لك Meta ما يطلبه «UwUMat9 Publishing» قبل أن توافق. ونستخدم ذلك فقط لعرض الصفحات التي تديرها، ونشر المقاطع التي تختارها، وقراءة حالة كل منشور ورابطه. لا نقرأ منشوراتك ولا متابعيك ولا رسائلك.</li>
  <li>حين تنشر، يذهب الفيديو والنص الذي كتبته من محرّكك عبر خادمنا إلى Meta، وتنطبق شروط Meta وسياسة خصوصيتها على ما يُنشر هناك.</li>
  <li>رمز الوصول الخاص بالصفحة لا يُرسَل إلا إلى Meta، ومن خادمنا فقط، ولا يصل إلى متصفّحك أبدًا.</li>
  <li>زر <strong>«افصل»</strong> في صفحة <em>النشر</em> يحذف فورًا رمز الصفحة، وحساب Instagram المربوط عبرها، وسجلّ ما نُشر عليهما. أما ما نُشر فعلًا فيبقى على Facebook وInstagram حتى تحذفه هناك.</li>
  <li>إزالة «UwUMat9 Publishing» من إعدادات Facebook توقف وصولنا فورًا، لكن Facebook لا يُبلغنا بذلك. ولحذف ما نحتفظ به استخدم <strong>«افصل»</strong> أو راسلنا.</li>
</ul>

<h2>6. التخزين والأمان</h2>
<ul>
  <li>كل الاتصالات بينك وبين خوادمنا ومحرّكك مشفّرة أثناء النقل (HTTPS/TLS).</li>
  <li>مفاتيح المحرّكات ورموز وصول الصفحات والأسرار الأخرى مشفّرة أثناء التخزين بـ <span class="whitespace-nowrap">AES-256-GCM</span>، ومفتاح التشفير قابل للتدوير.</li>
  <li>سجلّات كل مساحة عمل معزولة على مستوى قاعدة البيانات، وكل فعل يُفحص على الخادم مقابل دور العضو.</li>
  <li>الوصول إلى أنظمة الإنتاج محكوم بمبدأ أقل صلاحية.</li>
</ul>

<h2>7. الاحتفاظ والحذف</h2>
<ul>
  <li>يُحذف مفتاح المحرّك وسجلّات المسارات المثبّتة وتشغيلاته فور إزالة الاتصال.</li>
  <li>يُحذف رمز صفحة Facebook، وحساب Instagram المربوط عبرها، وسجلّ ما نُشر عليهما فور فصل الصفحة.</li>
  <li>بيانات حسابك ومساحة عملك تُحفظ ما دام حسابك نشطًا لتعمل الخدمة.</li>
  <li>يمكنك طلب حذف حسابك وكل بياناته في أي وقت عبر البريد <a href="mailto:Support@UwUMat9.com">Support@UwUMat9.com</a>، وننفّذ الطلب خلال 30 يومًا. راجع أيضًا <a href="/data-deletion">حذف البيانات</a>.</li>
</ul>

<h2>8. الخدمات الخارجية</h2>
<p>يعمل UwUMat9 على مزوّدي بنية تحتية يعالجون البيانات نيابةً عنا بضمانات حماية البيانات المعتادة: <strong>Supabase</strong> (قاعدة البيانات والمصادقة) و<strong>Cloudflare</strong> (الاستضافة والشبكة). وإن سجّلت الدخول عبر Google فشروط Google وسياسة خصوصيته تنطبق على ذلك الدخول. والمحرّك الذي تربطه ملكك، وتنطبق عليه شروط مزوّده.</p>
<p>استخدام UwUMat9 للمعلومات الواردة من واجهات Google يلتزم بـ <a href="https://developers.google.com/terms/api-services-user-data-policy" rel="noopener">سياسة بيانات مستخدمي خدمات Google API</a>، بما في ذلك متطلبات الاستخدام المحدود.</p>
<p><strong>Meta:</strong> حين تنشر يذهب المقطع ونصه إلى Meta (Facebook وInstagram)، وتنطبق شروطها وسياسة خصوصيتها على ما يُنشر (البند 5). ولا يتصل UwUMat9 اليوم بـ TikTok ولا YouTube.</p>
<p><strong>الاتصالات الاجتماعية السابقة:</strong> حتى 23 أكتوبر 2026 كان UwUMat9 يتيح ربط TikTok وYouTube ومنصّات Meta لخدمة مقاطع فيديو سابقة، وقد أُوقفت تلك الخدمة. إن كنت ربطت إحداها قبل ذلك التاريخ، يمكنك إلغاء ذلك الوصول من إعدادات المنصّة نفسها، ومراسلتنا لحذف أي اعتماد ما زلنا نحتفظ به.</p>
<p><strong>نقل البيانات دوليًّا:</strong> قد يعالج مزوّدو البنية التحتية البيانات على خوادم خارج بلدك، وحينها نعتمد على ضماناتهم والتزاماتهم التعاقدية المعتادة لحماية البيانات.</p>

<h2>9. حقوقك</h2>
<p>بحسب ولايتك القضائية، قد يحق لك الاطّلاع على بياناتك الشخصية وتصحيحها وتصديرها وحذفها، والاعتراض على بعض المعالجة أو تقييدها. لممارسة أي من هذه الحقوق تواصل مع <a href="mailto:Support@UwUMat9.com">Support@UwUMat9.com</a>. نستجيب لكل طلب مشروع خلال 30 يومًا.</p>

<h2>10. خصوصية الأطفال</h2>
<p>UwUMat9 غير موجّه للأطفال دون 13 عامًا (أو السن الأدنى المطلوب في ولايتك القضائية)، ولا نجمع بياناتهم عن علم. إن اعتقدت أن طفلًا قدّم لنا بيانات، تواصل معنا وسنحذفها.</p>

<h2>11. تغييرات هذه السياسة</h2>
<p>قد نحدّث هذه السياسة من وقت لآخر. تُعلن التغييرات الجوهرية في هذه الصفحة مع تحديث تاريخ «آخر تحديث». واستمرارك في استخدام الخدمة بعد التغييرات يعني قبولك السياسة المحدّثة.</p>

<h2>12. التواصل</h2>
<p>للأسئلة أو الطلبات: <a href="mailto:Support@UwUMat9.com">Support@UwUMat9.com</a></p>`

export default function PrivacyPage() {
  return (
    <SitePageShell>
      <BilingualProse en={CONTENT_EN} ar={CONTENT_AR} />
    </SitePageShell>
  )
}
