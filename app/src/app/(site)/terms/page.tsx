import type { Metadata } from 'next'

import { sitePageMetadata } from '@/app/_site/metadata'
import { BilingualProse, SitePageShell } from '@/app/_site/SitePageShell'

/**
 * Ported from uwumat9-site/terms.html (install brief D4). On 2026-10-23 the
 * FACTS were updated for the control plane (ADR-061/063, ISSUES `PRD-10`): §2 the
 * service, §3 one phrase, §4 your workflows and data, §5 connected engines,
 * §6 one phrase, §8 one sentence. Every legal clause — liability, termination,
 * survival (section numbers unchanged), governing law — is word for word.
 * Pending the owner's review (OWNER_TASKS). The PATH is registered with
 * third parties and must not change. On 2026-11-18, at the owner's word, §2
 * says the Service publishes and binds publishing to YouTube to YouTube's Terms
 * of Service, as YouTube's API Services policies ask (III.A.1, ISSUES `PRD-24`);
 * `legal-pages.test.tsx` holds it there.
 *
 * §6 ends with where a notice of infringement is sent and what we do with it (ADR-252), held by the same tests.
 */
export const metadata: Metadata = sitePageMetadata('/terms')

const CONTENT_EN = `<header>
    <h1>Terms of Service</h1>
    <p>Last updated: December 31, 2026 · Effective date: October 23, 2026</p>
  </header>

  <section>
    <div>
    <h2>1. Acceptance of These Terms</h2>
    <p>These Terms of Service ("Terms") govern your access to and use of <strong>UwUMat9</strong> ("the Service", "we", "us"). By creating an account or using the Service you agree to these Terms and to our <a href="/privacy">Privacy Policy</a>. If you do not agree, do not use the Service.</p>

    <h2>2. The Service</h2>
    <p>UwUMat9 is an automation control plane operated by UwU Technologies LLC: it connects automation engines you run or rent (such as your own n8n instance), installs, activates or removes workflows on them on your instruction, shows you the status of their runs and, when you connect accounts to publish to, publishes the clips you choose to them. Features marked "Soon" on the site or in the product are not available yet.</p>
    <p><strong>Publishing to YouTube:</strong> UwUMat9 uses YouTube API Services. By publishing to YouTube through UwUMat9, you agree to be bound by the <a href="https://www.youtube.com/t/terms" rel="noopener">YouTube Terms of Service</a>.</p>

    <h2>3. Eligibility &amp; Accounts</h2>
    <ul>
      <li>You must be at least 13 years old (or the minimum legal age in your jurisdiction) and old enough to hold accounts on the services you connect.</li>
      <li>You must provide accurate information and keep your credentials secure. You are responsible for all activity under your account.</li>
    </ul>

    <h2>4. Your Workflows and Data</h2>
    <ul>
      <li>You retain all ownership rights in your engines, your workflows and the data they process.</li>
      <li>You grant us a limited, revocable license to use the access you give us — to install, configure, activate and remove workflows on your engines and to read the status of their runs — solely to operate the Service on your behalf.</li>
      <li>You represent that you have the right to connect each engine and service you connect, and the necessary rights to all data and content your workflows process or send.</li>
    </ul>

    <h2>5. Connected Engines</h2>
    <ul>
      <li>You connect an engine with an address and an API key you provide, and you may remove the connection at any time.</li>
      <li>We act on your engines <strong>only on the instruction of you or a member of your workspace with permission</strong> — an install, an activation, a removal or a sync.</li>
      <li>Your use of each engine and of every service your workflows reach remains subject to that provider's own terms and rules. You are responsible for ensuring your workflows comply with them.</li>
    </ul>

    <h2>6. Acceptable Use</h2>
    <p>You must not use the Service to:</p>
    <ul>
      <li>send, publish or process unlawful, infringing, hateful, or misleading content;</li>
      <li>spam, artificially manipulate engagement, or violate any platform's policies;</li>
      <li>infringe intellectual-property or privacy rights of others;</li>
      <li>probe, disrupt, or reverse-engineer the Service or use it to build a competing dataset.</li>
    </ul>
    <p>We may suspend or terminate accounts that violate these rules.</p>
    <p>If you believe that content stored or processed on our infrastructure infringes your copyright or other rights, write to <a href="mailto:Support@UwUMat9.com">Support@UwUMat9.com</a> and say what the content is and where it appears. We review every formal notice, and remove or stop what is within our control. What is published on YouTube or another platform is handled under that platform's own terms and procedures.</p>

    <h2>7. Intellectual Property</h2>
    <p>The Service — including its software, design and branding — is owned by us and protected by applicable laws. These Terms grant you no rights in the Service other than the limited right to use it.</p>

    <h2>8. Disclaimers</h2>
    <p>The Service is provided <strong>"as is" and "as available"</strong> without warranties of any kind, express or implied. We do not guarantee uninterrupted availability, that any workflow will achieve a particular result, or that your engine or third-party services will be reachable or accept every request.</p>

    <h2>9. Limitation of Liability</h2>
    <p>To the maximum extent permitted by law, we are not liable for indirect, incidental, special or consequential damages, or loss of profits, data or goodwill, arising from your use of the Service. Our total liability for any claim is limited to the amount you paid us for the Service in the 12 months before the claim (or USD 50 if you paid nothing).</p>

    <h2>10. Termination</h2>
    <p>You may stop using the Service and delete your account at any time. We may suspend or terminate the Service or your access to it for breach of these Terms, with notice where reasonably possible. Upon termination, sections that by their nature should survive (4, 7, 8, 9, 12) survive.</p>

    <h2>11. Changes to These Terms</h2>
    <p>We may update these Terms from time to time. Material changes will be announced on this page with an updated date. Continued use after changes take effect constitutes acceptance.</p>

    <h2>12. Governing Law</h2>
    <p>These Terms are governed by the laws of the Arab Republic of Egypt, without regard to conflict-of-law rules. Disputes are subject to the exclusive jurisdiction of the competent courts of Egypt.</p>

    <h2>13. Contact</h2>
    <p>Questions about these Terms: <a href="mailto:Support@UwUMat9.com">Support@UwUMat9.com</a></p>
    </div>
  </section>`

const CONTENT_AR = `<header>
    <h1>الشروط والأحكام</h1>
    <p>آخر تحديث: 31 ديسمبر 2026 · تاريخ السريان: 23 أكتوبر 2026</p>
  </header>

  <section>
    <div>
    <span>العربية — ترجمة استرشادية، والنسخة الإنجليزية هي المرجع</span>

    <h2>1. قبول الشروط</h2>
    <p>باستخدامك <span>UwUMat9</span> («الخدمة») فأنت توافق على هذه الشروط وعلى <a href="/privacy">سياسة الخصوصية</a>. إن لم توافق، لا تستخدم الخدمة.</p>

    <h2>2. وصف الخدمة</h2>
    <p>طبقة تحكّم في الأتمتة تشغّلها شركة UwU Technologies LLC: تربط محرّكات الأتمتة التي تشغّلها أنت أو تستأجرها (مثل نسختك من n8n)، وتثبّت عليها المسارات أو تفعّلها أو تزيلها بأمرك، وتعرض لك حالة تشغيلاتها، وحين تربط حسابات للنشر عليها تنشر عليها المقاطع التي تختارها. ما يحمل شارة «قريبًا» في الموقع أو المنتج غير متاح بعد.</p>
    <p><strong>النشر على YouTube:</strong> يستخدم UwUMat9 «YouTube API Services». وبالنشر على YouTube عبر UwUMat9 توافق على الالتزام بـ<a href="https://www.youtube.com/t/terms" rel="noopener">شروط خدمة YouTube</a>.</p>

    <h2>3. الأهلية والحساب</h2>
    <p>يجب ألا يقل عمرك عن <span>13</span> عامًا (أو السن القانونية في بلدك)، وأن تقدّم بيانات صحيحة وتحافظ على سرية بيانات دخولك؛ أنت مسؤول عن كل نشاط يتم عبر حسابك.</p>

    <h2>4. مساراتك وبياناتك</h2>
    <p>تحتفظ بكامل ملكية محرّكاتك ومساراتك والبيانات التي تعالجها، وتمنحنا ترخيصًا محدودًا قابلًا للإلغاء لاستخدام الوصول الذي تعطينا إياه — لتثبيت المسارات وضبطها وتفعيلها وإزالتها على محرّكاتك وقراءة حالة تشغيلاتها — لتشغيل الخدمة نيابة عنك فقط. وتقرّ بأن لك حق ربط كل محرّك وخدمة تربطها، وبامتلاكك الحقوق اللازمة على كل ما تعالجه مساراتك أو ترسله.</p>

    <h2>5. المحرّكات المتصلة</h2>
    <p>تربط المحرّك بعنوان ومفتاح API تقدّمهما، ويمكنك إزالة الاتصال في أي وقت. نتصرّف على محرّكاتك <strong>بأمرك أو بأمر عضو في مساحة عملك لديه الصلاحية فقط</strong>، ويظل استخدامك لكل محرّك ولكل خدمة تصلها مساراتك خاضعًا لشروط مزوّدها.</p>

    <h2>6. الاستخدام المقبول</h2>
    <p>يُحظر إرسال أو نشر أو معالجة محتوى مخالف للقانون أو منتهك للحقوق أو مضلّل، أو السبام والتلاعب بالتفاعل، أو انتهاك سياسات المنصّات، أو محاولة تعطيل الخدمة أو عكس هندستها. المخالفة قد تؤدي لإيقاف الحساب.</p>
    <p>إذا رأيت أن محتوى مخزَّنًا أو معالَجًا على بنيتنا ينتهك حقوق النشر أو حقوقًا أخرى لك، فراسلنا على <a href="mailto:Support@UwUMat9.com">Support@UwUMat9.com</a> واذكر المحتوى ومكان ظهوره. نراجع كل إخطار رسمي، ونزيل ما يقع ضمن سيطرتنا أو نوقفه. أما ما نُشر على YouTube أو منصة أخرى فتسري عليه شروط تلك المنصة وإجراءاتها.</p>

    <h2>7. إخلاء المسؤولية وحدودها</h2>
    <p>تُقدَّم الخدمة «كما هي» دون ضمانات. وإلى الحد الذي يسمح به القانون، لا نتحمّل مسؤولية الأضرار غير المباشرة، وتنحصر مسؤوليتنا الإجمالية فيما دفعته لنا خلال الاثني عشر شهرًا السابقة للمطالبة.</p>

    <h2>8. القانون الواجب التطبيق</h2>
    <p>تخضع هذه الشروط لقوانين جمهورية مصر العربية، وتختص محاكمها بأي نزاع.</p>

    <h2>9. التواصل</h2>
    <p>لأي سؤال: <a href="mailto:Support@UwUMat9.com">Support@UwUMat9.com</a></p>
    </div>
  </section>`

export default function Page() {
  return (
    <SitePageShell>
      <BilingualProse en={CONTENT_EN} ar={CONTENT_AR} />
    </SitePageShell>
  )
}
