import type { Metadata } from 'next'

import { sitePageMetadata } from '@/app/_site/metadata'
import { BilingualProse, SitePageShell } from '@/app/_site/SitePageShell'
import { apiHome, databasePhase } from '@/lib/env'

import { dataHomeWords, type DataHomeWords } from './data-home'

/**
 * The privacy policy, rewritten on 2026-10-23 to describe what the product
 * stores (ADR-061, ADR-063, ISSUES `PRD-10`). The legal clauses — rights,
 * children, changes, transfers, the 30-day deletion commitment — are kept
 * word for word from the 2026-07-14 version; only the facts about the service
 * and its data changed. Pending the owner's review (OWNER_TASKS).
 *
 * This URL was registered with TikTok, Meta and Google during app review; the
 * PATH must not change. The clip factory's integrations were retired (section
 * 8 says so in plain words). Publishing came back with ADR-108 for Facebook and
 * Instagram, with ADR-118…ADR-121 for YouTube, TikTok, Snapchat, X and
 * Pinterest, and with ADR-136 for Vimeo, and is section 5 (ISSUES `PRD-24`;
 * written at the owner's word on 2026-11-14, 2026-11-18 and 2026-11-25,
 * pending the lawyer's review like the rest).
 * `legal-pages.test.tsx` holds it to the code: every platform the product
 * publishes to is named, and what YouTube's API Services policies ask is here.
 *
 * The writer's paragraph in section 8, and the sentence of section 2 that says
 * when a clip passes through our server, came with ADR-137 and ADR-138: written
 * at the owner's word on 2026-11-26, from what the code sends and from Google's
 * own terms as its page gave them on 2026-11-25 (ISSUES `ME-187`). The same
 * test holds them to whoever sits in the editor's seat. The owner's word of
 * 2026-12-05 rewrote that paragraph: the writer runs on our own paid key, no
 * customer's (ADR-150), and paints a clip's cinematic cover from one frame of
 * it, which Instagram and YouTube take from our storage after the clip (ADR-151).
 *
 * Full automation's three sentences came with ADR-142 at the owner's word on
 * 2026-11-28 (ISSUES `PRD-50`): section 2 keeps a source channel's videos and
 * says a clip may pass to its platform when an automation publishes it,
 * section 3 publishes by itself on what was chosen when an automation was
 * turned on, and section 5 lists a source channel's videos.
 *
 * A YouTube channel's handle and picture address came with ADR-146 at the
 * owner's word on 2026-12-04 (ISSUES `PRD-52`): section 2's publishing
 * accounts item names them, and that the picture itself is not stored.
 *
 * The owner's word of 2026-12-23 changed what is said of a connected channel's
 * videos (sections 2 and 5: listed for a file's search too, read again or
 * deleted within 30 days by `lib/automation/kept-facts.ts`), added a channel
 * whose access stopped (sections 5 and 7: `lib/publishing/freshness.ts`), and
 * named the visitor's country (section 2). `legal-pages.test.tsx` holds the
 * days they name to the code's own.
 *
 * Their word of the same evening (20:26 UTC) says that the writer works on each
 * clip and story a run makes, without being asked (sections 2 and 8, ISSUES
 * `PRD-57`), and names the drafts kept for them (section 2).
 *
 * Their word of 2026-12-24 (03:28 UTC) names what a clips run keeps of the
 * person's own file, its name and size, with what was asked of the run
 * (section 2, `lib/templates/content-repost/request.ts`).
 *
 * Their word of the same evening (18:47 UTC) adds what a consent to Google's own copy of a channel's public videos
 * does (section 5, `lib/google-way/`, ADR-215), read against the code before it was written; the way itself is open
 * to no workspace yet (ISSUES `PRD-69`).
 *
 * Their word of the same night (19:48 UTC) says in full what was said in part (ISSUES `PRD-70` → `CL-303`): what is read
 * on YouTube at a start and when publishing (section 5), a video's picture and its id (section 2), and what Disconnect
 * deletes besides the tokens (sections 5 and 7, and the data deletion page).
 *
 * Their word of 2026-12-25 (23:59 UTC the day before) says where the data lives once our database is on our own server,
 * who sends the sign-in mails, and how long an encrypted backup is kept (sections 7 and 8, `data-home.ts`): the page
 * says it from the moment the product runs there.
 *
 * Their full word of the same day (10:18 UTC) covers what a program they authorized may ask of the writing model, and
 * how long its answer is kept (section 8, ADR-234, `lib/vault-functions/`): on the page once that door is open.
 *
 * Their word of 2026-12-26 (17:41 UTC) says what a pasted video's link asks of YouTube (section 5, ADR-239,
 * `lib/automation/linked-video.ts`), in place of the words that no video of another channel is read.
 */
export const metadata: Metadata = sitePageMetadata('/privacy')

const CONTENT_EN = (home: DataHomeWords): string => `<h1>Privacy Policy</h1>
<p>Last updated: December 31, 2026 · Effective date: October 23, 2026</p>

<h2>1. Who We Are</h2>
<p><strong>UwUMat9</strong> ("we", "us", "our") is an automation control plane operated by <strong>UwU Technologies LLC</strong>. It connects the automation engine you run (such as your own n8n instance), installs workflows on it at your request, shows you the status of the runs and, when you connect accounts to publish to (a Facebook Page and the Instagram account linked to it, a YouTube channel, or a TikTok, Snapchat, X, Pinterest or Vimeo account), publishes the clips you choose to them. For any privacy question, contact us at <a href="mailto:Support@UwUMat9.com">Support@UwUMat9.com</a>.</p>

<h2>2. Information We Collect</h2>
<ul>
  <li><strong>Account information:</strong> your email address, the name you give us, and — if you sign in with Google — the name, email address and profile picture Google shares with our authentication provider.</li>
  <li><strong>Workspace information:</strong> your workspace's name, its members, their roles and pending invitations.</li>
  <li><strong>Engine connections:</strong> the address of each engine you connect, the label you give it, and the API key you enter for it. The key is encrypted before it is stored (section 6) and is never shown back to you.</li>
  <li><strong>Workflows and runs:</strong> which workflows we installed for you, and for each run on a connected engine its workflow name, status, start and end times, and the error message the engine reported, if any. For a run that makes clips from your video, we also keep the video's id, what you asked of it (how many clips, at what quality and for which accounts) and the name and size of the file you added, so you can tell your runs apart. They are deleted with the run.</li>
  <li><strong>Publishing accounts:</strong> when you connect an account to publish to (a Facebook Page, a YouTube channel, or a TikTok, Snapchat, X, Pinterest or Vimeo account), its id and its name or username on that platform, who connected it and when, and the access token the platform issued for it, with the token that renews it where the platform issues one. For a Facebook Page, this includes the id and username of the Instagram professional account linked to it. For a YouTube channel, this includes its handle and the address of its picture on YouTube, so the product shows which channel is connected; the picture itself is not stored. When you add a video's file, we ask YouTube for the details of your connected channel's videos, among them the size and length of the files you uploaded, and compare them with the name, size and length of your file, to find which video it is and to confirm that it is on your channel; the details of the video that matches are kept with the run for up to 30 days. Tokens are encrypted before they are stored (section 6) and are sent only to the platform that issued them. We never store your own Facebook sign-in: if you manage several Pages, it is kept encrypted in your browser for at most ten minutes while you choose one.</li>
  <li><strong>Publications:</strong> for each clip you publish, which clip went to which account, its status, the post's id and link on that platform, the words and the platform's own options you sent with it (such as a title, who may watch it, or a board), the time it is scheduled for, and who published it and when. We do not keep the video.</li>
  <li><strong>Drafts:</strong> for each clip your runs made that waits to be published, the words and options prepared for it and the accounts they were prepared for. When you set a draft aside, we delete its words and options. When you publish it, it is kept with that publication.</li>
  <li><strong>Your channel's videos:</strong> when you add a video's file, open the list of your channel's videos, or choose a YouTube channel as the source of an automation, the id, title, length and publication time of that channel's videos, who may watch them, whether clips can be made from them, and which of them were worked on. We read this again, or delete it, within 30 days. We do not keep the videos. To show you a video's picture, our server reads its public thumbnail from YouTube and does not store it.</li>
  <li><strong>Server requests:</strong> what you tell us when you ask for a managed server.</li>
  <li><strong>Your country:</strong> the country your connection comes from, as our hosting provider reports it, is used to show you the ways to add a video that exist there. We do not keep it.</li>
  <li><strong>Usage data:</strong> basic technical logs (timestamps, feature usage, error reports) used to keep the service reliable and secure.</li>
</ul>
<p>We do <strong>not</strong> request or store the data your workflows process. When we read your runs, we ask your engine for their status and timing only — never for the execution data (the orders, messages and records that passed through a run), so it never leaves your engine. Two things do pass through our server, and only because you asked. The first is a clip: it passes through our server from your engine to your own browser when you play or download it, to the platform you chose when you press <strong>Publish</strong> or when an automation you turned on publishes it, and to Google for the writer, as a small copy, as its sound with its caption lines, or as one frame of it: for each clip and story your runs make, and when you ask for new words or a cover (section 8). We keep no copy. The second is the file of one of your own YouTube videos, when you make clips from it: you send it from your browser, and it reaches your engine through our server in pieces, none of which we keep. To learn what is said in it, its sound then goes through our server to Cloudflare Workers AI, ten minutes at a time, and only the words and their times come back to your engine. Your engine deletes the file once the run is over, or two days after an upload that was never finished. If a run fails, your engine keeps its record for up to 14 days, with the error and the short texts written for the clips, but not the video, its sound, its transcript or a picture from it.</p>
<p><strong>Cookies &amp; similar technologies:</strong> the app uses strictly necessary cookies only — your sign-in session, the workspace you have open, your language choice and, while you connect an account to publish to, short-lived ones that last at most ten minutes. The <a href="/cookies">Cookie Policy</a> lists each one. There are no advertising or cross-site tracking cookies. Fonts are served from our own domain.</p>

<h2>3. How We Use Your Information</h2>
<ul>
  <li>To provide the service: test and use the engine connections you created, read run status from them, and install, activate or remove workflows <strong>only when you or a member of your workspace with permission asks for it</strong>.</li>
  <li>To publish a clip to the accounts you choose, <strong>only when you or a member of your workspace with permission presses Publish, or by itself on the accounts and timeline chosen when you or such a member turned on an automation</strong>, and to show where each clip was published.</li>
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

<h2>5. Publishing to Your Accounts</h2>
<ul>
  <li>An owner or admin connects an account on the <em>Publishing</em> page: a Facebook Page with the Instagram account linked to it, a YouTube channel, or a TikTok, Snapchat, X, Pinterest or Vimeo account. Each platform shows you what UwUMat9 asks for before you agree. We use it only to identify the account you connected, to publish the clips you choose, and to read back each post's status and link; on TikTok, also to read the posting choices your account allows each time you publish; on Pinterest, also to list your boards so you can choose one; on Vimeo, also to read the room left in the account's upload quota before each upload; on YouTube, also to read the list of your connected channel's videos: to find which of them the file you add is, to confirm each time you start a run that the video is on your channel, to show them to you, and, when you chose the channel as an automation's source, to find the new ones; and, when you publish, to read YouTube's categories and languages and to set the cover you chose. We do not read your followers or your messages. When you paste a video's link, we ask YouTube whose it is and whether we can make clips from it, and we keep nothing about a video that is not yours.</li>
  <li>When you publish, the video and the words you wrote go from your engine, through our server, to that platform. The platform's own terms and privacy policy apply to what is published there.</li>
  <li><strong>YouTube:</strong> UwUMat9 uses YouTube API Services to identify the channel you connect, to read the list of its videos as described above, and to upload the clips you choose to it. Publishing to YouTube is subject to the <a href="https://www.youtube.com/t/terms" rel="noopener">YouTube Terms of Service</a>, and Google's use of the data is described in the <a href="https://www.google.com/policies/privacy" rel="noopener">Google Privacy Policy</a>.</li>
  <li><strong>Your videos from Google:</strong> if you are in the EU, Switzerland or the UK and you agree to it on Google’s consent screen, Google makes a copy of all the public videos of your channel. We read the list of what is in that copy and fetch only the videos you pick, to your own server, to make your clips and stories and for nothing else. The file is deleted from your server when its run ends. We keep the permission encrypted, apart from your YouTube connection. You can end it at any time on the Long to Shorts page: we then delete it and end it at Google.</li>
  <li>An account's tokens are sent only to the platform that issued them, and only from our server. They never reach your browser.</li>
  <li><strong>Disconnect</strong> on the <em>Publishing</em> page deletes at once the account's tokens, its name and the address of its picture, and the record of what was published to it, and for a YouTube channel also the list of its videos and the automation that takes them; disconnecting a Facebook Page also disconnects the Instagram account linked to it. For YouTube, TikTok, X and Vimeo, it also asks the platform to withdraw our access. Posts already published stay on the platform until you delete them there.</li>
  <li>You can also withdraw our access in the platform's own settings (for YouTube, on Google's security settings page at <a href="https://security.google.com/settings/security/permissions" rel="noopener">https://security.google.com/settings/security/permissions</a>). The platform stops our access at once but does not tell us, so to delete what we keep, use <strong>Disconnect</strong> or write to us. For a YouTube channel we also delete it by ourselves, as section 7 says.</li>
</ul>

<h2>6. Data Storage &amp; Security</h2>
<ul>
  <li>All traffic between you, our servers and your engine is encrypted in transit (HTTPS/TLS).</li>
  <li>Engine API keys, publishing accounts' tokens and other secrets are encrypted at rest with <span class="whitespace-nowrap">AES-256-GCM</span>; the encryption key can be rotated.</li>
  <li>Each workspace's records are isolated at the database level, and every action is checked against the member's role on the server.</li>
  <li>Access to production systems is restricted on a least-privilege basis.</li>
</ul>

<h2>7. Data Retention &amp; Deletion</h2>
<ul>
  <li>An engine's key, installed-workflow records and runs are deleted immediately when you remove the connection.</li>
  <li>A publishing account's tokens, its name and the address of its picture, and the record of what was published to it are deleted immediately when you disconnect it (for a Facebook Page, together with the Instagram account linked to it; for a YouTube channel, together with the list of its videos and the automation that takes them).</li>
  <li>If our access to a YouTube channel stops working and is not renewed by connecting the channel again (for example, because you withdrew it in your Google Account), we delete what <strong>Disconnect</strong> deletes for that channel (its tokens, its name, handle and picture address, the list of its videos and the automation that takes them, and the record of what was published to it) ten days after we find that it stopped working, then ask Google to withdraw our access. We read a connected channel's name, handle and picture again at least every 15 days, which is also when we find a withdrawn access at the latest, so what we keep of the channel is deleted within 25 days of you withdrawing it. Nothing on YouTube itself is changed.</li>
  <li>Your account and workspace information is retained while your account is active so the service can function.</li>${home.retention}
  <li>You may request full deletion of your account and all associated data at any time by emailing <a href="mailto:Support@UwUMat9.com">Support@UwUMat9.com</a>. We complete deletion requests within 30 days. See also <a href="/data-deletion">Data Deletion</a>.</li>
</ul>

<h2>8. Third-Party Services</h2>
<p>UwUMat9 runs on infrastructure providers that process data on our behalf under standard data-protection safeguards: ${home.providers} If you sign in with Google, Google's own terms and privacy policy apply to that sign-in. The automation engine you connect is yours, and its provider's terms apply to it.</p>
<p><strong>Error reports and server logs:</strong> to find and fix faults, the technical details of an error that happens in the product (the page, the time, the error message and where it happened in our code) go to <strong>Sentry</strong>, and our servers' technical logs (which requests arrived, when, and how they ended) go to <strong>ClickHouse</strong>, which keeps them for a limited period. Neither receives your name, your email address, your cookies or the parameters of a web address.</p>
<p>UwUMat9's use and transfer to any other app of information received from Google APIs, including YouTube API Services, adheres to the <a href="https://developers.google.com/terms/api-services-user-data-policy" rel="noopener">Google API Services User Data Policy</a>, including the Limited Use requirements. We use that information only to sign you in and to provide the YouTube features described in section 5. We do not sell it, use it for advertising, or use it to develop, improve or train generalized artificial intelligence or machine learning models, and we do not transfer it to anyone for those purposes.</p>
<p><strong>Platforms you publish to:</strong> when you publish, the clip and its words go to the platform you chose: Meta (Facebook and Instagram), Google (YouTube), TikTok, Snap (Snapchat), X, Pinterest or Vimeo. Each platform's terms and privacy policy apply to what is published there (section 5).</p>
<p><strong>The writer:</strong> the writer is part of the service and runs on our own account with <strong>Google</strong> (the Gemini API); no key of yours is needed or asked for. It works on each clip and story your runs make, without a further request from you. For a clip, a small copy, its sound with its caption lines, and one frame of it go from your engine, through our server, to Google: to correct the spelling of its captions, to write the line shown on the clip and its words for the accounts you chose, and to make its thumbnail. For a story, its sound with its caption lines goes, to correct their spelling, and a small copy goes, to write the line shown on it. When you or a member of your workspace with permission asks, the small copy of a clip goes again, to write new words or to find the moment for a cinematic cover, and for the cover one frame goes too. Google paints a thumbnail or a cover from the frame, and then compares the two to check that every face is unchanged. When a program you authorize asks for the best moments of a video, the caption lines of a short excerpt are sent to the writing model. We keep the chosen moments and their short reasons for seven days. That is all of yours that is sent: nothing we received from a platform's API goes with it. We ask Google not to store the requests, and we delete the copy we uploaded as soon as it has been heard; a copy we could not delete is removed by Google after 48 hours. We keep no copy of the clip, of its sound or of the frame. The line is drawn into the clip or the story, and the thumbnail is kept beside the clip on your engine's server. The words wait for you as a draft, or go out with the clip when an automation you turned on publishes it, and a cover you asked for comes back to your screen, for you to read, change and publish. We keep the words only as a draft or as the words of a clip you publish (section 2), and a cover only until the platforms you publish it to have taken it: Instagram and YouTube take it after the clip, and a Pin set for later takes it at its time, so for them it waits in our storage and is deleted once the publication ends. Every picture Google paints carries Google's invisible SynthID watermark, which marks it as made with AI. We use Google's paid service, under the <a href="https://aistudio.google.com/docs/terms" rel="noopener">Gemini API Additional Terms of Service</a>. At the time of writing, those terms say that on the paid service Google does not use what is sent, or what it sends back, to improve its products, and that it keeps a record of them for a limited time to detect abuse and to meet its legal obligations.</p>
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

const CONTENT_AR = (home: DataHomeWords): string => `<h1>سياسة الخصوصية</h1>
<p>آخر تحديث: 31 ديسمبر 2026 · تاريخ السريان: 23 أكتوبر 2026</p>
<p><em>العربية ترجمة استرشادية، والنسخة الإنجليزية هي المرجع.</em></p>

<h2>1. من نحن</h2>
<p><strong>UwUMat9</strong> طبقة تحكّم في الأتمتة تشغّلها شركة <strong>UwU Technologies LLC</strong>. تربط محرّك الأتمتة الذي تشغّله أنت (مثل نسختك من n8n)، وتثبّت عليه مسارات العمل بطلبك، وتعرض لك حالة تشغيلاتها، وحين تربط حسابات للنشر عليها (صفحة Facebook وحساب Instagram المرتبط بها، أو قناة YouTube، أو حساب TikTok أو Snapchat أو X أو Pinterest أو Vimeo) تنشر عليها المقاطع التي تختارها. للتواصل: <a href="mailto:Support@UwUMat9.com">Support@UwUMat9.com</a>.</p>

<h2>2. البيانات التي نجمعها</h2>
<ul>
  <li><strong>بيانات الحساب:</strong> بريدك الإلكتروني والاسم الذي تعطينا إياه، وإن سجّلت الدخول عبر Google: الاسم والبريد وصورة الملف التي يشاركها Google مع مزوّد المصادقة لدينا.</li>
  <li><strong>بيانات مساحة العمل:</strong> اسم مساحة العمل وأعضاؤها وأدوارهم والدعوات المعلّقة.</li>
  <li><strong>اتصالات المحرّكات:</strong> عنوان كل محرّك تربطه، والاسم الذي تعطيه له، ومفتاح API الذي تدخله. المفتاح يُشفَّر قبل حفظه (البند 6) ولا يُعرض لك مرة أخرى.</li>
  <li><strong>المسارات والتشغيلات:</strong> المسارات التي ثبّتناها لك، ولكل تشغيل على محرّك متصل: اسم المسار وحالته ووقت بدايته ونهايته ورسالة الخطأ التي أبلغ عنها المحرّك إن وُجدت. وللتشغيل الذي يصنع مقاطع من فيديو لك نحفظ أيضًا رقم الفيديو، وما طلبته فيه (عدد المقاطع وجودتها والحسابات المقصودة بها)، واسم الملف الذي أضفته وحجمه، لتميّز تشغيلاتك بعضها من بعض. وتُحذف مع التشغيل.</li>
  <li><strong>حسابات النشر:</strong> حين تربط حسابًا للنشر عليه (صفحة Facebook، أو قناة YouTube، أو حساب TikTok أو Snapchat أو X أو Pinterest أو Vimeo) نحفظ رقمه واسمه أو اسم المستخدم فيه على تلك المنصة، ومن ربطه ومتى، ورمز الوصول الذي أصدرته المنصة له، ومعه رمز التجديد حين تصدره المنصة. وفي صفحة Facebook يشمل ذلك رقم حساب Instagram الاحترافي المرتبط بها واسم المستخدم فيه. وفي قناة YouTube يشمل ذلك معرّفها وعنوان صورتها على YouTube، ليظهر في المنتج أيّ قناة مربوطة؛ أمّا الصورة نفسها فلا نحفظها. وحين تضيف ملف فيديو نطلب من YouTube بيانات فيديوهات قناتك المربوطة، ومنها حجم الملفات التي رفعتها ومدّتها، ونقارنها باسم ملفك وحجمه ومدّته، لنعرف أيّ فيديو هو ونتأكد أنه على قناتك؛ وتُحفظ بيانات الفيديو المطابق مع التشغيلة مدة لا تزيد على 30 يومًا. الرموز تُشفَّر قبل حفظها (البند 6) ولا تُرسَل إلا إلى المنصة التي أصدرتها. ولا نحفظ تسجيل دخولك أنت إلى Facebook أبدًا: إن كنت تدير أكثر من صفحة، يبقى مشفّرًا في متصفّحك عشر دقائق على الأكثر حتى تختار واحدة.</li>
  <li><strong>المنشورات:</strong> لكل مقطع تنشره: أيّ مقطع ذهب إلى أيّ حساب، وحالته، ورقم المنشور ورابطه على تلك المنصة، والنص وخيارات المنصة التي أرسلتها معه (مثل العنوان، ومن يمكنه المشاهدة، أو اللوحة)، والموعد المجدول له، ومن نشره ومتى. ولا نحتفظ بالفيديو.</li>
  <li><strong>المسودات:</strong> لكل مقطع صنعته تشغيلاتك وينتظر النشر، الكلمات والخيارات المُعدّة له والحسابات التي أُعدّت لها. وحين تستبعد مسودة نحذف كلماتها وخياراتها. وحين تنشرها تُحفظ مع ذلك المنشور.</li>
  <li><strong>فيديوهات قناتك:</strong> حين تضيف ملف فيديو، أو تفتح قائمة فيديوهات قناتك، أو تختار قناة YouTube مصدرًا لأتمتة، نحفظ رقم كل فيديو في تلك القناة وعنوانه ومدّته ووقت نشره، ومن يمكنه مشاهدته، وهل يمكن أن تُصنع منه مقاطع، وأيّها عُمل عليه. ونقرأ هذا من جديد أو نحذفه خلال 30 يومًا. ولا نحتفظ بالفيديوهات. ولنعرض لك صورة الفيديو يقرأ خادمنا صورته المصغّرة العامة من YouTube ولا يخزّنها.</li>
  <li><strong>طلبات الخوادم:</strong> ما تخبرنا به حين تطلب خادمًا مُدارًا.</li>
  <li><strong>بلدك:</strong> نستخدم البلد الذي يأتي منه اتصالك، كما يذكره مزوّد الاستضافة لدينا، لنعرض لك طرق إضافة الفيديو المتاحة فيه. ولا نحتفظ به.</li>
  <li><strong>بيانات الاستخدام:</strong> سجلّات تقنية أساسية (أوقات، استخدام المزايا، تقارير الأخطاء) لضمان موثوقية الخدمة وأمانها.</li>
</ul>
<p><strong>لا</strong> نطلب البيانات التي تعالجها مساراتك ولا نخزّنها. حين نقرأ تشغيلاتك نطلب من محرّكك حالتها وتوقيتها فقط — لا بيانات التنفيذ أبدًا (الطلبات والرسائل والسجلات التي مرّت في التشغيل)، فلا تغادر محرّكك. ولا يمرّ عبر خادمنا إلا شيئان، وبطلبك أنت فقط. الأول هو المقطع: يمرّ عبر خادمنا من محرّكك إلى متصفّحك حين تشغّله أو تنزّله، وإلى المنصة التي اخترتها حين تضغط <strong>«انشر»</strong> أو حين تنشره أتمتة شغّلتها، وإلى Google من أجل الكاتب: نسخة صغيرة منه، أو صوته مع سطور الكلام المكتوب عليه، أو لقطة واحدة منه، لكل مقطع وقصة تصنعهما تشغيلاتك، وحين تطلب كلمات جديدة أو غلافًا (البند 8). ولا نحتفظ بنسخة منه. والثاني ملف فيديو من فيديوهاتك أنت على YouTube حين تصنع منه مقاطع: ترسله من متصفّحك، فيصل إلى محرّكك عبر خادمنا على أجزاء لا نحتفظ بأيّ منها. ولنعرف ما يُقال فيه، يمرّ صوته بعد ذلك عبر خادمنا إلى Cloudflare Workers AI عشر دقائق في كل مرة، ولا يعود إلى محرّكك إلا الكلام وتوقيته. ويحذف محرّكك الملف حين تنتهي التشغيلة، أو بعد يومين من رفع لم يكتمل. إذا فشل تشغيل، يحتفظ محرّكك بسجلّه حتى 14 يومًا، ومعه الخطأ والنصوص القصيرة المكتوبة للمقاطع، دون الفيديو أو صوته أو نصّه أو صورة منه.</p>
<p><strong>ملفات تعريف الارتباط:</strong> نستخدم ملفات ضرورية فقط — جلسة تسجيل الدخول، ومساحة العمل المفتوحة، واختيار اللغة، وأثناء ربط حساب للنشر عليه ملفات قصيرة العمر تبقى عشر دقائق على الأكثر. و<a href="/cookies">سياسة ملفات تعريف الارتباط</a> تسرد كلًّا منها. لا كوكيز إعلانية ولا تتبّع بين المواقع. والخطوط تُقدَّم من نطاقنا نحن.</p>

<h2>3. كيف نستخدم بياناتك</h2>
<ul>
  <li>لتشغيل الخدمة: اختبار اتصالات المحرّكات التي أنشأتها واستخدامها، وقراءة حالة التشغيلات منها، وتثبيت المسارات أو تفعيلها أو إزالتها <strong>فقط حين تطلب ذلك أنت أو عضو في مساحة عملك لديه الصلاحية</strong>.</li>
  <li>لنشر مقطع على الحسابات التي تختارها، <strong>فقط حين تضغط «انشر» أنت أو عضو في مساحة عملك لديه الصلاحية، أو وحده على الحسابات والجدول اللذين اختيرا حين شغّلت أنت أو هذا العضو أتمتة</strong>، ولعرض أين نُشر كل مقطع.</li>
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

<h2>5. النشر على حساباتك</h2>
<ul>
  <li>يربط المالك أو المدير حسابًا من صفحة <em>النشر</em>: صفحة Facebook ومعها حساب Instagram المرتبط بها، أو قناة YouTube، أو حساب TikTok أو Snapchat أو X أو Pinterest أو Vimeo. وتعرض لك كل منصة ما يطلبه UwUMat9 قبل أن توافق. ونستخدم ذلك فقط لمعرفة الحساب الذي ربطته، ونشر المقاطع التي تختارها، وقراءة حالة كل منشور ورابطه؛ وفي TikTok أيضًا لقراءة خيارات النشر التي يسمح بها حسابك في كل مرة تنشر، وفي Pinterest لعرض لوحاتك كي تختار إحداها، وفي Vimeo لقراءة المساحة الباقية في حصة الرفع بالحساب قبل كل رفع، وفي YouTube أيضًا لقراءة قائمة فيديوهات قناتك المربوطة: لنعرف أيّها هو الملف الذي تضيفه، ولنتأكد في كل مرة تبدأ فيها تشغيلًا أن الفيديو على قناتك، ولنعرضها لك، ولمعرفة الجديد منها حين تختار القناة مصدرًا لأتمتة؛ وعند النشر لقراءة تصنيفات YouTube ولغاته ووضع الغلاف الذي اخترته. لا نقرأ متابعيك ولا رسائلك. وعندما تلصق رابط فيديو، نسأل YouTube لمن هو وهل يمكن أن نصنع منه مقاطع، ولا نحتفظ بشيء عن فيديو ليس لك.</li>
  <li>حين تنشر، يذهب الفيديو والنص الذي كتبته من محرّكك عبر خادمنا إلى تلك المنصة، وتنطبق شروطها وسياسة خصوصيتها على ما يُنشر هناك.</li>
  <li><strong>YouTube:</strong> يستخدم UwUMat9 «YouTube API Services» لمعرفة القناة التي تربطها، وقراءة قائمة فيديوهاتها كما ورد أعلاه، ورفع المقاطع التي تختارها إليها. ويخضع النشر على YouTube لـ<a href="https://www.youtube.com/t/terms" rel="noopener">شروط خدمة YouTube</a>، وتشرح <a href="https://www.google.com/policies/privacy" rel="noopener">سياسة خصوصية Google</a> كيف تستخدم Google البيانات.</li>
  <li><strong>فيديوهاتك من Google:</strong> إذا كنت في الاتحاد الأوروبي أو سويسرا أو بريطانيا ووافقت على شاشة Google، ينشئ Google نسخة من كل الفيديوهات العامة على قناتك. نقرأ قائمة ما في النسخة، ولا نجلب إلا الفيديوهات التي تختارها، إلى خادمك أنت، لصنع مقاطعك وقصصك ولا شيء غير ذلك. ويُحذف الملف من خادمك عند انتهاء تشغيله. ونحفظ الإذن مشفّرًا ومنفصلًا عن ربط YouTube. ويمكنك إنهاؤه في أي وقت من صفحة «من فيديو طويل إلى مقاطع قصيرة»، فنحذفه وننهيه عند Google.</li>
  <li>رموز الحساب لا تُرسَل إلا إلى المنصة التي أصدرتها، ومن خادمنا فقط، ولا تصل إلى متصفّحك أبدًا.</li>
  <li>زر <strong>«افصل»</strong> في صفحة <em>النشر</em> يحذف فورًا رموز الحساب واسمه وعنوان صورته وسجلّ ما نُشر عليه، ومعها في قناة YouTube قائمة فيديوهاتها والأتمتة التي تأخذ منها، وفصل صفحة Facebook يفصل معها حساب Instagram المربوط عبرها. وفي YouTube وTikTok وX وVimeo يطلب من المنصة أيضًا أن تسحب وصولنا. أما ما نُشر فعلًا فيبقى على المنصة حتى تحذفه هناك.</li>
  <li>يمكنك أيضًا سحب وصولنا من إعدادات المنصة نفسها، وفي YouTube من صفحة إعدادات الأمان في Google: <a href="https://security.google.com/settings/security/permissions" rel="noopener" dir="ltr">https://security.google.com/settings/security/permissions</a>. توقف المنصة وصولنا فورًا لكنها لا تُبلغنا بذلك، فلحذف ما نحتفظ به استخدم <strong>«افصل»</strong> أو راسلنا. وفي قناة YouTube نحذفه نحن أيضًا من تلقاء أنفسنا كما يقول البند 7.</li>
</ul>

<h2>6. التخزين والأمان</h2>
<ul>
  <li>كل الاتصالات بينك وبين خوادمنا ومحرّكك مشفّرة أثناء النقل (HTTPS/TLS).</li>
  <li>مفاتيح المحرّكات ورموز حسابات النشر والأسرار الأخرى مشفّرة أثناء التخزين بـ <span class="whitespace-nowrap">AES-256-GCM</span>، ومفتاح التشفير قابل للتدوير.</li>
  <li>سجلّات كل مساحة عمل معزولة على مستوى قاعدة البيانات، وكل فعل يُفحص على الخادم مقابل دور العضو.</li>
  <li>الوصول إلى أنظمة الإنتاج محكوم بمبدأ أقل صلاحية.</li>
</ul>

<h2>7. الاحتفاظ والحذف</h2>
<ul>
  <li>يُحذف مفتاح المحرّك وسجلّات المسارات المثبّتة وتشغيلاته فور إزالة الاتصال.</li>
  <li>تُحذف رموز حساب النشر واسمه وعنوان صورته وسجلّ ما نُشر عليه فور فصله (وفي صفحة Facebook يُحذف معها حساب Instagram المربوط عبرها، وفي قناة YouTube تُحذف معها قائمة فيديوهاتها والأتمتة التي تأخذ منها).</li>
  <li>إذا توقّف وصولنا إلى قناة YouTube ولم يتجدّد بربطها من جديد (مثلًا لأنك سحبته من حسابك في Google)، نحذف ما يحذفه زر <strong>«افصل»</strong> لهذه القناة (رموزها، واسمها ومعرّفها وعنوان صورتها، وقائمة فيديوهاتها والأتمتة التي تأخذ منها، وسجلّ ما نُشر عليها) بعد عشرة أيام من اكتشافنا توقّفه، ثم نطلب من Google سحب وصولنا. ونقرأ اسم القناة المربوطة ومعرّفها وصورتها من جديد مرة على الأقل كل 15 يومًا، وعندها نكتشف السحب في أبعد تقدير، فيُحذف ما نحتفظ به عن القناة خلال 25 يومًا من سحبك للوصول. ولا يتغيّر شيء على YouTube نفسه.</li>
  <li>بيانات حسابك ومساحة عملك تُحفظ ما دام حسابك نشطًا لتعمل الخدمة.</li>${home.retention}
  <li>يمكنك طلب حذف حسابك وكل بياناته في أي وقت عبر البريد <a href="mailto:Support@UwUMat9.com">Support@UwUMat9.com</a>، وننفّذ الطلب خلال 30 يومًا. راجع أيضًا <a href="/data-deletion">حذف البيانات</a>.</li>
</ul>

<h2>8. الخدمات الخارجية</h2>
<p>يعمل UwUMat9 على مزوّدي بنية تحتية يعالجون البيانات نيابةً عنا بضمانات حماية البيانات المعتادة: ${home.providers} وإن سجّلت الدخول عبر Google فشروط Google وسياسة خصوصيته تنطبق على ذلك الدخول. والمحرّك الذي تربطه ملكك، وتنطبق عليه شروط مزوّده.</p>
<p><strong>تقارير الأخطاء وسجلات الخوادم:</strong> لنجد الأعطال ونصلحها، تذهب التفاصيل التقنية لأي خطأ يقع في المنتج (الصفحة والوقت ورسالة الخطأ وموضعه في شيفرتنا) إلى <strong>Sentry</strong>، وتذهب السجلات التقنية لخوادمنا (أي الطلبات وصلت ومتى وكيف انتهت) إلى <strong>ClickHouse</strong> الذي يحتفظ بها مدة محدودة. ولا يتلقى أيٌّ منهما اسمك ولا بريدك الإلكتروني ولا ملفات تعريف الارتباط ولا معاملات عناوين الويب.</p>
<p>استخدام UwUMat9 للمعلومات الواردة من واجهات Google، ومنها «YouTube API Services»، ونقلها إلى أي تطبيق آخر، يلتزم بـ <a href="https://developers.google.com/terms/api-services-user-data-policy" rel="noopener">سياسة بيانات مستخدمي خدمات Google API</a>، بما في ذلك متطلبات الاستخدام المحدود. ولا نستخدم هذه المعلومات إلا لتسجيل دخولك ولتقديم مزايا YouTube الموضّحة في البند 5. ولا نبيعها، ولا نستخدمها في الإعلانات، ولا في تطوير نماذج ذكاء اصطناعي أو تعلّم آلي عامة أو تحسينها أو تدريبها، ولا ننقلها إلى أي جهة لهذه الأغراض.</p>
<p><strong>المنصات التي تنشر عليها:</strong> حين تنشر يذهب المقطع ونصه إلى المنصة التي اخترتها: Meta (Facebook وInstagram)، أو Google (YouTube)، أو TikTok، أو Snap (Snapchat)، أو X، أو Pinterest، أو Vimeo، وتنطبق شروط كل منصة وسياسة خصوصيتها على ما يُنشر هناك (البند 5).</p>
<p><strong>الكاتب:</strong> الكاتب جزء من الخدمة، ويعمل على حسابنا نحن لدى <strong>Google</strong> (واجهة Gemini API)، ولا يُطلب منك أي مفتاح. ويعمل على كل مقطع وقصة تصنعهما تشغيلاتك من غير طلب آخر منك. للمقطع تذهب نسخة صغيرة منه، وصوته مع سطور الكلام المكتوب عليه، ولقطة واحدة منه، من محرّكك عبر خادمنا إلى Google: لتصحيح إملاء الكلام المكتوب عليه، ولكتابة السطر الذي يظهر عليه وكلماته للحسابات التي اخترتها، ولصنع صورته المصغّرة. وللقصة يذهب صوتها مع سطور الكلام المكتوب عليها لتصحيح إملائه، ونسخة صغيرة منها لكتابة السطر الذي يظهر عليها. وحين تطلب أنت أو عضو في مساحة عملك لديه الصلاحية، تذهب نسخة المقطع الصغيرة من جديد لكتابة كلمات جديدة أو لإيجاد اللحظة التي يُرسم منها غلاف سينمائي، وتذهب للغلاف لقطة واحدة أيضًا. ترسم Google الصورة المصغّرة أو الغلاف من اللقطة، ثم تقارن بينهما لتتحقق أن كل وجه بقي كما هو. عندما يطلب برنامج سمحتَ له أفضلَ اللحظات في فيديو، تُرسَل سطور الترجمة من مقطع قصير إلى نموذج الكتابة. ونحتفظ باللحظات المختارة وأسبابها القصيرة سبعة أيام. وهذا كل ما يُرسَل مما يخصّك: لا يذهب معه شيء تلقّيناه من واجهة أي منصة. ونطلب من Google ألّا تخزّن الطلبات، ونحذف النسخة التي رفعناها فور سماعها، وما تعذّر علينا حذفه تزيله Google بعد 48 ساعة. ولا نحتفظ بنسخة من المقطع ولا من صوته ولا من اللقطة. والسطر يُرسم داخل المقطع أو القصة، والصورة المصغّرة تبقى بجوار المقطع على خادم محرّكك. والكلمات تنتظرك مسودةً، أو تخرج مع المقطع حين تنشره أتمتة شغّلتها، والغلاف الذي طلبته يعود إلى شاشتك، لتقرأ وتعدّل وتنشر. ولا نحفظ الكلمات إلا مسودةً أو نصًّا لمقطع تنشره (البند 2)، ولا نحفظ الغلاف إلا حتى تأخذه المنصات التي تنشره عليها: يأخذه Instagram وYouTube بعد المقطع، ويأخذه الـ«Pin» المؤجَّل في موعده، فينتظر لها في مساحة التخزين لدينا ويُحذف فور انتهاء النشر. وكل صورة ترسمها Google تحمل علامة SynthID المائية الخفية من Google، التي تبيّن أنها صُنعت بالذكاء الاصطناعي. ونستعمل خدمة Google المدفوعة، وفق <a href="https://aistudio.google.com/docs/terms" rel="noopener">الشروط الإضافية لخدمة Gemini API</a>. وتقول تلك الشروط وقت كتابة هذه السياسة إن Google في الخدمة المدفوعة لا تستعمل ما يُرسَل ولا ما تردّه في تحسين منتجاتها، وإنها تحتفظ بسجلّ له مدة محدودة لكشف إساءة الاستعمال والوفاء بالتزاماتها القانونية.</p>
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
  const home = dataHomeWords(databasePhase(), apiHome())
  return (
    <SitePageShell>
      <BilingualProse en={CONTENT_EN(home.en)} ar={CONTENT_AR(home.ar)} />
    </SitePageShell>
  )
}
