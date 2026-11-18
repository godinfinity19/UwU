# Legal text for publishing to YouTube, TikTok, Snapchat, X and Pinterest — draft

> **Status (2026-11-18, later): written into the pages at the owner's word («اكتبه في الموقع» was his reply to
> "write it on the site as drafted"), on `claude/publish-youtube-tiktok`, live with the deploy of pull requests 35
> and 36 (ISSUES `PRD-24`).** Beyond this draft, and named to him: the same facts in privacy section 1 and terms
> section 2, a sentence on cookies in privacy section 2 that points to the cookie policy, the cookie policy's rows for
> the cookies publishing sets (missing since 2026-11-14, `ME-140`), and the FAQ's exception. Three small wording
> changes: "publishing accounts' tokens" in section 6 (refresh tokens are sealed too), each revoke-page address shown
> with its `https://`, and in Arabic that address ends its sentence, isolated left to right, instead of sitting in
> parentheses. `app/src/app/(site)/legal-pages.test.tsx` holds the pages to the code. What follows is the draft as
> it was approved.
>
> **Status (2026-11-18): a draft for the owner's approval. Nothing here is on the site.** It is written into
> `app/src/app/(site)/privacy/page.tsx`, `data-deletion/page.tsx` and `terms/page.tsx` only at his word, and it
> ships **before or with** the deploy of pull request 36 (ISSUES `PRD-24`, `INF-23`; the lesson of `ME-102`).
>
> **Why it cannot wait for that deploy:** the privacy page says today, in both languages, «UwUMat9 does not connect
> to TikTok or YouTube today» (`privacy/page.tsx`:86 and :168), and its sections 2, 3, 5, 6, 7 and 8 and the
> deletion page's section 2 speak of Facebook and Instagram alone. The deploy would make the first sentence false.

## What the platforms ask, read from their own pages

| Platform | Source (read 2026-11-18) | What it asks of the product and its legal pages |
|---|---|---|
| YouTube | [YouTube API Services Developer Policies](https://developers.google.com/youtube/terms/developer-policies), III.A.1 and III.A.2 | III.A.1: display a link to the YouTube Terms of Service (`https://www.youtube.com/t/terms`) and say in the terms that users agree to be bound by them. III.A.2: the privacy policy says the product uses YouTube API Services, links the Google Privacy Policy (`http://www.google.com/policies/privacy`), explains what user data is accessed, stored and shared, and that access can be revoked on Google's security settings page (`https://security.google.com/settings/security/permissions`) besides the product's own deletion, and how to contact us. |
| X | [X Developer Policy](https://docs.x.com/developer-terms/policy) | Express and informed consent before posting (signing in is not consent); show exactly what will be published and where; a privacy policy that says what is collected, how it is used and shared, including with X, and how to reach us, shown before sign-up; content deleted or modified on X is deleted or modified in our copy, within 24 hours of a request (ISSUES `W-111`). |
| Pinterest | [Pinterest Developer Guidelines](https://policy.pinterest.com/en/developer-guidelines) | A privacy policy consistent with the law, linked in the API application; no action without the user's specific knowledge and consent, each Pin chosen by the user; no stored Pinterest data beyond accounts whose holder granted access. |
| TikTok | Content sharing guidelines (already built into the panel, ADR-118) | The agreement to TikTok's Music Usage Confirmation and Branded Content Policy before the post; a privacy policy URL in the app's review. |
| Snapchat | [Public Profile API](https://developers.snap.com/marketing-api/Public-Profile-API/Introduction) | No public display rules for the Public Profile API; access is allowlisted and Snap reviews the integration. |

What our code does, which the text below says and nothing more (read 2026-11-18): a sign-in reads the account's
identity (and, on TikTok, the posting choices the account allows, each time the window opens and again before the
post; on Pinterest, the boards, each time the window opens); a connected account keeps its id, name or username,
who connected it and when, and its sealed tokens; a publication keeps the clip, the account, its status, the post's
id and link, the words and options sent, the scheduled time, and who published it. **Disconnect** deletes the
account's row and its publications, and asks YouTube, TikTok and X to withdraw the grant (`revokeGrant`,
`app/src/app/(dashboard)/publishing/actions.ts`:135); Snapchat's and Pinterest's providers have no revoke
(`revoke: null` in `lib/publishing/sign-in/snapchat.ts` and `pinterest.ts`).

---

## A. Privacy page (`privacy/page.tsx`)

### English

**§2, the "Publishing accounts" item (line 33) becomes:**

> **Publishing accounts:** when you connect an account to publish to (a Facebook Page, a YouTube channel, or a
> TikTok, Snapchat, X or Pinterest account), its id and its name or username on that platform, who connected it and
> when, and the access token the platform issued for it, with the token that renews it where the platform issues one.
> For a Facebook Page, this includes the id and username of the Instagram professional account linked to it. Tokens
> are encrypted before they are stored (section 6) and are sent only to the platform that issued them. We never store
> your own Facebook sign-in: if you manage several Pages, it is kept encrypted in your browser for at most ten minutes
> while you choose one.

**§2, the "Publications" item (line 34) becomes:**

> **Publications:** for each clip you publish, which clip went to which account, its status, the post's id and link
> on that platform, the words and the platform's own options you sent with it (such as a title, who may watch it, or
> a board), the time it is scheduled for, and who published it and when. We do not keep the video.

**§2, the paragraph after the list (line 38), its last sentence becomes:**

> The one exception is a clip you choose to publish: when you press **Publish**, it passes through our server from
> your engine to the platform you chose, and we keep no copy.

**§3, the publishing item (line 44) becomes:**

> To publish a clip to the accounts you choose, **only when you or a member of your workspace with permission presses
> Publish**, and to show where each clip was published.

**§5 (lines 58–65) becomes:**

> **5. Publishing to Your Accounts**
>
> - An owner or admin connects an account on the *Publishing* page: a Facebook Page with the Instagram account linked
>   to it, a YouTube channel, or a TikTok, Snapchat, X or Pinterest account. Each platform shows you what UwUMat9 asks
>   for before you agree. We use it only to identify the account you connected, to publish the clips you choose, and
>   to read back each post's status and link; on TikTok, also to read the posting choices your account allows each
>   time you publish; on Pinterest, also to list your boards so you can choose one. We do not read your other posts,
>   your followers or your messages.
> - When you publish, the video and the words you wrote go from your engine, through our server, to that platform.
>   The platform's own terms and privacy policy apply to what is published there.
> - **YouTube:** UwUMat9 uses YouTube API Services to upload the videos you choose to your channel. Publishing to
>   YouTube is subject to the [YouTube Terms of Service](https://www.youtube.com/t/terms), and Google's use of the
>   data is described in the [Google Privacy Policy](https://www.google.com/policies/privacy).
> - An account's tokens are sent only to the platform that issued them, and only from our server. They never reach
>   your browser.
> - **Disconnect** on the *Publishing* page deletes at once the account's tokens and the record of what was published
>   to it; disconnecting a Facebook Page also disconnects the Instagram account linked to it. For YouTube, TikTok and
>   X, it also asks the platform to withdraw our access. Posts already published stay on the platform until you
>   delete them there.
> - You can also withdraw our access in the platform's own settings (for YouTube, on Google's security settings page
>   at [security.google.com/settings/security/permissions](https://security.google.com/settings/security/permissions)).
>   The platform stops our access at once but does not tell us, so to delete what we keep, use **Disconnect** or write
>   to us.

**§6, the encryption item (line 70) becomes:**

> Engine API keys, publishing accounts' access tokens and other secrets are encrypted at rest with AES-256-GCM; the
> encryption key can be rotated.

**§7, the publishing item (line 78) becomes:**

> A publishing account's tokens and the record of what was published to it are deleted immediately when you
> disconnect it (for a Facebook Page, together with the Instagram account linked to it).

**§8, the "Meta" paragraph (line 86) becomes:**

> **Platforms you publish to:** when you publish, the clip and its words go to the platform you chose: Meta (Facebook
> and Instagram), Google (YouTube), TikTok, Snap (Snapchat), X or Pinterest. Each platform's terms and privacy policy
> apply to what is published there (section 5).

(The Google API Services User Data Policy paragraph, line 85, and the "Earlier social connections" paragraph, line
87, stay as they are.)

### العربي

**البند 2، «حسابات النشر» (السطر 115):**

> **حسابات النشر:** حين تربط حسابًا للنشر عليه (صفحة Facebook، أو قناة YouTube، أو حساب TikTok أو Snapchat أو X أو
> Pinterest) نحفظ رقمه واسمه أو اسم المستخدم فيه على تلك المنصة، ومن ربطه ومتى، ورمز الوصول الذي أصدرته المنصة له،
> ومعه رمز التجديد حين تصدره المنصة. وفي صفحة Facebook يشمل ذلك رقم حساب Instagram الاحترافي المرتبط بها واسم
> المستخدم فيه. الرموز تُشفَّر قبل حفظها (البند 6) ولا تُرسَل إلا إلى المنصة التي أصدرتها. ولا نحفظ تسجيل دخولك أنت
> إلى Facebook أبدًا: إن كنت تدير أكثر من صفحة، يبقى مشفّرًا في متصفّحك عشر دقائق على الأكثر حتى تختار واحدة.

**البند 2، «المنشورات» (السطر 116):**

> **المنشورات:** لكل مقطع تنشره: أيّ مقطع ذهب إلى أيّ حساب، وحالته، ورقم المنشور ورابطه على تلك المنصة، والنص
> وخيارات المنصة التي أرسلتها معه (مثل العنوان، ومن يمكنه المشاهدة، أو اللوحة)، والموعد المجدول له، ومن نشره ومتى.
> ولا نحتفظ بالفيديو.

**البند 2، آخر جملة في الفقرة بعد القائمة (السطر 120):**

> والاستثناء الوحيد مقطع تختار نشره: حين تضغط **«انشر»** يمرّ عبر خادمنا من محرّكك إلى المنصة التي اخترتها، ولا
> نحتفظ بنسخة منه.

**البند 3، بند النشر (السطر 126):**

> لنشر مقطع على الحسابات التي تختارها، **فقط حين تضغط «انشر» أنت أو عضو في مساحة عملك لديه الصلاحية**، ولعرض أين
> نُشر كل مقطع.

**البند 5 (الأسطر 140–147):**

> **5. النشر على حساباتك**
>
> - يربط المالك أو المدير حسابًا من صفحة *النشر*: صفحة Facebook ومعها حساب Instagram المرتبط بها، أو قناة YouTube،
>   أو حساب TikTok أو Snapchat أو X أو Pinterest. وتعرض لك كل منصة ما يطلبه UwUMat9 قبل أن توافق. ونستخدم ذلك فقط
>   لمعرفة الحساب الذي ربطته، ونشر المقاطع التي تختارها، وقراءة حالة كل منشور ورابطه؛ وفي TikTok أيضًا لقراءة خيارات
>   النشر التي يسمح بها حسابك في كل مرة تنشر، وفي Pinterest لعرض لوحاتك كي تختار إحداها. لا نقرأ منشوراتك الأخرى ولا
>   متابعيك ولا رسائلك.
> - حين تنشر، يذهب الفيديو والنص الذي كتبته من محرّكك عبر خادمنا إلى تلك المنصة، وتنطبق شروطها وسياسة خصوصيتها على ما
>   يُنشر هناك.
> - **YouTube:** يستخدم UwUMat9 «YouTube API Services» لرفع الفيديوهات التي تختارها إلى قناتك. ويخضع النشر على YouTube
>   لـ[شروط خدمة YouTube](https://www.youtube.com/t/terms)، وتشرح [سياسة خصوصية Google](https://www.google.com/policies/privacy)
>   كيف تستخدم Google البيانات.
> - رموز الحساب لا تُرسَل إلا إلى المنصة التي أصدرتها، ومن خادمنا فقط، ولا تصل إلى متصفّحك أبدًا.
> - زر **«افصل»** في صفحة *النشر* يحذف فورًا رموز الحساب وسجلّ ما نُشر عليه، وفصل صفحة Facebook يفصل معها حساب
>   Instagram المربوط عبرها. وفي YouTube وTikTok وX يطلب من المنصة أيضًا أن تسحب وصولنا. أما ما نُشر فعلًا فيبقى على
>   المنصة حتى تحذفه هناك.
> - يمكنك أيضًا سحب وصولنا من إعدادات المنصة نفسها (وفي YouTube من صفحة إعدادات الأمان في Google:
>   [security.google.com/settings/security/permissions](https://security.google.com/settings/security/permissions)).
>   توقف المنصة وصولنا فورًا لكنها لا تُبلغنا بذلك، فلحذف ما نحتفظ به استخدم **«افصل»** أو راسلنا.

**البند 6، بند التشفير (السطر 152):**

> مفاتيح المحرّكات ورموز وصول حسابات النشر والأسرار الأخرى مشفّرة أثناء التخزين بـ AES-256-GCM، ومفتاح التشفير قابل
> للتدوير.

**البند 7، بند النشر (السطر 160):**

> تُحذف رموز حساب النشر وسجلّ ما نُشر عليه فور فصله (وفي صفحة Facebook يُحذف معها حساب Instagram المربوط عبرها).

**البند 8، فقرة «Meta» (السطر 168):**

> **المنصات التي تنشر عليها:** حين تنشر يذهب المقطع ونصه إلى المنصة التي اخترتها: Meta (Facebook وInstagram)، أو
> Google (YouTube)، أو TikTok، أو Snap (Snapchat)، أو X، أو Pinterest، وتنطبق شروط كل منصة وسياسة خصوصيتها على ما
> يُنشر هناك (البند 5).

---

## B. Deletion page (`data-deletion/page.tsx`), section 2

### English (lines 33–39)

> **2. Disconnecting a publishing account**
>
> In your workspace, open *Publishing*, choose the account and select **Disconnect** (owners and admins can do this).
> It deletes, at once and permanently:
>
> - the account's access token, and the token that renews it where the platform issued one, which we stored
>   encrypted (disconnecting a Facebook Page also disconnects the Instagram account connected through it);
> - the record of what was published to the accounts it removes.
>
> For YouTube, TikTok and X, **Disconnect** also asks the platform to withdraw our access. Posts already published
> stay on the platform until you delete them there. Removing UwUMat9 in a platform's own settings stops our access at
> once, but the platform does not tell us, so use **Disconnect** as well, or write to us.

### العربي (الأسطر 67–73)

> **2. فصل حساب نشر**
>
> في مساحة عملك افتح *النشر*، واختر الحساب ثم **افصل** (للمالك والمدير). يُحذف فورًا ونهائيًّا:
>
> - رمز الوصول الخاص بالحساب، ومعه رمز التجديد حين أصدرته المنصة، وكنا نخزّنهما مشفّرين (وفصل صفحة Facebook يفصل
>   معها حساب Instagram المربوط عبرها)؛
> - سجلّ ما نُشر على الحسابات التي يحذفها.
>
> وفي YouTube وTikTok وX يطلب **افصل** من المنصة أيضًا أن تسحب وصولنا. ما نُشر فعلًا يبقى على المنصة حتى تحذفه
> هناك. وإزالة UwUMat9 من إعدادات المنصة نفسها توقف وصولنا فورًا، لكن المنصة لا تُبلغنا بذلك، فاستخدم **افصل**
> أيضًا أو راسلنا.

---

## C. Terms page (`terms/page.tsx`), one item where the service is described

> **Publishing to YouTube:** UwUMat9 uses YouTube API Services. By publishing to YouTube through UwUMat9, you agree
> to be bound by the [YouTube Terms of Service](https://www.youtube.com/t/terms).

> **النشر على YouTube:** يستخدم UwUMat9 «YouTube API Services». وبالنشر على YouTube عبر UwUMat9 توافق على الالتزام
> بـ[شروط خدمة YouTube](https://www.youtube.com/t/terms).

(The product already shows the link where a video is published: the YouTube panel and the last step of the publish
window, `YouTubeAgreement`, since 2026-11-18, `ME-138`.)

---

## D. What this draft does not settle

- **X's 24 hours (`W-111`):** the privacy page completes deletion requests by email within 30 days; X asks that its
  content be deleted within 24 hours of the account owner's request. **Disconnect** deletes at once; the email path's
  wording for X content is a decision for the owner, with the lawyer's review (`PRD-10`).
- **The lawyer's review (`PRD-10`)** and the domain-learning part of `PRD-24` (`ADR-104`) stay open; this draft is the
  smallest honest change for publishing, not the full rewrite.
