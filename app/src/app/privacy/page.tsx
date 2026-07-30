import type { Metadata } from 'next'

/**
 * Ported from uwumat9-site/privacy.html (install brief D4).
 *
 * The <main> region is reproduced verbatim apart from its class attributes, which
 * named the old static site's stylesheet. This URL is registered with
 * TikTok, Meta and Google as part of app review — the wording must not be
 * edited without re-submitting.
 */
export const metadata: Metadata = { title: "سياسة الخصوصية" }

const CONTENT = `<header>
    <h1>Privacy Policy</h1>
    <p>Last updated: July 14, 2026 · Effective date: July 14, 2026</p>
  </header>

  <section>
    <div lang="en">
    <span>English</span>

    <h2>1. Who We Are</h2>
    <p><strong>UwUMat9</strong> ("we", "us", "our") is a content automation platform that helps creators turn long-form videos into short-form vertical clips and publish them to their own connected social media accounts, including TikTok, YouTube and Instagram. For any privacy question, contact us at <a href="mailto:godinfinity19@gmail.com">godinfinity19@gmail.com</a>.</p>

    <h2>2. Information We Collect</h2>
    <ul>
      <li><strong>Account information:</strong> your email address and basic profile details you provide when creating an account.</li>
      <li><strong>Connected platform data:</strong> when you connect a social account (e.g. TikTok), we receive an OAuth access token, your platform user identifier and basic public profile information (display name, avatar) — only within the scopes you explicitly approve.</li>
      <li><strong>Content you provide:</strong> videos, captions, titles, hashtags and scheduling preferences you create or upload for processing and publishing.</li>
      <li><strong>Usage data:</strong> basic technical logs (timestamps, feature usage, error reports) used to keep the service reliable and secure.</li>
    </ul>
    <p>We do <strong>not</strong> collect or store your social media passwords. Authentication always happens directly on the platform's own login page via OAuth.</p>
    <p><strong>Cookies &amp; similar technologies:</strong> the app uses strictly necessary cookies and local storage for authentication and session management only — no advertising or cross-site tracking cookies. This website loads fonts from Google Fonts, which means your IP address is sent to Google to serve the font files.</p>

    <h2>3. How We Use Your Information</h2>
    <ul>
      <li>To provide the service: process your videos and upload or publish clips to the accounts you connected, <strong>only when you explicitly request or schedule it</strong>.</li>
      <li>To maintain your platform connections (e.g. refreshing OAuth tokens).</li>
      <li>To show you the status and performance of your published content.</li>
      <li>To secure, debug and improve the service.</li>
    </ul>
    <p>We do <strong>not</strong> sell your personal data, and we do not use your data for third-party advertising.</p>

    <h2>4. TikTok Platform Data</h2>
    <p>When you connect your TikTok account, UwUMat9 uses TikTok's official APIs (including the Login Kit and the Content Posting API) with the scopes you approve, such as <span>user.info.basic</span>, <span>video.upload</span> and <span>video.publish</span>. Specifically:</p>
    <ul>
      <li>We access your basic TikTok profile (display name, avatar, open ID) to identify the connected account inside the app.</li>
      <li>We upload or publish video content to your TikTok account <strong>only on your explicit instruction</strong> (a publish action or a schedule you configured).</li>
      <li>Access and refresh tokens are stored <strong>encrypted at rest</strong> and are never shared with third parties.</li>
      <li>We retain TikTok data only as long as your account connection is active. You can disconnect TikTok at any time from within UwUMat9, and you can additionally revoke access from your TikTok app settings (<em>Settings → Security &amp; permissions → Apps and services</em>). Upon disconnection, the associated tokens are deleted.</li>
    </ul>
    <p>Our use of TikTok data complies with the <a href="https://developers.tiktok.com/terms" rel="noopener">TikTok Developer Terms of Service</a>.</p>

    <h2>5. Data Storage &amp; Security</h2>
    <ul>
      <li>All traffic between you, our servers and platform APIs is encrypted in transit (HTTPS/TLS).</li>
      <li>OAuth tokens and other sensitive credentials are encrypted at rest using industry-standard authenticated encryption.</li>
      <li>Access to production systems is restricted on a least-privilege basis.</li>
    </ul>

    <h2>6. Data Retention &amp; Deletion</h2>
    <ul>
      <li>Platform tokens are deleted immediately when you disconnect the corresponding account.</li>
      <li>Your content (clips, captions, schedules) is retained while your account is active so the service can function.</li>
      <li>You may request full deletion of your account and all associated data at any time by emailing <a href="mailto:godinfinity19@gmail.com">godinfinity19@gmail.com</a>. We complete deletion requests within 30 days.</li>
    </ul>

    <h2>7. Third-Party Services</h2>
    <p>UwUMat9 interacts with third-party platforms solely to provide the service you request: TikTok (TikTok Pte. Ltd.), YouTube (Google LLC) and Meta platforms. Your use of those platforms is governed by their own terms and privacy policies. We also use reputable infrastructure providers (hosting, storage, databases) that process data on our behalf under standard data-protection safeguards.</p>
    <p>UwUMat9's use of information received from Google APIs adheres to the <a href="https://developers.google.com/terms/api-services-user-data-policy" rel="noopener">Google API Services User Data Policy</a>, including the Limited Use requirements.</p>
    <p><strong>International transfers:</strong> our infrastructure providers may process data on servers located outside your country. Where that happens, we rely on the providers' standard data-protection safeguards and contractual commitments.</p>

    <h2>8. Your Rights</h2>
    <p>Depending on your jurisdiction, you may have the right to access, correct, export or delete your personal data, and to object to or restrict certain processing. To exercise any of these rights, contact <a href="mailto:godinfinity19@gmail.com">godinfinity19@gmail.com</a>. We respond to all legitimate requests within 30 days.</p>

    <h2>9. Children's Privacy</h2>
    <p>UwUMat9 is not directed to children under 13 (or the minimum age required in your jurisdiction), and we do not knowingly collect data from them. If you believe a child has provided us data, contact us and we will delete it.</p>

    <h2>10. Changes to This Policy</h2>
    <p>We may update this policy from time to time. Material changes will be announced on this page with an updated "Last updated" date. Continued use of the service after changes means you accept the updated policy.</p>

    <h2>11. Contact</h2>
    <p>Questions or requests: <a href="mailto:godinfinity19@gmail.com">godinfinity19@gmail.com</a></p>
    </div>
  </section>

  <section>
    <div lang="ar" dir="rtl">
    <span>العربية — ترجمة استرشادية، والنسخة الإنجليزية هي المرجع</span>

    <h2>١. من نحن</h2>
    <p><strong><span>UwUMat9</span></strong> منصّة أتمتة محتوى تساعد صنّاع المحتوى على تحويل الفيديوهات الطويلة إلى مقاطع قصيرة رأسية ونشرها على حساباتهم المتصلة (<span>TikTok</span> و<span>YouTube</span> و<span>Instagram</span>). للتواصل: <a href="mailto:godinfinity19@gmail.com">godinfinity19@gmail.com</a>.</p>

    <h2>٢. البيانات التي نجمعها</h2>
    <ul>
      <li><strong>بيانات الحساب:</strong> بريدك الإلكتروني وبيانات ملفك الأساسية.</li>
      <li><strong>بيانات المنصّات المتصلة:</strong> عند ربط حساب (مثل <span>TikTok</span>) نستلم رمز وصول <span>OAuth</span> ومعرّفك وبياناتك العامة الأساسية — ضمن الصلاحيات التي توافق عليها صراحة فقط.</li>
      <li><strong>المحتوى الذي تقدّمه:</strong> الفيديوهات والعناوين والكابشن ومواعيد الجدولة.</li>
      <li><strong>بيانات الاستخدام:</strong> سجلّات تقنية أساسية لضمان موثوقية الخدمة وأمانها.</li>
    </ul>
    <p>لا نجمع كلمات مرور حساباتك إطلاقًا — تسجيل الدخول يتم دائمًا على صفحة المنصّة نفسها. ونستخدم ملفات تعريف ارتباط ضرورية فقط (تسجيل الدخول والجلسات) — لا كوكيز إعلانية أو تتبّع.</p>

    <h2>٣. كيف نستخدم بياناتك</h2>
    <p>نستخدم البيانات لتشغيل الخدمة فقط: معالجة فيديوهاتك ونشر المقاطع على حساباتك <strong>بأمر صريح منك</strong>، والحفاظ على اتصال حساباتك، وعرض أداء المحتوى، وتأمين الخدمة وتحسينها. <strong>لا نبيع بياناتك</strong> ولا نستخدمها لإعلانات طرف ثالث.</p>

    <h2>٤. بيانات منصّة <span>TikTok</span></h2>
    <p>عند ربط حسابك نستخدم واجهات <span>TikTok</span> الرسمية بالصلاحيات التي توافق عليها. ننشر على حسابك <strong>بأمرك الصريح فقط</strong>، ورموز الوصول مخزّنة <strong>مشفّرة</strong> ولا تُشارك مع أي طرف ثالث. يمكنك فصل الحساب في أي وقت من داخل التطبيق أو من إعدادات <span>TikTok</span>، وعندها تُحذف الرموز المرتبطة فورًا.</p>

    <h2>٥. التخزين والأمان</h2>
    <p>كل الاتصالات مشفّرة أثناء النقل (<span>HTTPS/TLS</span>)، والرموز الحسّاسة مشفّرة أثناء التخزين، والوصول للأنظمة محكوم بمبدأ أقل صلاحية.</p>

    <h2>٦. الاحتفاظ والحذف</h2>
    <p>تُحذف رموز المنصّات فور فصل الحساب. ويمكنك طلب حذف حسابك وكل بياناتك نهائيًا عبر البريد <a href="mailto:godinfinity19@gmail.com">godinfinity19@gmail.com</a> — ننفّذ الطلب خلال <span>30</span> يومًا.</p>

    <h2>٧. حقوقك</h2>
    <p>لك حق الاطّلاع على بياناتك وتصحيحها وتصديرها وحذفها. تواصل معنا وسنستجيب خلال <span>30</span> يومًا.</p>

    <h2>٨. التواصل</h2>
    <p>لأي سؤال: <a href="mailto:godinfinity19@gmail.com">godinfinity19@gmail.com</a></p>
    </div>
  </section>`

export default function Page() {
  return (
    <main className="mx-auto w-full max-w-prose px-5 py-16">
      <div className="legal-prose" dangerouslySetInnerHTML={{ __html: CONTENT }} />
    </main>
  )
}
