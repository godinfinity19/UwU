import type { Metadata } from 'next'

/**
 * The Data Deletion Instructions URL required by Meta for advanced permissions,
 * and the page the callback's `url` points a person at afterwards.
 *
 * Bilingual and in the same `.legal-prose` shape as /privacy and /terms, because
 * a reviewer opening it should recognise it as part of the same document set.
 *
 * ⚠️ This URL gets registered in the Meta app console. Editing the WORDING is
 * fine; changing the PATH means re-submitting.
 */
export const metadata: Metadata = {
  title: 'حذف البيانات — Data Deletion',
  description:
    'كيف تطلب حذف بياناتك من UwUMat9، وما الذي يُحذف بالضبط عند إزالة التطبيق من حسابك.',
}

const CONTENT = `<header>
    <h1>Data Deletion</h1>
    <p>Last updated: August 1, 2026</p>
  </header>

  <section>
    <div lang="en">
    <span>English</span>

    <h2>1. Removing the app from Facebook or Instagram</h2>
    <p>Open <em>Facebook → Settings &amp; privacy → Settings → Apps and websites</em>, find <strong>UwUMat9</strong> and choose <strong>Remove</strong>. Facebook notifies us automatically and we delete the credentials your authorization created — no email, no waiting.</p>
    <p>You can do the same from inside UwUMat9 at any time: <em>Connections → the platform card → Disconnect</em>. Both routes delete the same things.</p>

    <h2>2. What is deleted automatically</h2>
    <ul>
      <li>The Facebook <strong>Page access token</strong> and Page identifier.</li>
      <li>The linked <strong>Instagram business account id</strong> and the token used to publish to it.</li>
      <li>Any half-finished sign-in still held while a Page was being chosen.</li>
    </ul>
    <p>We never store your Facebook or Instagram password, profile, friends, messages or email. Authentication happens on Meta's own login page; all we ever hold is the token you approved.</p>

    <h2>3. What is NOT deleted, and why</h2>
    <p>Your <strong>own content</strong> — the videos you uploaded, the clips the studio produced, your captions, schedules and settings — stays in your workspace. Removing an app authorization is a request to end our access to your Meta account, not a request to destroy work you created. Nothing in your workspace is published anywhere after the tokens are gone; publishing simply stops.</p>
    <p>Posts already published on Facebook or Instagram remain on those platforms and are yours to delete there. We cannot remove them once our access ends.</p>

    <h2>4. Deleting everything, including your workspace</h2>
    <p>To erase your account and all of its content, email <a href="mailto:godinfinity19@gmail.com">godinfinity19@gmail.com</a> from the address you signed up with, with the subject <strong>“Delete my account”</strong>. We complete the deletion within <span>30</span> days and confirm by email when it is done.</p>

    <h2>5. Confirming a deletion</h2>
    <p>When Meta sends us a deletion request we reply with a confirmation code. If you arrived here with a <span>?code=</span> in the address bar, that request was received and the credentials above were removed. Quote the code to us if you want us to confirm it in writing.</p>

    <h2>6. Contact</h2>
    <p>Any question about your data: <a href="mailto:godinfinity19@gmail.com">godinfinity19@gmail.com</a></p>
    </div>
  </section>

  <section>
    <div lang="ar" dir="rtl">
    <span>العربية</span>

    <h2>١. إزالة التطبيق من فيسبوك أو إنستجرام</h2>
    <p>من <em>فيسبوك ← الإعدادات والخصوصية ← الإعدادات ← التطبيقات والمواقع</em>، اختر <strong>UwUMat9</strong> ثم <strong>إزالة</strong>. يُبلغنا فيسبوك تلقائيًا فنحذف ما أنشأه إذنك — بلا بريد وبلا انتظار.</p>
    <p>ويمكنك فعل الشيء نفسه من داخل UwUMat9 في أي وقت: <em>الاتصال والحسابات ← بطاقة المنصة ← قطع الاتصال</em>. الطريقان يحذفان الشيء نفسه.</p>

    <h2>٢. ما الذي يُحذف تلقائيًا</h2>
    <ul>
      <li><strong>رمز صفحة فيسبوك</strong> ومعرّف الصفحة.</li>
      <li><strong>معرّف حساب إنستجرام للأعمال</strong> المرتبط، والرمز المستخدم للنشر عليه.</li>
      <li>أي تسجيل دخول لم يكتمل وما زال محفوظًا أثناء اختيار الصفحة.</li>
    </ul>
    <p>نحن لا نخزّن كلمة مرورك ولا ملفك الشخصي ولا أصدقاءك ولا رسائلك ولا بريدك على فيسبوك أو إنستجرام. تسجيل الدخول يتم على صفحة ميتا نفسها، وكل ما لدينا هو الرمز الذي وافقت عليه.</p>

    <h2>٣. ما الذي لا يُحذف، ولماذا</h2>
    <p><strong>محتواك أنت</strong> — الفيديوهات التي رفعتها، والمقاطع التي أنتجها الاستديو، والنصوص والجدولة والإعدادات — يبقى في مساحة عملك. إزالة إذن التطبيق طلبٌ بإنهاء وصولنا إلى حسابك على ميتا، لا طلبٌ بإتلاف عمل صنعته أنت. ولن يُنشر شيء بعد زوال الرموز — النشر يتوقف ببساطة.</p>
    <p>أما المنشورات التي نُشرت فعلًا على فيسبوك أو إنستجرام فتبقى هناك وحذفها بيدك من المنصة نفسها؛ لا نستطيع إزالتها بعد انتهاء وصولنا.</p>

    <h2>٤. حذف كل شيء، بما فيه مساحة العمل</h2>
    <p>لمحو حسابك وكل محتواه، أرسل بريدًا إلى <a href="mailto:godinfinity19@gmail.com">godinfinity19@gmail.com</a> من العنوان الذي سجّلت به، بعنوان <strong>«احذف حسابي»</strong>. ننفّذ الحذف خلال <span>٣٠</span> يومًا ونؤكّد لك بالبريد عند اكتماله.</p>

    <h2>٥. تأكيد الحذف</h2>
    <p>حين يرسل لنا فيسبوك طلب حذف نردّ عليه برمز تأكيد. إن وصلت إلى هذه الصفحة ومعها <span>?code=</span> في شريط العنوان، فالطلب وصل والرموز أعلاه حُذفت. اذكر الرمز لنا إن أردت تأكيدًا كتابيًا.</p>

    <h2>٦. التواصل</h2>
    <p>لأي سؤال عن بياناتك: <a href="mailto:godinfinity19@gmail.com">godinfinity19@gmail.com</a></p>
    </div>
  </section>`

export default function Page(): JSX.Element {
  return (
    <main className="mx-auto w-full max-w-prose px-5 py-16">
      <div className="legal-prose" dangerouslySetInnerHTML={{ __html: CONTENT }} />
    </main>
  )
}
