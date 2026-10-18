import type { Metadata } from 'next'

import { BilingualProse, SitePageShell } from '@/app/_site/SitePageShell'

export const metadata: Metadata = { title: 'Acceptable Use Policy — UwUMat9' }

const CONTENT_EN = `<header>
  <h1>Acceptable Use Policy</h1>
  <p>The rules governing how you use the <span>UwUMat9</span> platform · Last updated: July 2026</p>
</header>

<section>
  <div>
  <p>
    This Acceptable Use Policy defines what is permitted and what is prohibited when using <span>UwUMat9</span>.
    Our goal is straightforward: keep the platform safe and reliable for creators and teams, and protect the standing
    of your connected social accounts. By using the Service, you agree to this policy, which forms an integral part of our
    <a href="/terms">Terms of Service</a> and should be read alongside our <a href="/privacy">Privacy Policy</a>.
  </p>

  <h2>1. Prohibited Uses</h2>
  <p>
    You agree not to use <span>UwUMat9</span> — directly or indirectly — for any of the following activities:
  </p>

  <h3>1.1 Unlawful or Harmful Content</h3>
  <ul>
    <li>Publishing or processing content that violates applicable laws or incites violence, terrorism, or criminal activity.</li>
    <li>Content that promotes hatred or discrimination based on race, religion, gender, nationality, or any protected class.</li>
    <li>Explicit, exploitative, or harmful content involving minors in any form.</li>
    <li>Materially deceptive or fraudulent content designed to harm or mislead others.</li>
  </ul>

  <h3>1.2 Spam &amp; Engagement Manipulation</h3>
  <ul>
    <li>Excessive or repetitive automated posting intended to flood platforms or users (<span>spam</span>).</li>
    <li>Manipulating engagement metrics through fake interactions, purchased followers, or artificially inflated views.</li>
    <li>Creating fake or duplicate accounts to circumvent platform rate limits or policies.</li>
  </ul>

  <h3>1.3 Violating Third-Party Platform Policies</h3>
  <ul>
    <li>Breaching the terms or community guidelines of destination platforms including <span>TikTok</span>, <span>YouTube</span>, <span>Instagram</span>, <span>Facebook</span>, and <span>Snapchat</span>.</li>
    <li>Using the Service to bypass restrictions or bans imposed on your account by those platforms.</li>
  </ul>

  <h3>1.4 Intellectual Property &amp; Privacy Infringement</h3>
  <ul>
    <li>Processing or republishing copyrighted material without holding the necessary rights or licenses.</li>
    <li>Violating individual privacy or publishing personal data without consent.</li>
    <li>Impersonating another person or organization, or falsely implying affiliation or sponsorship.</li>
  </ul>

  <h3>1.5 Service or API Abuse</h3>
  <ul>
    <li>Attempting to breach, probe, or gain unauthorized access to our systems or other users’ workspaces.</li>
    <li>Abusing our <span>API</span>, exceeding allocated quotas, or attempting to bypass rate limits.</li>
    <li>Injecting malware, disrupting the Service, or engaging in conduct aimed at harming our infrastructure or users.</li>
    <li>Automated data extraction (<span>scraping</span>) or reselling the Service without prior written authorization.</li>
  </ul>

  <h2>2. User Responsibility</h2>
  <p>
    You are solely responsible for all content you process or publish through the platform and for all accounts you connect via
    official <span>OAuth</span> flows. This includes ensuring you hold the necessary rights to the content and that everything you publish
    complies with applicable laws and destination platform policies. While your connected account tokens are stored encrypted at rest,
    you remain responsible for your use of the Service and its outcomes.
  </p>

  <h2>3. Suspension &amp; Termination</h2>
  <p>
    Where we have a reasonable basis to suspect a violation of this policy, we reserve the right to take proportionate action, which may include:
  </p>
  <ul>
    <li>Notifying you and requesting remediation within a specified timeframe.</li>
    <li>Temporarily suspending access to specific features or your entire workspace.</li>
    <li>Permanently terminating accounts involved in severe or repeated violations.</li>
    <li>Cooperating with competent authorities where required by law.</li>
  </ul>
  <p>
    We always aim for proportionate and transparent enforcement, while keeping platform security and user protection our top priority.
  </p>

  <h2>4. Relationship to Other Documents</h2>
  <p>
    This policy supplements both our <a href="/terms">Terms of Service</a> and <a href="/privacy">Privacy Policy</a>.
    In the event of a conflict, the Terms of Service govern unless explicitly stated otherwise. We may update this policy from time to time
    to reflect product evolution and legal requirements, and will post material changes on this page with an updated revision date.
  </p>

  <h2>5. Reporting &amp; Contact</h2>
  <p>
    If you notice any use that violates this policy, or if you have questions about permitted workflows, contact us at
    <a href="mailto:Support@UwUMat9.com">Support@UwUMat9.com</a>.
  </p>
  </div>
</section>

<section>
  <div>
    <h2>Have a Question About Permitted Use?</h2>
    <p>Review our Terms of Service and Privacy Policy, or reach out to our team directly for clarification.</p>
    <div>
      <a href="/terms">Terms of Service</a>
      <a href="/contact">Contact Us</a>
    </div>
  </div>
</section>`

const CONTENT_AR = `<header>
  <h1>سياسة الاستخدام المقبول</h1>
  <p>القواعد التي تحكم كيفية استخدامك لمنصّة <span>UwUMat9</span> · آخر تحديث: يوليو 2026</p>
</header>

<section>
  <div>
  <p>
    تحدّد سياسة الاستخدام المقبول هذه (<span>Acceptable Use Policy</span>) ما يُسمح به وما يُمنع
    عند استخدامك لمنصّة <span>UwUMat9</span>. الهدف بسيط: أن تبقى المنصّة مساحة آمنة وموثوقة
    للمبدعين، وأن نحمي حساباتك المربوطة وسمعتها على المنصّات الاجتماعية. باستخدامك للخدمة فإنك توافق على هذه السياسة،
    وهي جزء لا يتجزأ من <a href="/terms">شروط الخدمة</a>، وتُقرأ جنبًا إلى جنب مع
    <a href="/privacy">سياسة الخصوصية</a>.
  </p>

  <h2>1. الاستخدامات الممنوعة</h2>
  <p>
    أنت توافق على عدم استخدام <span>UwUMat9</span> — بشكل مباشر أو غير مباشر — في أيٍّ من الأنشطة التالية:
  </p>

  <h3>1.1 المحتوى غير القانوني أو الضار</h3>
  <ul>
    <li>نشر أو معالجة محتوى مخالف للقوانين المعمول بها، أو يحرّض على العنف أو الإرهاب أو الأنشطة الإجرامية.</li>
    <li>محتوى يحضّ على الكراهية أو التمييز على أساس العِرق أو الدين أو الجنس أو الجنسية أو أي فئة محمية.</li>
    <li>محتوى إباحي، أو استغلالي، أو يعرّض القُصّر للأذى بأي شكل من الأشكال.</li>
    <li>محتوى مضلِّل أو خادع بشكل جوهري، بما في ذلك المعلومات الزائفة المصمَّمة للإضرار بالآخرين.</li>
  </ul>

  <h3>1.2 السبام والتلاعب بالتفاعل</h3>
  <ul>
    <li>النشر الآلي المفرط أو المتكرر بهدف إغراق المنصّات أو المستخدمين (<span>spam</span>).</li>
    <li>التلاعب بمقاييس التفاعل عبر التفاعلات المزيّفة، أو المتابعات المشتراة، أو المشاهدات المضخَّمة صناعيًّا.</li>
    <li>إنشاء حسابات وهمية أو متعددة بهدف الالتفاف على حدود المنصّات أو سياساتها.</li>
  </ul>

  <h3>1.3 انتهاك سياسات المنصّات الخارجية</h3>
  <ul>
    <li>مخالفة شروط وسياسات المنصّات التي تنشر إليها، بما فيها <span>TikTok</span> و<span>YouTube</span> و<span>Instagram</span>.</li>
    <li>استخدام المنصّة للالتفاف على قيود أو حظر مفروض من تلك المنصّات على حسابك.</li>
  </ul>

  <h3>1.4 انتهاك حقوق الملكية أو الخصوصية</h3>
  <ul>
    <li>معالجة أو إعادة نشر محتوى محميّ بحقوق ملكية فكرية دون امتلاكك للحقوق أو الترخيص اللازم.</li>
    <li>انتهاك خصوصية الأفراد، أو نشر بياناتهم الشخصية دون موافقتهم.</li>
    <li>انتحال هوية شخص أو جهة أخرى، أو الإيحاء الكاذب بارتباط أو رعاية غير حقيقيَّين.</li>
  </ul>

  <h3>1.5 إساءة استخدام الخدمة أو الـ API</h3>
  <ul>
    <li>محاولة اختراق الخدمة أو الوصول غير المصرَّح به إلى أنظمتنا أو حسابات المستخدمين الآخرين.</li>
    <li>إساءة استخدام واجهات البرمجة (<span>API</span>) أو تجاوز الحدود المخصَّصة أو محاولة الالتفاف عليها.</li>
    <li>حَقن برمجيات خبيثة، أو تعطيل الخدمة، أو أي سلوك يهدف للإضرار ببنيتنا التحتية أو بالمستخدمين.</li>
    <li>استخراج البيانات آليًّا (<span>scraping</span>) أو إعادة بيع الخدمة دون إذن كتابي منّا.</li>
  </ul>

  <h2>2. مسؤولية المستخدم</h2>
  <p>
    أنت وحدك المسؤول عن كل محتوى تعالجه أو تنشره عبر المنصّة، وعن جميع الحسابات التي تربطها عبر
    تسجيل الدخول الرسمي (<span>OAuth</span>). يشمل ذلك التأكد من امتلاكك للحقوق اللازمة على المحتوى،
    والتزام كل ما تنشره بقوانين بلدك وبسياسات المنصّات المستهدَفة. الرموز المرتبطة بحساباتك تُخزَّن مشفَّرة،
    لكنّك تبقى مسؤولًا عن استخدامك للخدمة ونتائج ذلك الاستخدام.
  </p>

  <h2>3. حقّنا في التعليق والإنهاء</h2>
  <p>
    نحتفظ بحقّنا — عند اشتباه معقول بمخالفة هذه السياسة — في اتخاذ إجراءات تتناسب مع طبيعة المخالفة، وقد تشمل:
  </p>
  <ul>
    <li>تنبيهك وطلب تصحيح المخالفة خلال مهلة محددة.</li>
    <li>تعليق الوصول إلى ميزات معيّنة أو إلى الحساب بأكمله بشكل مؤقّت.</li>
    <li>إنهاء الحساب نهائيًّا في حالات المخالفات الجسيمة أو المتكررة.</li>
    <li>التعاون مع الجهات المختصّة عند وجود التزام قانوني يقتضي ذلك.</li>
  </ul>
  <p>
    نسعى دائمًا لأن تكون إجراءاتنا متناسبة وشفّافة قدر الإمكان، لكنّ حماية المنصّة والمستخدمين الآخرين تبقى أولوية.
  </p>

  <h2>4. العلاقة بالوثائق الأخرى</h2>
  <p>
    تُكمّل هذه السياسة كلًّا من <a href="/terms">شروط الخدمة</a> و<a href="/privacy">سياسة الخصوصية</a>؛
    وفي حال وجود تعارض، تُطبَّق شروط الخدمة كإطار عام ما لم يُنصّ على خلاف ذلك. قد نُحدِّث هذه السياسة من وقت لآخر
    لتواكب تطوّر المنصّة والتشريعات، وسننشر أي تعديلات جوهرية على هذه الصفحة مع تحديث تاريخ آخر مراجعة أعلاه.
  </p>

  <h2>5. الإبلاغ والتواصل</h2>
  <p>
    إذا لاحظت أي استخدام مخالف لهذه السياسة، أو كان لديك سؤال حولها، فيسعدنا تواصلك معنا عبر البريد:
    <a href="mailto:Support@UwUMat9.com">Support@UwUMat9.com</a>.
  </p>
  </div>
</section>

<section>
  <div>
    <h2>لديك سؤال حول الاستخدام المسموح؟</h2>
    <p>راجع شروط الخدمة وسياسة الخصوصية، أو تواصل معنا مباشرة وسنوضّح لك كل ما تحتاجه.</p>
    <div>
      <a href="/terms">شروط الخدمة</a>
      <a href="/contact">تواصل معنا</a>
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
