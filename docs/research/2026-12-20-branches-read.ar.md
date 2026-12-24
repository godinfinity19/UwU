# قراية كل الفروع من الأقدم للأحدث، لحد 2026-12-19 (2026-12-20)

**ليه:** المالك (2026-12-20): «انت كدة أكدتلي انك مقريتش بقية الفروع … بتسلسل تدريجي من الأقدم للأحدث عشان تفهم كل حاجة لأخر نقطة الي هي انبارح». وكان عنده حق: مراجعتي لـV6 أجّلت بندين (R10 وR13) على سؤال ترخيص n8n، والسؤال ده متحسم في `ADR-080` من 2026-10-24 (`ME-252`).

**اتقرا إزاي:** 78 فرع على GitHub، منهم `main`. `main` فيه 808 commit: 274 اتعملوا عليه مباشرة (110 في يوليو، و26 في أغسطس، و129 في أكتوبر، و8 في نوفمبر، وواحد في ديسمبر)، و106 دمج جابوا 428 commit من 2026-10-22. ومن الـ77 الباقيين: 66 مدموجين بالكامل، و11 لأ (منهم فرعي والطلبين 129 و130 اللي هو فوقهم). قريت بالترتيب: عناوين الـ185 قرار، ونص القرارات اللي بتمس الخطة الجديدة كامل (`ADR-040`، `ADR-056`، `ADR-074`، `ADR-080`، `ADR-081`، `ADR-103`، و`n8n-licence-two-modes.md`)، وكل commit اتعمل على `main` مباشرة، وكل commit كود (feat وfix وrefactor وperf، 198 من 428) جه من الدمج، وكل commit في الفروع اللي مااندمجتش. جدول الدمج كله في الآخر.

## الحكاية في خمس فترات

1. **يوليو وأغسطس: «مصنع الريلز».** 9 يوليو الدستور (`ADR-001`) والهيكل وقاعدة البيانات متعددة المستأجرين من أول يوم (`ADR-010`). n8n على VPS بتاع Hostinger، و`media-worker` بـyt-dlp وffmpeg (والكوكيز وقتها، اللي اتمنعت بعدين نهائي). النشر على TikTok وYouTube وSnapchat وFacebook وInstagram من الداشبورد (`ADR-027`…`ADR-030`). سبع أنظمة تصميم ورا بعض (`ADR-019`…`ADR-036`) لحد «الجسر» اللي خلّى التبديل على مستوى الـtokens بس. 31 يوليو: المنظمات بقت حقيقية (عضويات ودعوات)، و`ADR-040`: الخطة «allowance» ورقم واحد بس متطبّق. أغسطس: `phase0-security` (بوابة الأسرار، وآلة الذاكرة، وأول اختبارات) على فرع لوحده لحد 22 أكتوبر.
2. **أكتوبر: من مصنع لطبقة تحكم.** 22 أكتوبر `phase0-security` اندمج، وOracle اتساب (`ADR-055`)، و`ADR-056` (سيرفر لكل عميل بنبيعه). 23 أكتوبر `ADR-061`: المصنع خرج من `main` لـ`archive/reels-factory`، والمنتج بقى طبقة تحكم (محركات وworkflows وتشغيلات وسيرفرات). نفس اليوم: Next 15 وReact 19، وMake محرك تاني، والكتابة للسيرفر بس (`ADR-066`، `ADR-068`)، والنشر من GitHub بالإيد (`ADR-059`). **23 و24 أكتوبر: ترخيص n8n.** `ADR-074` (السيرفر بتاعنا وn8n مقفول) وبعده `ADR-080` بقرار المالك: **وضعين، مُدار ومستقل**، مبنيين على خط «وصول العميل» في أسئلة n8n الشائعة، والتأكيد المكتوب من `license@n8n.io` عند المالك. و`ADR-081`: السيرفرات من Contabo عن طريق منفذ استضافة. وبعدها الموقع الجديد والهوية (`ADR-079`…`ADR-093`) والحالات الحية (`ADR-091`).
3. **نوفمبر: المنتج الأول.** 5 نوفمبر الإنتاج على حساب Cloudflare بتاع الشركة (`ADR-095`)، وخروج YouTube (`ADR-096`، `ADR-097`). 10 لـ13 نوفمبر الطلب 2: خدمة الميديا، والتشغيلات وتقدّمها، و`content-repost`، وبيئة التطوير (`ADR-101`، `ADR-102`)، و**`ADR-103`: كل workflow بيتقاس، وخطة العميل بتقبل اللي تقدر تشيله بس** (كلام المالك عن الـTiers، أصل نموذج الحقوق). 13 لـ29 نوفمبر الطلبات 13 لـ92: النشر من طبقة التحكم (Meta ثم YouTube وTikTok وSnapchat وX وPinterest وVimeo)، وصفحة Long to Shorts، والكاتب (`ADR-137`، `ADR-138`)، والمرونة (`ADR-140`)، وStoryX والأتمتة الكاملة (`ADR-141`…`ADR-143`).
4. **1 لـ18 ديسمبر: `claude/storyx` (الطلبات 95 لـ126).** هوية القناة، وخط Rubik، والأغلفة والهوك والثمبنيل، والـworkflow الواحد العميق اللي بيقود التشغيلة مرحلة مرحلة (`ADR-163`…`ADR-167`)، ومفيش batch (`ADR-160`)، ورفع المقاطع الكبيرة لـMeta (`ADR-170`…`ADR-172`). الإنتاج على `24d4150` من 18 ديسمبر.
5. **19 و20 ديسمبر.** `ADR-173` (YouTube مصدر رسمي، الطلب 128 للخطة و129 للكود)، و`ADR-174`…`ADR-176` (المهارات، وخيط لكل مهمة)، والطلب 130 (سور الـclaim، و`0032`، و`runtime/` أول Rust، `ADR-177` و`ADR-178`)، والخطة `NewVisionRust/` على `main` (`779dd64`)، وفرعي (`ADR-179`…`ADR-184`، و`0033`).

## الفروع اللي مااندمجتش، واحد واحد

| الفرع | التاريخ | فيه إيه | الحالة والمطلوب |
|---|---|---|---|
| `proto/live-statuses` | 2026-10-26، 1 | نموذج القياس بتاع `ADR-091` | مقصود يفضل برّه («never merged»). مفيش حاجة |
| `archive/channels-film` | 2026-10-27…28، 8 | فيلم CHANNELS (`ADR-094`) | أرشيف بقرار (`docs/ARCHIVE_CHANNELS_FILM.md`). مفيش حاجة |
| `UwU/objective-curran-f39d21` (الطلب 69) | 2026-11-25، 4 | تصليح `W-110`: فحص الكلاسات الميتة بيقرا بناء ومابيبنيش | مفتوح، و`W-110` لسه مفتوح على `main`. **سجلاته بتقفله كـ`CL-147`، و`main` إدّى `CL-147` لحاجة تانية**، فلازم ياخد رقم جديد ساعة الدمج |
| `claude/ui-gate-bar-rule` (الطلب 73) | 2026-11-26، 2 | تصليح `W-141`: بوابة التباين بتحكم على الكلام اللي على الشريط وهو في أغمق حالاته | مفتوح، و`CL-150` محجوز له على `main` |
| `UwU/wix-drag-drop-builder-66f5ae` | 2026-11-30، 4 | Penpot (`ADR-144`، اتشال) وبعده Onlook (`ADR-145`) و`ME-198` | مالوش طلب دمج، والأرقام محروقة على `main`. أداة تصميم الصفحات قرار المالك |
| Dependabot (الطلب 3) | 2026-11-12، 1 | `actions/checkout` v7 و`setup-node` v7 | تعديل GitHub Actions، بكلمة المالك بس |
| Dependabot (الطلب 107) | 2026-12-10، 1 | eslint من 8.57.1 لـ10.17.0 وglob | ده اللي بيشيل glob 7 بتاع `SEC-55`، بس قفزة اتنين major جنب `eslint-config-next` 15.5.28، فمحتاج lint يتشغّل عليه الأول |
| Dependabot (الطلب 108) | 2026-12-10، 1 | 13 تحديث روتيني (Sentry، supabase-js، framer-motion 11.18.2، PGlite 0.6.3، OpenNext، wrangler) | PGlite بيلمس حزام الـSQL، وframer-motion فاضل على 11.x زي `ADR-072` |
| `claude/youtube-official-source` (الطلب 129) | 2026-12-20، 20 | المرحلة 1 من YouTube الرسمي (YT-1…YT-10) | مستني مراجعة المالك ودمجه |
| `claude/v5-foundations` (الطلب 130) | 2026-12-20، 26 | `BUG-63`، و`0032`، و`runtime/` | مستني المالك. `0032` لازم ينزل الإنتاج قبل نشره |
| `claude/new-vision-rust` | 2026-12-20 | `ADR-179`…`ADR-184`، و`0033`، و`W-223` → `CL-198` | الفرع ده، فوق 130 |

## اللي غيّرته القراية دي

- **الوضعين متحسمين من 2026-10-24 (`ADR-080`)، والخطة الجديدة بتعيدهم بالتفصيل** (§6 «Take Full Control» و«Restore Managed Mode»، و§9 للـAI Builder)، و`ADR-182` بنى آلة الحالة بتاعتهم على فرعي: سيرفر واحد، يا مُدار يا مستقل، والتسليم بيلغي وصولنا الأول، والرجوع للإدارة بإعادة تثبيت نضيفة متأكد منها وموافقة صريحة. فـR10 وR13 في المراجعة اتعدّلوا: الترخيص مش عائق، والترتيب بيمشي بالمنتج.
- **فكرة الـTiers مش جديدة:** `ADR-103` (2026-11-12) بيقول إن كل workflow بيتقاس وليه أقل خطة تشيله. نموذج الحقوق الهجين (`ADR-185`) بيتبني فوقه وفوق `ADR-040` (رقم واحد متطبّق).
- **تصليحين جاهزين مااتدمجوش من نوفمبر** (`W-110` في الطلب 69، و`W-141` في الطلب 73)، وطلب منهم رقمه بيتصادم مع `main`. اتكتبوا في صفوفهم في `ISSUES.md`.
- **الطلب 107** هو أقرب طريق يقفل `SEC-55`، واتكتب في صفه.

## جدول الدمج في `main` بالترتيب

| التاريخ | الطلب | الفرع | commits | أول commit فيه |
|---|---|---|---|---|
| 2026-10-22 | — | `chore(merge): bring phase0-security into main — the secret g` | 10 | chore(security): a secret gate that cannot be waved through |
| 2026-10-22 | — | `feat(site,connections): show unbuilt engines locked with a S` | 5 | feat(engines): one registry for what is built and what is soon (PRD-8) |
| 2026-11-13 | #2 | `claude/akhbar-360b68` | 35 | feat(egress): an acceptance tool for a bought egress address; customer zero on Ubuntu, round 1 passed |
| 2026-11-14 | #13 | `claude/akhbar-360b68` | 5 | docs: content-repost is on production; the owner's trial and the deploy token's routes permission |
| 2026-11-14 | #14 | `UwU/fervent-haibt-2fe061` | 7 | chore(merge): take PR 13's registers as the base, so the ids of this work do not collide with SEC-50 and CL-10 |
| 2026-11-14 | #15 | `UwU/overrides-postcss-glob` | 2 | fix(deps): overrides for the seven alerts no release closes: postcss inside next, glob, minimatch |
| 2026-11-14 | #16 | `claude/meta-publishing` | 12 | feat(publishing): the tables, and Meta's sign-in and Reels behind one Graph client (ADR-107) |
| 2026-11-15 | #18 | `claude/publishing-live` | 4 | docs: SEC-50 closed, GitHub reads 0 open, 36 fixed, 0 dismissed after the three merges |
| 2026-11-15 | #19 | `claude/clips-true-clock` | 9 | fix(media): a section keeps the video's clock, so captions sit on the speech |
| 2026-11-15 | #20 | `claude/clips-player-live` | 1 | docs(registers): media 0.3's dashboard side is on production; 17, 18 and 19 merged, deployed, smoked by hand ( |
| 2026-11-15 | #21 | `claude/miro-pages` | 1 | feat(pages): Processing, the clips module and Publishing, from the owner's Miro board (ADR-113) |
| 2026-11-15 | #22 | `claude/miro-pages-live` | 1 | docs(registers): the board's three pages are on production; merged, deployed, smoked by hand (ADR-113, INF-19) |
| 2026-11-16 | #23 | `claude/long-to-shorts-page` | 6 | feat(workflows): Long to Shorts gets its own page, a setup window, a tour and a kept request (ADR-114) |
| 2026-11-16 | #24 | `claude/long-to-shorts-live` | 1 | docs(registers): the pages of Long to Shorts are on production; merged, deployed, smoked by hand (ADR-114, INF |
| 2026-11-16 | #25 | `claude/deploy-time-limit` | 1 | ci(deploy): the Deploy job may run 55 minutes, where it was cut off at 40 (W-84) |
| 2026-11-16 | #26 | `claude/publish-clip-length` | 3 | docs(registers): the first publish stops at the clip door on n8n 2.x (BUG-30, ME-119) |
| 2026-11-16 | #27 | `claude/publish-clip-length-live` | 1 | docs(registers): the publishing fix is on production at af7e56a (BUG-30, INF-19) |
| 2026-11-16 | #28 | `claude/reel-published-state` | 1 | fix(publishing): a Facebook Reel reads as published only once Meta has published it (BUG-31) |
| 2026-11-16 | #29 | `claude/meta-refusal-words` | 1 | fix(publishing): Meta's reason for refusing a clip reaches the server's log (BUG-32) |
| 2026-11-16 | #30 | `claude/meta-app-live` | 1 | docs(registers): the Meta app is Live, so its posts reach people (INF-21, ME-123) |
| 2026-11-16 | #31 | `claude/instagram-second-send` | 1 | fix(publishing): an Instagram file Meta refuses is sent once more, and its container kept (BUG-32) |
| 2026-11-17 | #32 | `UwU/major-project-modification-e202a5` | 1 | feat(long-to-shorts): the page wears its platforms, its pictures rendered in Blender (ADR-116) |
| 2026-11-17 | #33 | `claude/lts-gate-fix` | 2 | fix(long-to-shorts): its panes fade as panes, and it hydrates under reduced motion (CL-119, CL-120) |
| 2026-11-18 | #35 | `claude/publish-options` | 4 | docs: Long to Shorts' platform page is on production (ADR-116, CL-119, CL-120) |
| 2026-11-18 | #36 | `claude/publish-youtube-tiktok` | 14 | feat(publishing): YouTube and TikTok, through one channel per platform (ADR-118) |
| 2026-11-18 | #37 | `claude/production-2026-11-18` | 2 | docs(records): production runs e72bb21, so the picture's place and the shadows wait for 92875e0 to ship |
| 2026-11-18 | #38 | `claude/publish-window-redesign` | 15 | fix(long-to-shorts): the speaker inside X's and TikTok's pictures can be seen, and a test measures the pixels |
| 2026-11-19 | #39 | `claude/production-9ea9109` | 1 | docs(records): production runs 9ea9109, pull request 38 merged and deployed at the owner's word |
| 2026-11-19 | #40 | `claude/motion-kit` | 10 | feat(ui): official logos, the partners band and the first motion parts (ADR-124) |
| 2026-11-19 | #41 | `claude/production-6d43088` | 2 | refactor(ui): the gate's field tags are FIELD_TAGS, so the graph stops tying it to the session log's lint |
| 2026-11-19 | #42 | `claude/partners-wall` | 1 | feat(site): the partners page is one wall of logos, every partner at one weight (ADR-125) |
| 2026-11-20 | #43 | `claude/production-496fab9` | 5 | test(ui): the gate holds every row of logos to one size on the page itself (ME-153) |
| 2026-11-20 | #44 | `claude/tiktok-drafts` | 6 | docs(records): the Google verification video, the first real YouTube upload, and Orbit's description |
| 2026-11-21 | #46 | `claude/production-12db945` | 1 | docs(records): production runs 12db945, TikTok drafts live; Google's review in progress |
| 2026-11-21 | #47 | `claude/google-signin-security` | 8 | fix(auth): no dead Google button, sign-in failures said, no cross-site sign-out |
| 2026-11-21 | #49 | `claude/snap-x-records` | 12 | docs(records): production runs 3b28467 |
| 2026-11-21 | #50 | `claude/youtube-held-schedule` | 3 | fix(publishing): a YouTube video for later waits with the control plane (BUG-38) |
| 2026-11-21 | #51 | `claude/scope-words-truth` | 3 | fix(publishing): the scope words promise no picture the sign-in never reads (BUG-39) |
| 2026-11-21 | #45 | `dependabot/npm_and_yarn/app/next-15.5.29` | 1 | chore(deps): Bump next from 15.5.28 to 15.5.29 in /app |
| 2026-11-21 | #53 | `claude/reviews-records` | 1 | docs(records): production runs 72db9f4, SEC-52 closed as CL-140, the review requests' state (PRD-36) |
| 2026-11-23 | #54 | `claude/observability-sentry-clickstack` | 4 | feat(observability): error reporting with Sentry and kept Worker logs, switched on by configuration (ADR-130) |
| 2026-11-23 | #55 | `claude/sentry-errors-only` | 2 | fix(observability): errors only, read in Sentry's code, and a UI check that loads (ME-177, ME-178, ME-179) |
| 2026-11-23 | #56 | `claude/records-afa8b58-deploy` | 1 | docs(records): production runs afa8b58, error reporting is live (ADR-130) |
| 2026-11-23 | #57 | `claude/logs-r2-clickhouse` | 1 | docs(logs): the Worker's logs land in R2, and ClickHouse reads them only when asked (ADR-132) |
| 2026-11-23 | #58 | `claude/no-logpush` | 1 | chore(logs): no Logpush; the Worker's logs stay with Cloudflare (ADR-133) |
| 2026-11-23 | #59 | `claude/bug-32-tally` | 1 | docs(issues): count Instagram's refusals from the table (BUG-32, ME-181) |
| 2026-11-24 | #60 | `claude/bug-32-experiment` | 1 | docs(issues): the refused Instagram clip went up when sent again at once (BUG-32) |
| 2026-11-24 | #61 | `claude/run-guards` | 7 | fix(clips): start a video once while its run waits or works (BUG-40) |
| 2026-11-24 | #62 | `claude/records-69a0dd8-deploy` | 1 | docs(issues): the deploy of 69a0dd8 stopped on a clip player's Escape, and the tunnel's rule is live |
| 2026-11-25 | #63 | `claude/clip-player-controls` | 3 | fix(clips): play a clip through controls of our own, so Escape closes its window from any of them |
| 2026-11-25 | #64 | `claude/integrations-catalogue` | 4 | feat(publishing): list Vimeo, Dailymotion, Reddit and Rumble as soon, drawn from their owners' marks |
| 2026-11-25 | #65 | `claude/records-2133306-deploy` | 1 | docs(records): pull requests 63 and 64 merged; GitHub refused the deploy for the account's billing (INF-34) |
| 2026-11-25 | #66 | `claude/records-0027-production` | 1 | docs(records): migration 0027 is on production |
| 2026-11-25 | #67 | `claude/records-caba498-deploy` | 1 | docs(records): production runs caba498; GitHub billing fixed (INF-34 -> CL-146) |
| 2026-11-26 | #68 | `claude/editor-room-gemini` | 3 | feat(editor): a clip's words written for each platform, behind one port (ADR-137) |
| 2026-11-26 | #70 | `claude/records-3c89650-deploy` | 1 | docs(records): production runs 3c89650, the writer and its privacy line |
| 2026-11-26 | #71 | `claude/automation-decisions` | 1 | docs(decisions): how full automation publishes, the owner's answers (ADR-139) |
| 2026-11-26 | #72 | `claude/records-google-verified` | 1 | docs(records): Google verified the YouTube scopes (W-120 -> CL-149) |
| 2026-11-27 | #74 | `claude/automation-decisions-2` | 1 | docs(decisions): retries, the fallback seat and the source list (ADR-139 amendment) |
| 2026-11-27 | #75 | `claude/automation-decisions-3` | 1 | docs(decisions): the error's page and no silent error (ADR-139 amendment) |
| 2026-11-27 | #76 | `claude/resilience-adr-140` | 1 | docs(decisions): the eleven protections and where each lives (ADR-140) |
| 2026-11-27 | #77 | `claude/storyx` | 11 | feat(media): stories in two styles, a highlight thirty seconds to the frame (StoryX, slice 1) |
| 2026-11-28 | #78 | `claude/storyx` | 11 | feat(editor): a story's hook line, written from the story alone (StoryX, slice 9) |
| 2026-11-28 | #79 | `claude/storyx` | 1 | fix(media): the test-name guard reads new files before their first commit |
| 2026-11-28 | #80 | `claude/storyx` | 1 | ci(deploy): the live-credential scan skips two test files while their commits are in its range |
| 2026-11-28 | #81 | `claude/storyx` | 1 | fix(media): the name guard reads every file, not only Python |
| 2026-11-28 | #82 | `claude/storyx` | 1 | ci(deploy): the scan's skip covers ISSUES.md while f5ae0c5 is in its range |
| 2026-11-28 | #83 | `claude/storyx` | 1 | ci(deploy): the one-deploy skip comes out, and the records of 0622fcb and media 0.5.0 |
| 2026-11-28 | #84 | `claude/storyx` | 5 | feat(automation): a source channel's videos, kept once and read from YouTube with the verified read scope (sli |
| 2026-11-28 | #85 | `claude/storyx` | 1 | fix(automation): the two upserts say why they carry no org filter |
| 2026-11-28 | #86 | `claude/storyx` | 1 | docs(automation): production runs 7e57b2b, Full StoryX with its privacy sentences |
| 2026-11-29 | #87 | `claude/storyx` | 1 | feat(long-to-shorts): the channel's videos get a tab of their own |
| 2026-11-29 | #88 | `claude/storyx` | 1 | docs(long-to-shorts): production runs d6fde16, the channel's videos tab |
| 2026-11-29 | #89 | `claude/storyx` | 7 | feat(pipeline): clip drafts and the request composer (migration 0029) |
| 2026-11-29 | #90 | `claude/storyx` | 1 | docs(pipeline): phase 2 on production: migration 0029 and the deploy of 103f2cd |
| 2026-11-29 | #91 | `claude/storyx` | 1 | docs(owner-tasks): the writer's key was saved on 2026-11-27 (د-٥٨) |
| 2026-11-30 | #92 | `claude/storyx` | 1 | docs(issues): where the Snap, TikTok and YouTube quota submissions stand on 2026-11-30 |
| 2026-12-05 | #95 | `claude/storyx` | 15 | feat(publishing): show a connected YouTube channel by its face, name and handle; require both scopes |
| 2026-12-05 | #96 | `claude/storyx` | 5 | fix(ui): what the deploy's UI gate found on the Long to Shorts page |
| 2026-12-05 | #97 | `claude/storyx` | 1 | docs(records): production runs c8dd50c, the critique round and the gate's fixes |
| 2026-12-05 | #98 | `claude/storyx` | 2 | feat(editor): the cinematic cover, kept covers, and the writer on the platform's key |
| 2026-12-05 | #99 | `claude/storyx` | 2 | test(ui-check): one lane by default, two on a machine with room |
| 2026-12-05 | #100 | `claude/storyx` | 2 | test(ui-check): count frames for focus to come back, as the product does |
| 2026-12-05 | #101 | `claude/storyx` | 1 | docs(records): production runs e95db96; two lanes taken back (ME-202) |
| 2026-12-05 | #102 | `claude/storyx` | 1 | docs(records): migration 0031 applied to production |
| 2026-12-05 | #103 | `claude/storyx` | 1 | ci(deploy): the job may run for 75 minutes, not 55 |
| 2026-12-09 | #105 | `claude/storyx` | 23 | docs(records): the montage engine's three points, measured on customer zero |
| 2026-12-10 | #106 | `claude/storyx` | 13 | docs(records): production runs f447681; Google's form read for the reviewer's account (INF-36); SEC-54's title |
| 2026-12-15 | #109 | `claude/storyx` | 35 | docs(records): production runs 2f48c4e, the seven follow-ups of ADR-157 |
| 2026-12-15 | #110 | `claude/storyx` | 2 | feat(long-to-shorts): each clip's thumbnail is designed, painted and lettered inside the n8n workflow (ADR-167 |
| 2026-12-15 | #111 | `claude/storyx` | 1 | fix(media): the thumbnail's typesetting tests skip again on a machine without ffmpeg (ME-231) |
| 2026-12-15 | #112 | `claude/storyx` | 2 | fix(memory): a merge no longer counts as code the records missed (BUG-56 -> CL-185) |
| 2026-12-15 | #113 | `claude/storyx` | 2 | test(media): the refetch test hears only the clips kind's pause, and the cleaner's serve test stops its loop ( |
| 2026-12-15 | #114 | `claude/storyx` | 2 | feat(publishing): a clip a Reel refuses goes to a Facebook Page as a Page video (PRD-37) |
| 2026-12-16 | #115 | `claude/storyx` | 4 | fix(clips): follow a run over GET with a time limit and retries, resend an unanswered publish, tell both to Se |
| 2026-12-16 | #116 | `claude/storyx` | 7 | docs: production runs c6bf2a8 (Deploy run 49682102465), INF-19 again, smoke 13 of 13 |
| 2026-12-16 | #117 | `claude/storyx` | 2 | fix(ui-check): a page whose look throws is looked at once more (W-195) |
| 2026-12-17 | #119 | `claude/storyx` | 4 | docs: production runs 27f476c (Deploy run 49704430131, attempt 2), INF-19 again, smoke 13 of 13 |
| 2026-12-17 | #120 | `claude/storyx` | 4 | fix(publishing): Meta's upload past 95 MiB cuts each request on purpose and goes on from Meta's count (BUG-61) |
| 2026-12-17 | #122 | `claude/storyx` | 3 | fix(publishing): ask Meta after the request that carries a clip's end, and say where every send was lost (BUG- |
| 2026-12-17 | #123 | `claude/storyx` | 2 | chore(deps): vite 8.3.8 and semver 7.8.6 and 6.3.2 for Dependabot alerts 52 to 54 (SEC-57) |
| 2026-12-17 | #124 | `claude/storyx` | 2 | fix(observability): send a message to Sentry as its words, not an exception named after a minified frame (BUG- |
| 2026-12-18 | #125 | `claude/storyx` | 2 | fix(publishing): Meta fetches a clip no request may carry from a short-lived address of ours (BUG-61, ADR-172) |
| 2026-12-18 | #126 | `claude/storyx` | 2 | fix(publishing): answer Meta's Range probe with 206, and make an Instagram container from the clip's address ( |
| 2026-12-20 | #127 | `docs/youtube-official-plan` | 1 | docs: YouTube as an official source, planned and handed to the next agent (ADR-173, ADR-174) |
| 2026-12-20 | #128 | `docs/youtube-official-plan` | 1 | docs(handover): GitHub access by a fine-grained token, no connector |
