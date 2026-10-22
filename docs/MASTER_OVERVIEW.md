# الدليل الشامل — UwUMat9 · UWUMAT3 (Engine-Agnostic Automation Broker OS)

> **⚠️ حالة الملف (2026-10-22):** هذا الدليل لقطة من الكود قبل أكتوبر. منذ ذلك تغيّر: الاستضافة صارت
> Cloudflare Workers، وفُصل النطاقان، وصار الافتراضي إنجليزيًا (`PRD-9`)، و**لا يوجد سيرفر `n8n` يعمل**
> فالمصنع والنشر والجدولة الموصوفة بالأسفل متوقفة (`INF-9`، `ADR-055`). عند التعارض: `ISSUES.md` ثم الكود.
> **قرارات المالك 2026-10-22:** `n8n` يشتغل على سيرفر لكل عميل نبيعه ومنصّتنا تديره (`ADR-056`) · الإنجليزي أساسي
> والعربي كامل (`ADR-057`) · اللي مش مبني يظهر مقفول بشارة «قريبًا» (`ADR-058`). و`phase0-security` اندمج في `main`.
>
> **تحديث الهوية المعمارية (2026-10-16 — `ADR-054`، كان رقمه `ADR-045` قبل 2026-10-22 — و `REMASTER-PLAN/UWUMAT3-BROKER-MASTER-PLAN.ar.md`):**
> * **هوية المشروع:** المنصة هي **سمسار ونظام تشغيل أتمتة ذكي ومستقل (Engine-Agnostic Automation Broker)** يخدم أصحاب البيزنس (سوبرماركت، محلات، شركات، صناع محتوى، ومحترفين).
> * **استقلالية المنصة:** المنصة الأساسية (`app/` المرفوعة على **Cloudflare Workers** عبر `uwumat9.com` و `dashboard.uwumat9.com`) **لا تعتمد على `n8n` لتعمل**، بل تتحكم في محركات الأتمتة الخارجية (**`n8n`**, **`Zapier`**, **`Albato`**, **`Make`**) عبر الـ API الرسمي، وتشتري السيرفر للعميل وتثبت له القالب المناسب، وتوجه له الصلاحيات عبر فتحات بديلة (**Google Cloud / Microsoft / AWS / Meta / ERP / المتاجر**) مع مساعد ذكي مبني على **RAG (`pgvector`)**. *(اتجاه لا كود: المبني فعلًا موصّل `n8n` واحد — `PRD-8`.)*
> * **وضع قالب "Reels Factory" الموثق بالأسفل:** هو **القالب الأول** داخل كتالوج المنصة، وملحقاته (`media-worker`, `ffmpeg`, `Chromium`) هي ملحقات تُثبت حسب الطلب فقط للعميل الذي يفعّل هذا القالب. بيئة الاختبار (`Testbed`) **غير موجودة حاليًا** — سيرفر أوراكل اتلغى (`ADR-055`).
>
> ---
>
> **ده الملف المرجعي للمشروع كله.** بيشرح الفكرة، ومسار الشغل من أول ما تضغط زرار لحد ما الفيديو يطلع على المنصة، ومرتّب حسب الوظيفة من البداية للنهاية.
>
> **قاعدة الملف ده:** كل حاجة مكتوبة هنا مأخوذة من الكود نفسه، ومعاها مكان الكود بالظبط (`ملف:سطر`). أي حاجة مكتوبة في الخطط بس ومش موجودة في الكود مكتوبة صراحةً في **§١٠**.
>
> آخر تحديث: 2026-07-17 · مبني على قراءة الكود، مش على الدوكيومنتيشن القديم.
>
> ⚠️ **لقطة بتاريخ 2026-07-17 — مش محدَّثة بعدها.** اللي اتغيّر من وقتها ومش
> مكتوب هنا: الجدولة المجدولة والنشر الفعلي (فيسبوك/إنستجرام/تيك توك/سناب/ثريدز)،
> إعادة تصميم صفحة الاتصالات بالكامل (ثلاثة وجوه للحاوية)، المؤسسات والمجموعات
> (0013/0014)، وتدوير مفتاح التشفير. **عند أي تعارض بين ده وبين الكود:
> الكود هو الحقيقة، و`docs/PRD.md` + `ISSUES.md` هما المرجع المتحرك.**

---

## ١. الفكرة (قالب مصنع الريلز — القالب الأول في المنصة)

### إيه ده بالظبط؟

**Reels Factory** هو **أول قالب وورك فلو متكامل داخل منصة السمسار UwUMat9**. الفكرة في جملة واحدة:

> بتديله فيديو يوتيوب طويل وأفقي (landscape)، وهو بيطلعلك منه **٣ مقاطع عمودية (9:16)** جاهزة للنشر — الذكاء الاصطناعي بيختار أحسن ٣ لحظات، والسيرفر بيقصها ويحسّنها، وانت بتراجع وتوافق وتنشر بضغطة زرار.

### المشكلة اللي بيحلها

| المشكلة | الحل في المشروع |
|---|---|
| قص الريلز يدوي بياخد ساعات لكل فيديو | Gemini بيقرا النص كله ويختار أحسن ٣ لحظات أوتوماتيك |
| المونتاج (قص + تحسين صوت وصورة) محتاج برامج ووقت | سلسلة `ffmpeg` واحدة بتعمل كل حاجة على السيرفر |
| رفع المقاطع لكل منصة يدوي | زرار نشر واحد لكل منصة، و`n8n` بيرفع |
| مفيش مكان واحد تشوف فيه كل حاجة | داشبورد عربي واحد فيه كل المقاطع وحالتها |

### مين بيستخدمه؟

**مالك واحد** (single-owner). المشروع دلوقتي **مؤسسة واحدة (org) ثابتة** — الـ `org_id` مكتوب صراحةً في الكود كـ `00000000-0000-0000-0000-000000000001` في ٧ أماكن مختلفة (منها `n8n/workflows/build-unified.mjs:18` و `supabase/migrations/0002_rls.sql:82`). القرار ده متسجّل في **ADR-010** (`DECISIONS.md:80-86`): «سكيما جاهزة للـ multi-tenant، لكن نسخة ١ بمؤسسة واحدة».

### ⚠️ تصحيح مهم في التسمية

`README.md:3` و `ROADMAP.md:4-9` بيسمّوا المشروع **«ERP/CRM»** بيدير «عملاء ومشاريع». **ده مش دقيق.** مفيش أي جدول للعملاء أو المشاريع في أي migration. `ROADMAP.md:15` نفسه بيقول «Phase 2 — Core ERP/CRM — status: not started».

**اللي موجود فعلاً:** خط إنتاج مقاطع + ناشر (publisher) لمؤسسة واحدة. خليك على التوصيف ده لما تشرح المشروع لحد.

### التقنيات

| الطبقة | التقنية | المكان |
|---|---|---|
| الداشبورد | Next.js 14 App Router, TypeScript, Tailwind | `app/` |
| الأوركستريشن | n8n (workflow واحد موحّد) | `n8n/workflows/build-unified.mjs` |
| معالجة الميديا | Node + `yt-dlp` + `ffmpeg` | `media-worker/` |
| قاعدة البيانات | Supabase (Postgres + Auth + RLS) | `supabase/` |
| تخزين الفيديو | Cloudflare R2 (والبديل Supabase Storage) | `media-worker/s3.mjs` |
| الذكاء الاصطناعي | Gemini (`gemini-flash-latest`) | جوّه n8n |

**الكود بالإنجليزي، الواجهة بالعربي RTL** (`README.md:3-5`).

---

## ٢. الصورة الكبيرة

### المخطط الكامل: من الفيديو المصدر لحد المنصة

```mermaid
flowchart TD
    subgraph UI["1. Dashboard - dashboard.uwumat9.com"]
        A1["Button: process latest"]
        A2["Form: paste YouTube URL"]
    end

    subgraph N8N["2. n8n - ONE unified workflow"]
        R1["/webhook/latest"]
        R2["Pick latest >= 300s"]
        W1["/webhook/clip-job"]
        D1["Dedup + landscape guard"]
        D2["Claim source_videos"]
        G1["Gemini: pick 3 moments"]
        G2["Parse + repair JSON"]
        C1["Fan-out: 3x POST /clip"]
        K1["Keep good clips"]
        S1["Save draft clips"]
    end

    subgraph MW["3. media-worker container"]
        M1["yt-dlp download"]
        M2["Encode mutex"]
        M3["ffmpeg 1080x1920 CRF17"]
        M4["Thumbnail 540x960"]
        M5["Upload SigV4"]
    end

    subgraph STORE["4. Storage + DB"]
        R2S[("Cloudflare R2")]
        DB[("Supabase Postgres")]
    end

    subgraph REVIEW["5. Human review"]
        V1["Pipeline page"]
        V2["Approve / Reject"]
        V3["Publish button"]
    end

    subgraph PUB["6. Publish"]
        P1["/webhook/publish"]
        P2["Switch on platform"]
        P3["YouTube upload - private"]
        P4["TikTok FILE_UPLOAD - inbox"]
    end

    A1 --> R1 --> R2 --> W1
    A2 --> W1
    W1 -->|"POST /download"| M1
    M1 -->|"source.mp4 + VTT"| D1
    D1 --> D2 --> G1 --> G2 --> C1
    C1 --> M2 --> M3 --> M4 --> M5 --> R2S
    C1 --> K1 --> S1 --> DB
    DB --> V1 --> V2 --> V3 --> P1
    R2S -.->|"presigned URL 1h"| V1
    P1 --> P2
    P2 -->|"platform=youtube"| P3
    P2 -->|"platform=tiktok"| P4
    P3 --> DB
    P4 --> DB
```

**اقرا المخطط كده:**

1. **الداشبورد** فيه مدخلين بس: زرار «معالجة آخر فيديو» أو لصق رابط يوتيوب.
2. **n8n** هو المايسترو — **workflow واحد** فيه ٣ مداخل (webhooks) منفصلة.
3. **media-worker** هو العامل الشغّال: بينزّل بـ `yt-dlp` وبيقص بـ `ffmpeg`.
4. **التخزين** — الفيديو في R2 (خاص)، والبيانات في Postgres.
5. **المراجعة** — انت بتشوف المقاطع وتوافق أو ترفض. **مفيش نشر أوتوماتيك.**
6. **النشر** — n8n بيوجّه حسب المنصة.

### الملاحظة الأهم في المعمارية

**كل الفيديوهات خاصة (private).** الـ bucket اسمه `clips` وهو `public = false` (`supabase/migrations/0006_clips_dashboard.sql:18-20`). المتصفح **عمره ما بياخد لينك مباشر** — بياخد **رابط موقّع صلاحيته ساعة واحدة** بس (`SIGN_TTL_SECONDS = 60 * 60` في `app/src/lib/data/clips.ts:18`).

---

## ٣. الأساس: البيانات والأمان

### ٣.١ الجداول

فيه **١٩ جدول** في ٧ migrations. بس **١٢ منهم بيتلمسوا من الكود**. الباقي (٧) سكيما فاضية.

| الجدول | الملف | بيستخدم؟ | بيعمل إيه |
|---|---|---|---|
| `profiles` | `0001_schema.sql:10` | ✅ | ربط `auth.users` بالـ `org_id` |
| `content_profile` | `0001_schema.sql:23` | ✅ | سياق المحتوى (المجال، الجمهور، النبرة) |
| `settings` | `0001_schema.sql:42` | ⚠️ جزئي | بيتكتب بس **مش بيتقرا** في الـ pipeline |
| `ideas` + `idea_platforms` | `0001_schema.sql:57,73` | ✅ | ٥ أفكار seeded |
| `tools` | `0001_schema.sql:84` | ✅ | ٣٣ أداة |
| `cost_scenarios` | `0001_schema.sql:101` | ✅ | ٤ سيناريوهات تكلفة |
| `sources` | `0001_schema.sql:114` | ❌ | **مفيش أي كود بيقراه أو يكتبه** |
| `source_videos` | `0001_schema.sql:124` | ✅ | الفيديو المصدر + منع التكرار |
| `clips` | `0001_schema.sql:139` | ✅ | **قلب المشروع** |
| `platform_accounts` | `0001_schema.sql:158` | ❌ | **صفر مراجع في الكود** |
| `posts` | `0001_schema.sql:172` | ✅ | المنشورات الناجحة |
| `metrics` | `0001_schema.sql:187` | ❌ | **صفر مراجع** |
| `reports` | `0001_schema.sql:202` | ❌ | **صفر مراجع** |
| `jobs` | `0001_schema.sql:214` | ❌ | **صفر مراجع** — الحالة بتتقرا من n8n مباشرة |
| `agent_chats` + `agent_actions` | `0001_schema.sql:227,239` | ❌ | **صفر مراجع** |
| `n8n_connections` | `0003_n8n_connections.sql:7` | ✅ | عنوان n8n + الأسرار |
| `org_secrets` | `0005_org_secrets.sql:19` | ✅ | **الخزنة المشفّرة** |

كل صف في أي جدول شكله واحد (`0001_schema.sql:2-3`): `id uuid` + `org_id uuid not null` + `created_at` + `updated_at`.

> **ملاحظة:** مفيش جدول اسمه `orgs` أصلاً، و`org_id` **مالوش foreign key** في أي جدول.

### ٣.٢ دورة حياة المقطع (clips) — أهم آلة في المشروع

```mermaid
stateDiagram-v2
    [*] --> draft: n8n saves clip
    draft --> approved: owner approves
    draft --> rejected: owner rejects
    rejected --> draft: owner resets
    approved --> draft: owner resets
    approved --> scheduled: publish - guarded CAS
    scheduled --> approved: revert - n8n not ok
    scheduled --> approved: revert - reconciler
    scheduled --> published: n8n ONLY
    scheduled --> draft: owner cancels
    published --> [*]
    failed --> draft: owner resets
    note right of failed
        NEVER written by any code
        dead branch in the UI
    end note
    note right of scheduled
        optimistic flag, not a queue
        no real scheduling exists
    end note
```

**الحالات الست** معرّفة في `0001_schema.sql:152` وموسّعة بـ `rejected` في `0006_clips_dashboard.sql:12-15`، ومتطابقة في TypeScript في `app/src/types/db.ts:147`.

**مين بيكتب إيه — ده الجدول اللي لازم تحفظه:**

| الانتقال | مين بيعمله | الكود |
|---|---|---|
| → `draft` | **n8n بس** | `build-unified.mjs:353` |
| `draft` → `approved` / `rejected` | **انت** (الداشبورد) | `clips.ts:117-121` → `setClipStatus` (`clips.ts:124`) |
| أي حالة → `draft` (رجوع) | **انت** | نفس الماب فوق |
| `approved` → `scheduled` | **الداشبورد** (بوابة محروسة) | `pipeline/actions.ts:86` |
| `scheduled` → `published` | **n8n بس** | `build-unified.mjs:647` (يوتيوب) · `:916` (تيك توك) |
| `scheduled` → `approved` (تراجع) | الداشبورد أو المصحّح | `actions.ts:95` · `reconcile.ts:153` |

**البوابة المحروسة (الفكرة الذكية هنا):**

`setClipStatusIfCurrent` في `clips.ts:139-155` مش تحديث عادي — بيضيف `.eq('status', from)` قبل التحديث ويرجّع هل الصف اتغيّر فعلاً ولا لأ:

```ts
.eq('status', from)   // clips.ts:151
.select('id')         // clips.ts:152
```

**ليه ده مهم؟** ده بيعمل حاجتين مرة واحدة:
1. **مستحيل تنشر مقطع مش معتمد** — حتى لو حد زوّر الفورم، السيرفر بيرفض (`actions.ts:84-85` بيقول ده صراحةً).
2. **مستحيل تنشر مرتين** — الضغطة التانية بتلاقي الحالة بقت `scheduled` فبتترفض.

### ٣.٣ الخزنة المشفّرة (`org_secrets`)

كل الأسرار (١٨ مفتاح) بتتخزّن **مشفّرة**. الحماية ٤ سطور بس في `0005_org_secrets.sql:38-41`:

```sql
alter table public.org_secrets enable row level security;
revoke all on public.org_secrets from public;
revoke all on public.org_secrets from anon;
revoke all on public.org_secrets from authenticated;
```

**RLS شغّال بـ صفر policies.** في Postgres ده معناه: **مفيش أي صف يبان لأي حد**. حتى لو حد سرق توكن مستخدم + المفتاح العام، هيلاقي `401 permission denied`. (`SECURITY.md:31` بيقول ده اتجرّب فعلاً.)

**شكل التشفير** — `app/src/lib/crypto/encryption.ts`:

| العنصر | القيمة | السطر |
|---|---|---|
| الخوارزمية | `aes-256-gcm` | `:12` |
| الـ IV | `12` بايت، **جديد عشوائي كل مرة** | `:13`, `:22` |
| الصيغة | `v1.<iv>.<authTag>.<data>` كله `base64url` | `:14-17` |
| المفتاح | `TOKEN_ENCRYPTION_KEY` — **٣٢ بايت بالظبط** أو بيرمي error | `env.ts:95-105` |

الفاصل نقطة (`.`) آمن لأن أبجدية `base64url` مفيهاش نقطة.

> ⚠️ **خطر حقيقي:** لو غيّرت `TOKEN_ENCRYPTION_KEY`، **كل الأسرار المخزّنة بتبقى غير قابلة للفك** ولازم تدخلها تاني. (`ROADMAP.md:115`)

### ٣.٤ الأمان (RLS) — والثغرة اللي لازم تعرفها

الآلية: دالة `auth_org_id()` (`0002_rls.sql:9-17`) بتجيب `org_id` بتاع المستخدم الحالي، وكل جدول عنده policy: `org_id = public.auth_org_id()`.

> 🔴 **ثغرة حقيقية ومفتوحة:** التريجر `handle_new_user()` (`0002_rls.sql:73-91`) بيدّي **أي حد يعمل حساب جديد** الـ `org_id` بتاعك بالظبط (`:82`) وبدور **`owner`** (`:86`). وصفحة التسجيل مفتوحة للعامة (`login/actions.ts:82`).
>
> **يعني: أي حد يسجّل → يشوف ويعدّل كل مقاطعك وإعداداتك.** الـ RLS شغّال صح — المشكلة في السياسة نفسها مش في السباكة. وعمود `profiles.role` متخزّن بس **محدش بيقراه** في أي مكان.

---

## ٤. المرحلة ١: من فين بييجي الفيديو

### ٤.١ المدخلان

```mermaid
flowchart LR
    B1["Button: process latest"] --> SA1["processLatest()"]
    B2["Input: YouTube URL"] --> SA2["startClipJob(url)"]
    SA1 --> T["PipelineTrigger port"]
    SA2 --> T
    T --> AD["N8nPipelineTrigger adapter"]
    AD -->|"POST /webhook/latest + x-rf-secret"| L["Resolver branch"]
    AD -->|"POST /webhook/clip-job + x-rf-secret"| CJ["Clip-job branch"]
    L -->|"re-dispatch over HTTP"| CJ
```

| # | المدخل | الزرار | الـ action | الـ payload |
|---|---|---|---|---|
| أ | «معالجة آخر فيديو» | `pipeline-controls.tsx:35` | `actions.ts:68` | `{}` — **فاضي تماماً** |
| ب | «من رابط محدّد» | `pipeline-controls.tsx:51-60` | `actions.ts:61-65` | `{ url }` |

الاتنين بيعدّوا على **بوابة واحدة**: الـ port `PipelineTrigger` (`app/src/lib/n8n/types.ts:23-30`) وتنفيذه الوحيد `N8nPipelineTrigger` (`n8n-pipeline.ts:34`).

**الحماية:** هيدر `x-rf-secret` (`n8n-pipeline.ts:31`) قيمته من الخزنة تحت مفتاح `pipeline_webhook_secret` (`vault.ts:24`)، مع timeout **١٥ ثانية** (`n8n-pipeline.ts:32`).

### ٤.٢ الـ Resolver (فرع «آخر فيديو»)

٥ عقد بالترتيب (`build-unified.mjs:459`):

| العقدة | بتعمل إيه | السطر |
|---|---|---|
| `Trigger (latest)` | استقبال | `:395` |
| `List uploads` | `GET youtube/v3/playlistItems` — آخر **١٥** فيديو من `UUMb8D-kvUJQz8wT3yEeWHjg` | `:396-410` |
| `Get durations` | `GET youtube/v3/videos` — المدد بصيغة ISO-8601 | `:411-425` |
| `Pick latest landscape` | فلترة + ترتيب + اختيار | `:426-433` |
| `Dispatch to pipeline` | `POST /webhook/clip-job` — **بينده على نفسه** | `:434-455` |

> ⚠️ **العقدة `Pick latest landscape` مبتفحصش الاتجاه (landscape) خالص.** الاسم مضلّل. الكود (`:378-390`) بيفلتر على `x.dur >= 300` **بس** (`:386`). مفيش أي `width` أو `height` بيتجابوا في الـ resolver أصلاً.
>
> المدة **بديل مقصود** (`MIN_DURATION_S = 300` مع تعليق `:35`: «≥ ٥ دقايق: بيستبعد الشورتس ويضمن مادة لـ٣ مقاطع»). الفحص الحقيقي بيحصل **بعدين وبعد التنزيل الكامل** في `Dedup: gate`.

### ٤.٣ التنزيل (`media-worker`)

n8n بينده `POST http://rf-media-worker:8080/download` (شبكة Docker داخلية) بهيدر `x-worker-secret` (**غير** `x-rf-secret`)، مع timeout **٤٥ دقيقة** (`:70`) و**٣ محاولات** كل **٥ ثواني** (`:284-286`).

الـ worker بيعمل ٥ خطوات (`server.mjs:159-241`):

1. **فحص الرابط + المساحة** — لو المساحة الفاضية أقل من **٥ جيجا** بيرمي `507` (`:161`, `:394-408`).
2. **جمع البيانات:** `yt-dlp -J` (`:163`) — منه بييجي `width`/`height`.
3. **الفيديو (لازم ينجح):** `-f 'bv*[height<=1440]+ba/b[height<=1440]/b' --merge-output-format mp4` (`:173-186`).
4. **الترجمة (اختيارية):** نداء **تاني منفصل** `--sub-langs ar,en --sub-format vtt` مع timeout **٣ دقايق** و`.catch()` (`:192-216`).
   > **ليه منفصل؟** عشان لو يوتيوب رجّع `429` على الترجمة، **الفيديو ما يضيعش** (`:171-172`).
5. **التجميع:** قراءة الـ VTT وترتيبه `ar` → `en` → أي حاجة (`:221-225`).

**الحيلتين اللي بيعدّوا فحص «انت روبوت؟» بتاع يوتيوب** (`ytBase()` في `server.mjs:100-114`):

| الحيلة | إزاي | السطر |
|---|---|---|
| **PO-token** | كونتينر `bgutil-provider` على `:4416` بيولّد نفس التوكن اللي المتصفح الحقيقي بيبعته | `:104-106` |
| **كوكيز حيّة** | `--cookies-from-browser chromium:<profile>` من بروفايل Chromium دائم | `:108-109` |
| **حل التحديات** | `--remote-components ejs:github` — بيجيب سكربتات يوتيوب ويشغّلها بـ Deno | `:103` |

> **مهم تعرف:** بروفايل الـ Chromium ده انت **سجّلت دخوله يوتيوب بإيدك مرة واحدة** في كونتينر `rf-browser` (`media-worker/deploy.sh:24-36`). مفيش أي حاجة بتراقبه — لو الكوكيز اختفت، الكود بينزل بهدوء لـ«من غير كوكيز» (`:110-111`) والتنزيل هيفشل بعدين.

### ٤.٤ منع التكرار + حارس الاتجاه

```mermaid
flowchart TD
    DL["Download result"] --> F["Dedup: find - status=done ?"]
    F --> G{"Dedup: gate"}
    G -->|"h > w"| X1["THROW: source is vertical"]
    G -->|"already done"| X2["return [] - silent stop"]
    G -->|"ok"| CL["Save source video - upsert"]
    CL -->|"status=processing"| DB[("source_videos")]
    DB -.->|"much later, after >=1 draft"| DN["Mark source done"]
```

| العقدة | التفاصيل |
|---|---|
| `Dedup: find` | `GET source_videos?platform_video_id=eq.<id>&status=eq.done` (`:292`)، مع `alwaysOutputData: true` (`:299`) |
| `Dedup: gate` | **الحارس الحقيقي:** `if (w && h && h > w) throw` (`:232-234`) · ولو موجود: `return []` (`:241`) |
| `Save source video` | `upsert` على `on_conflict=org_id,platform_video_id` بهيدر `Prefer: resolution=merge-duplicates` (`:308-312`) |

**الحجز الذرّي (atomic claim) — الفكرة الجميلة هنا:**

الفهرس الفريد `source_videos_org_platform_video_uidx` على `(org_id, platform_video_id)` (`0007_source_dedup.sql:8-9`) + `merge-duplicates` بيخلّوا:

- الصف يتحجز بـ `status: 'processing'` **قبل** أي شغل تقيل.
- لو الرن وقع في النص → الصف فاضل `processing` → **التشغيلة الجاية بتحجزه تاني** بدل ما يتقفل للأبد.
- `status: 'done'` بيتكتب **في الآخر خالص** (`:361-366`) وبس **بعد ما ≥١ مسودة تتحفظ**.

> ⚠️ **ثغرتين في الحارس** (`:232`): لو `yt-dlp` رجّع `width`/`height` فاضيين → **بيعدّي**. ولو الفيديو مربّع (`w === h`) → **بيعدّي**.
>
> ⚠️ **الـ resolver مبيعملش فحص تكرار قبل التنزيل.** لو ضغطت «آخر فيديو» مرتين، هينزّل نفس الفيديو كامل تاني وبعدين بس `Dedup: gate` هيوقفه — وانت شفت رسالة «بدأ التشغيل ✅» من الأول لأن الـ webhook `responseMode: 'onReceived'` (`:109`).

---

## ٥. المرحلة ٢: إزاي بيتعمل الكليب

### ٥.١ المخطط

```mermaid
flowchart TD
    SV["Claimed source_videos row"] --> BP["Build prompt"]
    BP -->|"transcript, 12000 chars max"| AI["AI: pick moments - Gemini"]
    AI --> PM["Parse moments - repair ladder"]
    PM -->|"3 items"| CL["Clip: 3 concurrent POST /clip"]
    CL --> MX["Encode mutex - one at a time"]
    MX --> FF["ffmpeg: crop, scale, denoise, CAS, grade"]
    FF --> TH["Thumbnail 540x960 - best effort"]
    TH --> UP["Upload R2 SigV4 streamed"]
    UP --> KG["Keep good clips - survivors only"]
    KG --> SD["Save draft clip"]
    SD --> DONE["Mark source done"]
```

### ٥.٢ بناء البرومبت

`buildPromptCode` (`build-unified.mjs:152-174`):
- النص بيتحوّل لسطور `[<ثواني>s] النص` وبيتقصّ على **١٢٠٠٠ حرف** (`:155`).
- البرومبت عربي وبيطلب: **٣ لحظات غير متداخلة**، مدة كل واحدة **بين ٩٥ و١٢٠ ثانية** (`:160`)، ولحظة كاملة المعنى.
- **سياسة الكابشن** (`:162-164`): ممنوع تماماً أي كراهية أو عنصرية أو شتيمة أو إهانة. المسموح الوحيد من المشاعر السلبية هو **الندب المحترم من الظلم** — من غير أسماء أو تجريح.

> **ليه البرومبت متبني في عقدة Code مش في تعبير الـ HTTP؟** لأن كائن كبير جوّه `={{ }}` بتاع n8n بيفشل في الـ parsing (`:149-151`).

### ٥.٣ نداء Gemini

| الإعداد | القيمة | السطر |
|---|---|---|
| الموديل | `gemini-flash-latest` | `:24` |
| `responseMimeType` | `application/json` | `:130` |
| `temperature` | `0.4` | `:131` |
| `maxOutputTokens` | `2048` | `:132` |
| `thinkingBudget` | `0` — الميزانية كلها للمخرجات | `:133` |
| `responseSchema` | `ARRAY` من `{start, end, score, caption}` كلهم `required` | `:134-146` |
| إعادة المحاولة | **٤ مرات** كل **٨ ثواني** | `:328-330` |

> **ليه `gemini-flash-latest` مش `gemini-2.5-flash`؟** لأن الأخير **اتسحب للمستخدمين الجدد ورجّع 404** — الـ alias دايماً بيشاور على أحدث موديل مستقر (`:22-24`).

### ٥.٤ سلّم الإصلاح (`Parse moments`)

الكود (`:176-222`) بيحاول ٣ مرات:
1. `JSON.parse` عادي.
2. لو فشل → قص من أول `[` وحاول تاني.
3. لو لسه فاشل → خد آخر `}` واقفل المصفوفة → **بينقذ مصفوفة مقطوعة لحد آخر عنصر كامل**.

بعدها فلترة: `end > start && start >= 0 && end <= dur` (`:204`).

**وبيفشل بصوت عالي** لو مفيش ولا لحظة صالحة (`:206-208`) — مع `finishReason` وعيّنة ٢٠٠ حرف. ده الإصلاح المقصود لبَج «النجاح الصامت» القديم.

### ٥.٥ قفل الترميز (encode mutex) — أهم إصلاح في المشروع

n8n بيبعت **٣ نداءات `/clip` في نفس اللحظة**. `withEncodeLock` (`server.mjs:30-38`) بيرصّهم **واحد ورا التاني**.

> **ليه؟** السيرفر **٢ vCPU بس**. من غير القفل، ٣ عمليات `ffmpeg` بتتخانق على المعالج و**الـ load average وصل ١٧×** (`docs/PHASE2_WORKFLOW.md:108-131`). القفل مبني بـ `.then(task, task)` عشان لو واحد فشل ما يسمّمش الطابور.

وفيه لمسة ذكية: أول ما دور المهمة ييجي، بيتشيّك تاني هل العميل قطع الاتصال (`:348`) — عشان ما يحرقش ٥ دقايق معالجة على رد محدش هيقراه.

### ٥.٦ سلسلة ffmpeg بالظبط

**الفيديو** (`server.mjs:297-318`):

```
-y -ss <start> -i source.mp4 -t <end-start>
-vf "crop='min(iw,ih*9/16)':'min(ih,iw*16/9)',
     scale=1080:1920:flags=lanczos,
     setsar=1,
     hqdn3d=1.5:1.2:4:4,
     cas=0.5,
     eq=contrast=1.04:brightness=0.01:saturation=1.14:gamma=0.98"
-c:v libx264 -preset faster -crf 17
-c:a aac -b:a 160k -ar 48000 -movflags +faststart
```

| الفلتر | بيعمل إيه | ليه |
|---|---|---|
| `crop` **الأول** | يقص نافذة 9:16 | **مقصود:** lanczos بعدها بيشتغل على ~٣× بكسلات أقل — سرعة كبيرة بنفس الجودة (`:81-83`) |
| `scale=1080:1920:flags=lanczos` | تكبير لـ 1080×1920 | `min()` بيتعامل مع أي اتجاه |
| `hqdn3d=1.5:1.2:4:4` | تنعيم خفيف | بيحافظ على التفاصيل |
| `cas=0.5` | حدّة تكيّفية | صورة واضحة |
| `eq=...` | تدرّج ألوان | ألوان طبيعية زاهية — **بدون** vignette أو بهتان |

**الصوت** — ٨ مراحل بالترتيب (`server.mjs:94-98`):

| # | الفلتر | الغرض |
|---|---|---|
| ١ | `highpass=f=90` | شيل الهدير |
| ٢ | `afftdn=nr=10:nf=-25` | تنظيف الهسهسة |
| ٣ | `equalizer=f=200:t=q:w=1:g=-2.5` | قص الطين |
| ٤ | `equalizer=f=3500:t=q:w=1.4:g=3.5` | **حضور — بيصلّح الصوت «المكتوم»** |
| ٥ | `equalizer=f=9000:t=h:g=2` | هواء |
| ٦ | `acompressor=threshold=-18dB:ratio=3` | ضغط لطيف |
| ٧ | `loudnorm=I=-14:TP=-1.5:LRA=11` | معيار EBU R128 |
| ٨ | `alimiter=limit=0.97` | حد أقصى للذروة |

> `-ar 48000` **مثبّت عمداً**: `loudnorm` جوّاه بيعمل resample لـ 192k وكان هيطلع AAC بـ 96kHz (`:311-313`).
>
> **ليه `preset faster` مش `medium`؟** عند CRF ثابت، الـ preset بيغيّر **السرعة والحجم مش الجودة** — يعني `faster` بيرندر ~٢× أسرع بنفس جودة CRF 17، والملفات تكبر ~٢٠٪ وR2 بيستحملها (`:76-78`).

**الأرقام النهائية:**

| العنصر | القيمة |
|---|---|
| الدقة | **1080×1920** دايماً |
| الكودك | `libx264` |
| CRF | **17** |
| Preset | `faster` |
| الصوت | AAC 160k @ 48kHz |
| timeout الترميز | `max(5 دقايق, المدة × 8)` — أي ~٨× الزمن الحقيقي (`:303`) |
| الصورة المصغّرة | إطار عند `min(2s, len/2)`، مقاس **540×960**، timeout ٦٠ ثانية، **best-effort** (`:321-327`) |

> **سقف الجودة (كن صريح):** المصدر بينزل بـ `height<=1440`. قص 9:16 من إطار 16:9 بيدي ~607×1080 (من 1080p) أو ~810×1440 (من 1440p). يعني `scale=1080:1920` **دايماً تكبير**. CRF 17 بيحافظ على التكبير — **بس مش بيخترع تفاصيل**.

### ٥.٧ الرفع للتخزين

`uploadToStorage` (`server.mjs:260-293`): **R2 مفضّل** لو الأربع متغيرات موجودة، و**Supabase Storage بديل**. نفس نظام المفاتيح في الحالتين (`:52-54`).

**R2 SigV4 مكتوب بالإيد** (`media-worker/s3.mjs:37-78`) بـ `node:crypto` — من غير `aws-sdk` خالص:

| العنصر | القيمة |
|---|---|
| الخوارزمية | `AWS4-HMAC-SHA256`, region `auto` |
| الشكل | path-style: `https://<accountId>.r2.cloudflarestorage.com/<bucket>/<key>` |
| الـ payload | `UNSIGNED-PAYLOAD` → **الملف بيتبعت stream** (`:68-69`) |

> **ليه `UNSIGNED-PAYLOAD` مهم؟** عشان الملف يتبعت **streaming** بذاكرة ثابتة — مفيش OOM على كليب كبير.

إعادة المحاولة `withUploadRetry` (`:245-258`): `[500, 3000, 10000]ms` على `429` أو `>=500`. آمن لأن الرفع **overwrite متكرر** — وترميز ٥ دقايق ما يضيعش بسبب `5xx` عابر.

### ٥.٨ حفظ المسودات

| العقدة | بتعمل إيه | السطر |
|---|---|---|
| `Keep good clips` | بتفلتر بـ `if (j.storage_path)` وبتطابق بـ `index` — **٢ مقاطع كويسين لسه بيبقوا مسودات لو التالت فشل**. بتفشل بصوت عالي بس لو **الكل** فشل | `:250-268` |
| `Save draft clip` | `POST /clips` بـ `status: 'draft'` والعنوان `<اسم الفيديو> — مقطع <n>` | `:347-355` |
| `Mark source done` | `PATCH source_videos` بـ `status: 'done'` — **آخر حاجة** | `:356-368` |

### ٥.٩ نظافة القرص

| الإعداد | القيمة | السطر |
|---|---|---|
| عمر الحذف | **١٢ ساعة** | `:369` |
| الحد الأدنى للمساحة | **٥ جيجا** | `:370` |
| دورية التنظيف | كل **٣٠ دقيقة** | `:391` |

المنطق: المقاطع بقت في R2 و DB، و`/data` مجرد منطقة شغل (`:372-373`).

> ⚠️ **`ensureDiskSpace()` بيحرس `/download` بس (`:161`) — مش `/clip`.** يعني قرص مليان بيفشل في نص الترميز بدل ما يفشل بسرعة على الباب.

---

## ٦. المرحلة ٣: المراجعة والنشر

### ٦.١ مخطط النشر

```mermaid
flowchart TD
    U["Owner clicks publish"] --> CAS{"CAS: status == approved ?"}
    CAS -->|"no"| ERR["Message: approve the clip first"]
    CAS -->|"yes, now scheduled"| SIGN["Presign media - 3600s"]
    SIGN --> POST["POST /webhook/publish"]
    POST -->|"non-2xx"| REV["Revert to approved"]
    POST -->|"200 accepted"| GC["Get clip + Guard"]
    GC --> SW{"Switch on platform"}
    SW -->|"youtube"| Y1["Download from Supabase Storage"]
    Y1 --> Y2["n8n YouTube node - OAuth cred"]
    Y2 --> Y3["Save post + mark published"]
    SW -->|"tiktok"| T1["TikTok guard"]
    T1 --> T2["Download via storageUrl"]
    T2 --> T3["Measure buffer"]
    T3 --> T4["Init inbox FILE_UPLOAD"]
    T4 --> T5["Parse init"]
    T5 --> T6["Split chunks"]
    T6 --> T7["PUT bytes + Content-Range"]
    T7 --> T8["Save post + mark published"]
    SW -->|"anything else"| DEAD["Fallback output - UNCONNECTED"]
```

### ٦.٢ الـ payload

الشكل: `{ clipId, platform, storageUrl, platformToken }` (`app/src/lib/n8n/types.ts:21`, `n8n-pipeline.ts:77-81`).

> **ليه التوكن المفكوك بيتبعت في الـ payload؟**
> لأن قيمة الخزنة **مشفّرة بـ AES-256-GCM**، و**n8n مش قادر يفكّها**. الداشبورد هو **الوحيد** اللي معاه المفتاح، فهو الوحيد اللي يقدر يدّي n8n توكن شغّال. (موثّق ٣ مرات: `types.ts:14-20`, `n8n-pipeline.ts:98-99`, `build-unified.mjs:490-492`.)

الحل بيتم **كسول وحسب المنصة** (`n8n-pipeline.ts:20-23`):

| المنصة | التوكن | ليه |
|---|---|---|
| `tiktok` | `tiktok_access_token` | محتاجه |
| `facebook` | `facebook_page_token` | محتاجه |
| `youtube` | **`null`** | **مقصود** — يوتيوب بينشر بـ OAuth credential بتاع n8n نفسه (`CRED.youtube`, `:43`) |

### ٦.٣ فرع يوتيوب (٤ عقد)

| العقدة | التفاصيل | السطر |
|---|---|---|
| `Download clip` | `GET <STORAGE>/object/clips/<storage_path>` | `:576-590` |
| `Upload to YouTube` | عقدة n8n الأصلية، `privacyStatus: 'private'` **مثبّتة**، `categoryId: '22'`, tags `shorts` | `:591-611` |
| `Save post` | `POST /posts` بـ `status: 'published'` | `:612-632` |
| `Mark clip published` | `PATCH /clips` بـ `status: 'published'` | `:633-653` |

> 🔴 **تعارض حقيقي في التخزين:** `Download clip` (`:584`) بينزّل من **Supabase Storage بس**. لكن الـ worker **بيفضّل R2** لو متظبّط (`server.mjs:265`) — يعني المفاتيح موجودة في R2 مش في Supabase. **لو R2 هو الباك-إند الشغّال، النداء ده هيرجّع 404.**
>
> فرع تيك توك بيتفادى المشكلة دي لأنه بياخد `storageUrl` الموقّع (`:698`). **فرع يوتيوب هو الشاذ.**

### ٦.٤ فرع تيك توك — `FILE_UPLOAD`

> **قرار معماري مهم: ليه `FILE_UPLOAD` مش `PULL_FROM_URL`؟** (`build-unified.mjs:656-661` بالنص)
>
> `PULL_FROM_URL` بيخلّي تيك توك يجيب الميديا بنفسه — وده **بيتطلب إثبات ملكية الدومين** عند تيك توك. الميديا بتاعتنا على **Cloudflare R2** ومش قادرين نثبت ملكيته، فالسحب بيترفض بـ `403 url_ownership_unverified`.
>
> `FILE_UPLOAD` **مالوش أي شرط دومين**، والميديا **مش محتاجة تبقى عامة أصلاً** — n8n بينزّلها بالرابط الموقّع وبيدفع البايتات بنفسه.
>
> **نتيجة:** الرابط الموقّع **عمره ما بيخرج من عندنا** — تيك توك بياخد **بايتات، مش رابط** (`:487-488`).

**نوع الرفع:** `inbox` (مسوّدة) — `https://open.tiktokapis.com/v2/post/publish/inbox/video/init/` (`:30`).

> **ليه inbox؟** بيستخدم صلاحية `video.upload` **بس** — **من غير `video.publish` ومن غير audit**. **انت** بتراجع وتنشر بنفسك من تطبيق تيك توك (`:26-29`).

**السلسلة (٩ خطوات):**

| # | العقدة | التفاصيل | السطر |
|---|---|---|---|
| ١ | `TikTok guard` | بيرمي error واضح لو التوكن أو `storageUrl` ناقص | `:662-687` |
| ٢ | `TikTok: download clip` | `GET {{ $json.storageUrl }}` — **من غير credential** (الرابط بيوثّق نفسه)، timeout ٥ دقايق | `:688-701` |
| ٣ | `TikTok: measure clip` | `videoSize = buf.length` — **بيقيس البافر، مش حقل metadata** | `:702-747` |
| ٤ | `TikTok: init inbox upload` | `POST` بـ `Authorization: Bearer` صريح، timeout ٢ دقيقة | `:748-775` |
| ٥ | `TikTok: parse init` | **بيفشل بصوت عالي لو `error.code !== 'ok'`** — تيك توك بيرجّع 200 مع error! | `:776-803` |
| ٦ | `TikTok: split chunks` | **عنصر n8n لكل chunk** مع `contentRange` خاص بيه | `:804-843` |
| ٧ | `TikTok: upload bytes` | `PUT` بـ `Content-Range`، **من غير Authorization**، timeout ١٠ دقايق | `:844-869` |
| ٨ | `TikTok: save post` | `executeOnce: true` | `:870-896` |
| ٩ | `TikTok: mark clip published` | `executeOnce: true` | `:897-922` |

**قواعد الـ chunks** (`:719-740`):

| القاعدة | القيمة |
|---|---|
| `MIN_CHUNK` | **5 MB** |
| `MAX_CHUNK` | **64 MB** |
| ملف ≤ 64MB | chunk واحد = الملف كله |
| ملف > 64MB | `parts = ceil(size/64MB)` ثم `chunkSize = max(5MB, floor(size/parts))` ثم `count = floor(size/chunkSize)` |
| الحدود | `1` إلى `1000` chunk |

> **٣ تفاصيل حرجة تعلّمناها من الواقع:**
> 1. `video_size` بيتأكّد **مرتين** (في `init` وفي `Content-Range`) — فلازم يتقاس من البافر (`:703-705`).
> 2. `floor()` **بيقلّد اشتقاق تيك توك نفسه** عشان العدّاد عمره ما يختلف — عشان كده **آخر chunk بيبلع الباقي** بدل ما ياخد index لوحده (`:722-723`, `:735`).
> 3. أي حاجة أكبر من 64MB **لازم تتقسّم فعلاً** — chunk واحد بيبلع الباقي بيترفض بـ «The chunk size is invalid» (**متأكّد منها لايف**, `:719-724`).
>
> **ذكاء في التصميم:** عنصر n8n لكل chunk = عقدة الـ HTTP بتشتغل مرة لكل عنصر **بالترتيب** — وده بالظبط شرط تيك توك «الرفع لازم يبقى تسلسلي» **من غير loop node** (`:805-809`).

### ٦.٥ الشفاء الذاتي (`reconcile.ts`)

> **المشكلة:** الـ webhook بيرجّع 200 لحظة ما n8n **يقبل** الطلب — مش لما الرفع **ينجح**. لو الرن مات جوّه عقدة تيك توك، **محدش بينقل المقطع من `scheduled`** والداشبورد بيفضل يقول «جارٍ الرفع» للأبد. و**n8n مش قادر ينده علينا تاني** (`reconcile.ts:5-18`).

**الحل (وقتها):** `GET /api/pipeline/status` (اللي كان كل داشبورد مفتوح بيعمله poll) كان بينده `reconcilePublishJobs` — أرخص نبضة قلب متاحة.

> ⚠️ **2026-10-22:** النقطة دي اتشالت (`W-15`) لأن الـshell الجديد (2026-07-30) بطّل يناديها أصلًا — يعني المصحّح **ماشتغلش فعليًا من يوليو**، والواجهة لسه بتوعد إنه هيرجّع المقاطع العالقة. مسجّل كـ`BUG-4`؛ `reconcile.ts` موجود بلا منادٍ لحد ما يتربط بنبضة حقيقية.

> **قاعدة الأمان المقدّسة:** المصحّح **بيرجّع المقطع لورا بس** (`scheduled` → `approved`) — **عمره ما بيقدّمه**. أسوأ حاجة ممكنة لو خمّن غلط: انت تضغط نشر تاني. **مفيش مقطع بيضيع، ومفيش نشر مزدوج** — لأن الانتقال لـ `published` ملك n8n لوحده (`:15-18`).

| الإعداد | القيمة | السطر |
|---|---|---|
| `THROTTLE_MS` | **٢٠ ثانية** لكل org | `:25` |
| `MAX_PER_PASS` | **٢٠** مقطع | `:128-133` |
| `STUCK_AFTER_MS` | **١٥ دقيقة** | `:21` |
| `CLOCK_SKEW_MS` | **٦٠ ثانية** | `:27` |

**قاعدة الحكم** (`:81-102`) — الافتراضي `null` (سيبه في حاله)، **دليل الموت بس هو اللي بيحرّك**:

| الحالة | القرار |
|---|---|
| فيه رن نشر حيّ بيسمّي المقطع | **سيبه** |
| `updated_at` مش قابل للقراءة | **سيبه** |
| فيه رن نشر **فشل** بدأ **بعد** ما المقطع اتجدول | **ارجع** (`failed`) |
| مفيش رن حيّ + عدّى **١٥ دقيقة** | **ارجع** (`timeout`) |

> **حارس الجثة القديمة (أذكى حتة):** الكود بيطابق على **توقيت الفشل** مش مجرد «فيه فشل» (`:52-60`).
>
> **ليه؟** مقطع انت جرّبته تاني لسه فشله القديم موجود في الـ feed. لو طابقنا بالـ id بس، هنشوف الجثة القديمة و**نرجّع المحاولة الجديدة السليمة فوراً** — يعني النشر هيبوظ **في اللحظة اللي تعيد فيها المحاولة**. الفشل اللي بدأ **عند أو بعد** جدولة المقطع هو بس اللي بيوصف المحاولة الحالية.

الكتابة نفسها بتعدّي على `setClipStatusIfCurrent` (`:153`) — يعني نشر نجح بين الـ SELECT ودلوقتي **عمره ما يتداس**.

**اتفاق التوقيت:** `STUCK_AFTER_MS` (١٥ دقيقة) **متطابق** مع `TIMING.publish.stuckMaxSec = 900` (`service.ts:77`) — عشان «متعلّق» و«اترجّع» يتكلموا نفس اللغة.

---

## ٧. ربط الحسابات (OAuth-first)

### ٧.١ الفكرة

**ADR-027:** كل منصة بتترابط بـ «سجّل دخول بـ X» من الداشبورد. المالك بيدخل بيانات الـ App **مرة واحدة**، وبعدها أي حد يضغط الزرار.

```mermaid
sequenceDiagram
    participant O as Owner
    participant D as Dashboard
    participant V as Vault
    participant P as Platform
    O->>D: Enter Client ID + Secret - ONCE
    D->>V: setSecret - AES-256-GCM
    O->>D: Click sign in with X
    D->>D: Mint state + PKCE verifier
    D->>O: Set HttpOnly cookies - 600s
    D->>P: 302 to authorize URL
    P->>O: Consent screen
    P->>D: Redirect with code + state
    D->>D: safeEqual state - constant time
    D->>P: Exchange code for token
    P->>D: access_token + refresh_token
    D->>V: Store encrypted + meta
    D->>O: Redirect - oauth_ok
```

### ٧.٢ المنصات الأربع

| المنصة | PKCE | التفاصيل المميزة |
|---|---|---|
| **TikTok** | ✅ **S256 إجباري** | `client_key` مش `client_id`; scopes بفواصل; `decodeURIComponent(code)` لأن **تيك توك بيعمل URL-encode للكود** (`providers.ts:89`); التوكن **٢٤ ساعة** |
| **YouTube** | ❌ | `access_type=offline` + `prompt=consent` — **الاتنين مطلوبين** عشان تاخد `refresh_token` بثبات (`:134-135`); التوكن **~١ ساعة** |
| **Facebook** | ❌ | **قفزتين:** code → توكن قصير → **توكن ٦٠ يوم** بـ `fb_exchange_token` (`:186-192`); **Meta مالهاش refresh token** (`:196`) |
| **Instagram** | ❌ | **نفس Meta App بتاع فيسبوك بالظبط** (`:244`) |

> **قرار مهم:** صلاحية `video.publish` **متشالة عمداً** من تيك توك (`providers.ts:51-53`) — بس `video.upload`. يعني **تيك توك بيرفع مسوّدات بس، مش منشورات عامة** — لحد ما تعدّي TikTok App Audit.

### ٧.٣ الأمان

| الحماية | التفاصيل | السطر |
|---|---|---|
| CSRF | `state` = ٣٢ بايت عشوائي، ومقارنة **بزمن ثابت** (`safeEqual`) | `pkce.ts:10-12`, `:28-33` |
| الكوكيز | `HttpOnly` + `Secure` + `SameSite=Lax`، **٦٠٠ ثانية**، **اسم لكل منصة** | `session.ts:11-31` |
| الاستخدام | الكوكيز **بتتمسح فوراً** — استخدام واحد | `callback/route.ts:52` |
| تسريب الأخطاء | كل الأخطاء بتتسجّل سيرفر-سايد وبتتحوّل لـ `reason=exchange_failed` — **مفيش stack ولا سر بيوصل للمستخدم** | `:81-82` |

**Callback واحد لكل المنصات:** `app/src/app/auth/[platform]/callback/route.ts` — إضافة منصة = **تسجيل، مش تعديل**.

### ٧.٤ ✅ تجديد التوكن — موجود ومتأكّد منه لايف (2026-07-18)

**كان أكبر فجوة في المشروع — واتقفلت بعد ما حصلت فعلاً:** بعد ٢٤ ساعة بالظبط من الربط، كل نشر تيك توك فشل بـ `access_token_invalid` والواجهة لسه بتقول «متصل ✅».

**الحل — التجديد الكسول عند الاستخدام** (`app/src/lib/oauth/refresh.ts`):

| العنصر | التفاصيل |
|---|---|
| `ensureFreshPlatformToken` | بيتنده في مسار النشر (`n8n-pipeline.ts`) قبل ما التوكن يتبعت لـ n8n |
| هامش الأمان | بيجدّد لو باقي أقل من **١٠ دقايق** — التوكن لازم يعيش أطول من الرفع نفسه |
| TikTok | refresh token بيعيش **٣٦٥ يوم** و**بيتبدّل (يتصرف)** مع كل تجديد — الجديد بيتخزّن فوراً |
| YouTube | refresh token **ثابت** — جوجل بيرجّعش واحد جديد، فبنكمّل بالقديم |
| Meta | **مفيش refresh بالتصميم** — توكن الـ ٦٠ يوم لما يموت لازم تسجيل دخول جديد، والفشل بيطلع برسالة واضحة وقت الضغطة |
| فشل التجديد | `UserFacingError` بالعربي («انتهت صلاحية ربط X — سجّل الدخول من جديد») — بيرجع كنتيجة عادية فالمقطع **مش بيعلق على scheduled** |

**وصدق الحالة اتصلح معاه** (`status.ts`): توكن منتهي **من غير** refresh token = «انتهت صلاحية الربط»، مش «متصل». منتهي **ومعاه** refresh = لسه «متصل» لأن التجديد هيحصل لوحده وقت النشر.

> **متأكّد منه لايف:** توكن مات الساعة 23:17، التجديد بنفس النداء رجّع توكن جديد ٢٤ ساعة، اتخزّن، والنشر اللي بعده وصل `SEND_TO_USER_INBOX`.

⚠️ **لسه ناقص:** التجديد بيغطي مسار **النشر** بس — الـ Insights (يوتيوب/فيسبوك) لسه بتقرا التوكن من الخزنة مباشرة من غير ensureFresh.

### ٧.٥ مشاكل تانية مؤكّدة في الربط

| المشكلة | التفاصيل |
|---|---|
| 🔴 **فصل الحساب مكسور في ٣ من ٤** | `disconnectPlatform` بيمسح مفاتيح `PLATFORM_REGISTRY[platform].fields` بس (`platform-actions.ts:93-94`). لكن fields بتاعة `tiktok` = `client_key`+`client_secret` (`registry.ts:143,151`)، `youtube` = `data_api_key`+`channel_id` (`:31,39`)، `instagram` = `business_id` (`:98`) — **ولا واحد فيهم فيه مفتاح التوكن!** فالفصل بيمسح بيانات الـ App **وبيسيب التوكن** → الكارت فاضل «متصل» **والدخول بقى مكسور**. **فيسبوك بس اللي شغّال** صدفةً لأن `facebook_page_token` موجود في fields (`:65`). |
| 🔴 **فصل فيسبوك بيقتل إنستجرام** | fields بتاعة فيسبوك فيها `meta_app_id` + `meta_app_secret` (`:73,80`) — واللي إنستجرام **بيشاركه** (`providers.ts:244`). |
| ⚠️ **Page token مش مشتق** | `metaExchange` بيرجّع توكن **مستخدم** طويل المدى (`tokenType: 'long_lived_user'`, `:194-200`) وبيخزّنه تحت اسم `facebook_page_token` (`:233`). قفزة `/me/accounts` اللي بتحوّله لـ Page token حقيقي **موثّقة** (`OAUTH_REFERENCE.md:71-72`) بس **مش متنفّذة**. **توكن مستخدم ≠ توكن صفحة.** |
| ⚠️ **توكن يوتيوب بيتخزّن ومحدش بيستهلكه** | `youtube_oauth_access_token` مالوش قارئ في أي مكان — يوتيوب بينشر بـ OAuth cred بتاع n8n. |
| ⚠️ **توكن إنستجرام بيتخزّن ومحدش بيستهلكه** | نفس الحكاية. |

---

## ٨. الداشبورد

### ٨.١ الصفحات (١٠)

مصدر واحد للتنقّل: `app/src/components/nav-items.ts:22-33`.

| الصفحة | الحالة | التفاصيل |
|---|---|---|
| `/overview` | ✅ حقيقية | إحصائيات فعلية من `clips` |
| `/ideas` | ✅ حقيقية | ٥ أفكار seeded |
| `/pipeline` | ✅ **الصفحة الأهم** | كل المقاطع + أزرار المراجعة والنشر |
| `/calendar` | 🔴 **فاضية** | `EmptyState` + ٣ كروت ثابتة — **صفر استعلامات** |
| `/analytics` | ⚠️ جزئية | كل الأرقام من `clips` بس — **مفيش أي بيانات منصات** |
| `/tools` | ✅ حقيقية | ٣٣ أداة |
| `/profile` | ✅ حقيقية | سياق المحتوى |
| `/connections` | ✅ حقيقية | ربط المنصات + التحليلات |
| `/settings` | ⚠️ بتتكتب مش بتتقرا | الإعدادات **مبتأثّرش على حاجة** |
| `/assistant` | 🔴 **فاضية** | `EmptyState` — **مفيش شات ولا موديل** |

### ٨.٢ نظام التصميم — «Apple Liquid Glass»

| العنصر | التفاصيل | السطر |
|---|---|---|
| اللون | **محايد رمادي بالكامل** — مفيش لون علامة؛ الـ accent فضّي `#E5E5EA` | `globals.css:8-21` |
| المواد | قاعدة بيضا واحدة `--mat` + ألفا لكل وضع، **الكل مضروب في مقبض واحد `--glass`** بـ `calc()` | `:27-47` |
| الخلفية | **«Deep Ocean»** = ٥ radial-gradients فوق `#1e2f8e` — **CSS خالص، صفر JS/WebGL** | `:146-168` |
| الكروت | `backdrop-filter: blur(26px) saturate(185%)` + لمعة داخلية | `:222-238` |
| الطبقات | `.overlay-glass` = ألفا +0.05 + `blur(28px)` | `:339-347` |

> **كل مادة عندها بديلين إجباريين:** `@supports not (backdrop-filter)` و`prefers-reduced-transparency: reduce` (`:275-288`, `:320-331`).

**RTL:** `<html lang="ar" dir="rtl">` (`app/layout.tsx:21`) + سكربت قبل الرسم بيقرا `localStorage` عشان **مفيش وميض** (`:29`).

### ٨.٣ مركز النشاط الحيّ — أذكى جزء في الواجهة

> **المشكلة اللي بيحلّها** (`use-run-announcements.ts:9-16`): n8n رجّع 200 على webhook نشر، وبعدين **فشل عند عقدة تيك توك — ومحدش قال للمالك**.

**حلقة واحدة:** الهيدر بيعمل poll لـ `GET /api/pipeline/status`:

| الحالة | التكرار |
|---|---|
| فيه شغل شغّال | **٢٥٠٠ ملي** |
| اللوحة مفتوحة | **٤٠٠٠ ملي** |
| ساكن | **١٥٠٠٠ ملي** |
| timeout للطلب | **١٢٠٠٠ ملي** |

**التصنيف بعقدة الـ trigger — مش باسم الـ workflow:**

> **ليه؟** لأن الـ ٣ workflows اتدمجوا في **واحد**. يعني الاسم **مش بيعرّف أي حاجة** (`types.ts:7-11`).

`TRIGGER_KINDS` (`steps.ts:86-90`):

| العقدة | النوع |
|---|---|
| `Webhook` | `reels` |
| `Trigger (latest)` | `resolver` |
| `Trigger (publish)` | `publish` |

**التوقيت لكل نوع** (`service.ts:73-79`):

| النوع | ETA | حد «متعلّق» |
|---|---|---|
| `reels` | ٩٠٠ ث | ٦٠٠–٣٠٠٠ ث |
| `resolver` | ٢٠ ث | ٦٠–٣٠٠ ث |
| `publish` | ٩٠ ث | ١٨٠–**٩٠٠** ث |
| `other` | — | ٣٠٠–١٨٠٠ ث |

> **ليه توقيت منفصل لكل نوع؟** الإصلاح لبَج: **نشر ميّت فضل ٤٠ دقيقة من غير ما حد ياخد باله**، لأنه كان بيستعير متوسط الـ reels (`service.ts:62`).

**نسبة التقدّم** (`:210-212`): `min(0.98, max(stepBased, timeBased))` — **مسقوفة على ٩٨٪** عشان شغل شغّال عمره ما يقول «خلص».

**ميزانية نداءات n8n** (`:46-49`): `RECENT_LIMIT 15`, `DETAIL_BUDGET 10` سقف صارم. الحالة المستقرة ≈ **صفر نداءات تفاصيل**.

**الإشعارات** (`use-run-announcements.ts`): النجاح بيختفي بعد **٦ ثواني**، **والأخطاء بتفضل لحد ما تقفلها** (`:69`) وشايلة **رسالة n8n الحقيقية** (`:67`). و`aria-live="polite"` عشان الفشل يوصلك **واللوحة مقفولة**.

### ٨.٤ التحليلات

**السجل فيه منصتين بس** (`insights/index.ts:10-13`): `youtube` + `facebook`. الباقي بيرمي «التحليلات للمنصة دي جاية قريب».

| المنصة | الحالة |
|---|---|
| **YouTube** | ✅ **حقيقي بالكامل** — مشاهدات/لايكات/تعليقات فعلية لآخر ٢٠ فيديو (`youtube.ts:162-203`) |
| **Facebook** | ⚠️ **نص حقيقي** — اللايكات والتعليقات حقيقية، بس `views` **مثبّت `null`** (`facebook.ts:122`) و`engagementRate` **مثبّت `null`** (`:125`) |
| Instagram / Threads / TikTok | ❌ مفيش |

**خوارزمية أفضل وقت** (`best-time.ts:84-126`): تجميع بالساعة/اليوم بتوقيت القاهرة → ترتيب بمتوسط التفاعل مع **تنعيم Laplace** (`K=2`) → أفضل ٥.

> لو أقل من **٨** منشورات صالحة → بيرجع **مواعيد المساء المصرية الافتراضية** (خميس–سبت ٧–١٠م) و**بيسمّي نفسه بأمانة «إعداد افتراضي»** (`:26-27`).
>
> ⚠️ **بس:** لأن فيسبوك `views` و`engagementRate` **دايماً `null`**، أفضل وقت لفيسبوك **عمره ما هيتحسب من بيانات** — دايماً بيرجع للافتراضي.

---

## ٩. البنية التحتية والنشر

### ٩.١ إيه بيشتغل فين

```mermaid
flowchart TD
    subgraph CF["Cloudflare"]
        DNS["DNS - proxy OFF"]
        R2B[("R2: reels-clips")]
        PG["Pages: uwumat9.com"]
    end
    subgraph VPS["ONE Hostinger VPS - 76.13.3.213"]
        TR["Traefik - owns 80/443"]
        subgraph NET["network: n8n_default"]
            WEB["reels-factory-web-1"]
            N8N["n8n stack - OUTSIDE this repo"]
            MW["rf-media-worker"]
            BR["rf-browser - Chromium"]
            POT["bgutil-provider"]
        end
    end
    subgraph SB["Supabase - SaaS"]
        PGDB[("Postgres + RLS")]
        AUTH["Auth"]
        ST["Storage - fallback"]
    end
    DNS --> TR
    TR --> WEB
    TR --> N8N
    TR --> BR
    WEB --> PGDB
    WEB --> AUTH
    N8N --> MW
    N8N --> PGDB
    MW --> POT
    MW --> BR
    MW --> R2B
    MW -.->|"fallback"| ST
    WEB --> R2B
```

**كل حاجة على سيرفر واحد** كان أصلاً شايل n8n. الـ Traefik بتاع n8n **بيملك بورت 80/443**، وشبكته `n8n_default` هي **العمود الفقري**.

| القطعة | إزاي بتتنشر | العنوان |
|---|---|---|
| الداشبورد `web` | **docker-compose** (الوحيد) | `dashboard.uwumat9.com` |
| n8n | **بره الريبو تماماً** | `n8n.srv1818288.hstgr.cloud` |
| `rf-media-worker` | `docker run` من `deploy.sh` | `rf-media-worker:8080` (داخلي) |
| `rf-browser` | `docker run` | `browser.srv1818288.hstgr.cloud` |
| `bgutil-provider` | `docker run` | `:4416` (داخلي بس) |
| Supabase | SaaS | `tzdrfyzlnicpwawgdtxv.supabase.co` |
| R2 | SaaS | bucket `reels-clips` |
| `uwumat9.com` | **رفع يدوي drag-and-drop** | Cloudflare Pages |

### ٩.٢ النشر بأمر واحد

```
powershell -File scripts/deploy.ps1
```

| الخطوة | بتعمل إيه | السطر |
|---|---|---|
| ١ | `typecheck` + `lint` + `build` محلياً — **بيرمي على أي خطأ** («عمرك ما تنشر كود أحمر») | `deploy.ps1:33-37` |
| ٢ | `robocopy` بدون `node_modules`/`.next`/`.env.local` → zip | `:45-48` |
| ٣ | `scp` **٣ حاجات بس**: `app.zip`, `remote-deploy.sh`, `build-unified.mjs` | `:53-55` |
| ٤ | SSH → `sed -i 's/\r$//'` (لأن الملف اتكتب على ويندوز) ثم `sh remote-deploy.sh` | `:61` |
| ٥ | فك الضغط → `docker compose up -d --build web` | `remote-deploy.sh:14-22` |
| ٦ | تثبيت الـ workflow (بشرط) | `:30-37` |
| ٧ | انتظار `healthy` — **٤٠ محاولة × ٣ ثواني** | `:41-49` |

**الوقت الحقيقي (مقيس 2026-07-17):** **~٦٣ ثانية** لتغيير كود حقيقي · **~١٨ ثانية** لو `app/` متغيّرش. الفضل لـ BuildKit cache mounts على `/app/.next/cache` (كاش مترجم Next) و`/root/.npm` — من غيرهم كل نشرة كانت بتترجم من الصفر (٣–٧ دقايق).

> **الـ `.env` الحقيقي بره `app/` وعمره ما بيتلمس** (`remote-deploy.sh:7`).
>
> **ذكاء في الأمان:** `getkey.mjs` بيفكّ مفتاح n8n **جوّه الكونتينر** (اللي معاه `TOKEN_ENCRYPTION_KEY` أصلاً) عشان القيمة **عمرها ما تلمس تاريخ الشِل ولا اللوج** (`:27-29`).

### ٩.٣ قاعدة «workflow واحد» (ADR-027)

> **قاعدة المالك:** **workflow واحد بس** يملك كل حاجة. تمدّده — **عمرك ما تعمل واحد جديد لكل ميزة**.

المصدر الوحيد للحقيقة: **`n8n/workflows/build-unified.mjs`** (`DECISIONS.md:216-222`).

n8n بيسمح بأكتر من webhook trigger في نفس الـ workflow → فالـ ٣ workflows القدام بقوا **٣ فروع منفصلة في canvas واحد**، كل فرع في **حارة رأسية** خاصة (`lane()` في `:49-52`).

| المدخل | الفرع | السطر |
|---|---|---|
| `POST /webhook/clip-job` | مصنع المسودات | `:273` |
| `POST /webhook/latest` | الباحث عن آخر فيديو | `:395` |
| `POST /webhook/publish` | الناشر | `:499` |

كلهم محميين بـ `x-rf-secret`.

### ٩.٤ مصايد بنية تحتية حقيقية

| المصيدة | التفاصيل |
|---|---|
| **بروكسي Cloudflare لازم OFF** | «DNS only» (سحابة رمادية) عشان Traefik يقدر يكمّل تحدي ACME (`DECISIONS.md:204`) |
| **IPv4** | `curl ifconfig.me` على السيرفر ده **بيرجّع IPv6** — لازم `curl -s -4 ifconfig.me` (`ROADMAP.md:98`) |
| **`APP_URL` إجباري** | ورا Traefik، `new URL(request.url).origin` بيرجّع `http://0.0.0.0:3000` **وبيكسر OAuth**. `getPublicOrigin()` (`oauth/index.ts:23-33`) بيثق في `APP_URL` الأول |
| **الـ healthcheck بـ `node`** | مش `wget`/`curl` — الـ Alpine الصغيّر **مفهوش الاتنين** (`ROADMAP.md:97`) |
| **`n8n_default` لازم يبقى موجود** | `external: true` — الـ compose **بيفشل** لو مش موجود |

---

## ١٠. الحالة الحقيقية دلوقتي — بصراحة كاملة

> **اقرا القسم ده قبل ما تحكي عن المشروع لأي حد.**

### ١٠.١ ✅ شغّال ومتأكّد منه

| الحاجة | الدليل |
|---|---|
| الداشبورد لايف على `dashboard.uwumat9.com` | `ROADMAP.md:72` / `DECISIONS.md:206` — `Up (healthy)` |
| R2 شغّال end-to-end | `ROADMAP.md:77` — round-trip متأكّد منه + ٣ فيديوهات اتعالجت |
| قفل الترميز حلّ الـ load 17× | `docs/PHASE2_WORKFLOW.md:108-131` |
| قواعد chunks تيك توك | «verified live» (`build-unified.mjs:721`) |
| قفل الخزنة (JWT مسروب = 401) | `SECURITY.md:31` |
| **الـ workflow الموحّد لايف** | **متأكّد منه على n8n (2026-07-17):** «Reels Factory — Unified» = **ACTIVE**، والـ ٣ القدام (`E2IP9kqrWqz2YXKx`, `gCYURlgurODF7M0V`, `n8KR8Cymp7rMtipM`) = **off**. **مفيش webhook paths مكرّرة.** ⚠️ **الـ ID بتاع الموحّد بيتغيّر كل نشرة** — `build-unified.mjs` بيمسح وبيعيد الإنشاء، فمتعتمدش عليه في أي سكربت |
| **شغل الجلسة الأخيرة منشور** | OAuth-first + Deep Ocean + مركز النشاط + نشر تيك توك — الكونتينر `Up (healthy)` بعد آخر `deploy.ps1` |
| **تسجيل دخول تيك توك** | **اتأكّد لايف** — شاشة الموافقة بتظهر والتوكن بيتخزّن (بعد إصلاح `getPublicOrigin`) |

### ١٠.٢ ⚠️ مكتوب بس مش متأكّد / مش منشور

| الحاجة | الحالة |
|---|---|
| ⚠️ **نشر تيك توك (متعدّد الـ chunks)** | **منشور بس عمره ما نجح end-to-end.** إصلاح التقسيم (٢ × ٣٨.١MB لكليب ٧٢.٨MB) لايف — **ولسه محتاج تجربة حقيقية واحدة** |
| ⚠️ **موقع `uwumat9.com`** | التصميم الجديد **مش لايف** — `DECISIONS.md:214` بيقول «محتاج رفع يدوي لـ Pages» |
| ⚠️ **أي منصة متصلة فعلاً** | **مش قابل للتحديد من الكود** — الحالة في صفوف `org_secrets` مش في الريبو. (تيك توك: تسجيل الدخول **اتأكّد لايف**) |
| ⚠️ **قيم الهيدرز** | **الأسماء في الكود** (`n8n-pipeline.ts:31` · `server.mjs:436`) — بس **القيم** وهل credential بتاع n8n بيبعت الاسم الصح **مش قابلين للتحقق من الريبو** |

### ١٠.٣ 🔴 ناقص تماماً

| الحاجة | التفاصيل | الأثر |
|---|---|---|
| ~~تجديد التوكن~~ | ✅ **اتبنى واتأكّد منه لايف (2026-07-18)** — §٧.٤. باقي بس: الـ Insights لسه بتقرا التوكن مباشرة من غير ensureFresh | مسار النشر بيجدّد لوحده |
| ~~فحص انتهاء الصلاحية~~ | ✅ **اتصلح** — `status.ts` بيقرا `expiresAt`+`refreshToken` من الـ meta | توكن ميّت غير قابل للتجديد = «انتهت صلاحية الربط» |
| **فصل الحساب** | مكسور في ٣ من ٤ منصات | التوكن بيفضل، الدخول بيتكسر |
| **نشر فيسبوك** | الـ schema بيقبله (`actions.ts:29`) بس **مفيش زرار** (`clip-card.tsx:62-75`) **ومفيش rule في الـ Switch** → بيقع على fallback **الموصول بـ `[]`** (`:939`) | المقطع يبقى `scheduled`، n8n يرجّع 200، **مفيش نشر**، ويتصلّح بعد **١٥ دقيقة** بالمصحّح |
| **مسح من المنصة** | `DELETERS` فيه **فيسبوك بس** (`delete.ts:13-20`) | مسح مقطع منشور على يوتيوب/تيك توك **بيسيب المنشور حيّ** — **رغم إن التأكيد بيوعد بالمسح «من المنصة»** (`clip-card.tsx:122`) |
| **الجدولة** | `/calendar` `EmptyState` — و`posts.scheduled_at` **محدش بيكتبه** | مفيش جدولة أصلاً |
| **المساعد الذكي** | `/assistant` `EmptyState` | مفيش |
| **حارس النشر** | `evaluatePublishGuard()` (`policy.ts:17-28`) **معرّف ومحدش بيندهه** | `daily_post_limit` و`require_publish_confirmation` **مبيفرضوش أي حاجة** — رغم إن `SECURITY.md:76-82` بيقول العكس |
| **اختيار مزوّد AI** | `ai_primary_provider` (`nim`/`ollama`/`gemini`) **بيتكتب ومحدش بيقراه** | Gemini **مثبّت** في n8n. `nim` و`ollama` **مالهمش تنفيذ خالص** |
| **`automation_level`** | بيتكتب ومحدش بيقراه | **مفيش وضع `auto`** — كل نشر يدوي |
| **الاختبارات** | **صفر** | `ROADMAP.md:121` بيعترف. **كل حاجة في الملف ده من قراءة كود، مش من اختبار ناجح** |

### ١٠.٤ 🔴 تعارضات مؤكّدة في الكود

| التعارض | التفاصيل |
|---|---|
| **مسار يوتيوب vs R2** | `Download clip` (`:584`) من **Supabase Storage بس**، بس الـ worker **بيفضّل R2** (`server.mjs:265`) → **404 لو R2 شغّال** |
| **`ENC_PRESET`** | `redeploy-worker.sh:23` بيبعت `medium`، بس `server.mjs:79` افتراضيه `faster` → **اللايف على الأرجح `medium`** |
| **`deploy.sh` مش بيبعت R2** | `deploy.sh:46-56` بيسيب متغيرات R2 → **fallback صامت لـ Supabase** بحد ٥٠MB. **`redeploy-worker.sh:19-22` بس اللي بيبعتهم** |
| **`getkey.mjs` مش بيتشحن** | `remote-deploy.sh:30` بيشترط وجوده، `deploy.ps1:53-54` **مبيبعتوش** → **تثبيت الـ workflow بيتخطّى بصمت**، والسكربت بيطبع «live» عادي |

### ١٠.٥ 🔴 مشاكل أمان

| المشكلة | التفاصيل |
|---|---|
| **تسجيل عام = ملكية كاملة** | أي حد يسجّل بياخد `org_id` بتاعك بدور `owner` (`0002_rls.sql:82,86`) |
| **`n8n_connections` مكشوف للعميل** | `0003:35` بيدّي `authenticated` صلاحيات كاملة — **تقوية «صفر صلاحيات» بتاعة الخزنة (`0005:39-41`) مطبّقتش هنا عمداً** |
| **أسرار مسرّبة** | `ROADMAP.md:115` — `SUPABASE_SERVICE_ROLE_KEY` + `TOKEN_ENCRYPTION_KEY` ظهروا في سكرين شوتس **ولسه محتاجين تدوير** |
| **مفيش نسخة احتياطية للأسرار** | `/root/reels/.env` هو **النسخة الوحيدة** (`ROADMAP.md:116`) |

### ١٠.٦ ⚠️ دوكيومنتيشن كذّاب (متثقش فيه)

| الملف | المشكلة |
|---|---|
| `ARCHITECTURE.md` | **الأسماء اللي فيه خيالية** — `ContentRepository`, `LlmProvider`, `MediaGenerator` (`:39-41`) **ولا واحدة موجودة**. بس **الـ ports الحقيقية موجودة فعلاً**: `ObjectStore` · `PipelineTrigger` (`n8n/types.ts:23-30`) · `OAuthProvider` (`oauth/providers.ts:253`) · `InsightsAdapter` (`insights/index.ts:10-13`) · `Deleter` (`publishing/delete.ts:10-12`) — **الملف محتاج يتكتب على الحقيقة، مش إن المعمارية غلط** |
| `n8n/README.md` | **١٠٠٪ خيالي** — بيقول n8n في `docker-compose.yml` (مش موجود)، وبيعدّد ٦ workflows (مفيش ولا واحد)، وبيقول `N8N_WEBHOOK_BASE` (**صفر كود بيقراه**) |
| `docs/PHASE2_WORKFLOW.md` | **كل رقم فيه قديم**: بيقول `veryfast`/CRF 20 (الحقيقي `faster`/CRF 17)، ٣٠ دقيقة timeout (الحقيقي ٤٥)، «٣-٥ لحظات» (الحقيقي ٣ مقفولة)، وبيوثّق `killOrphans` **اللي مش موجود** |
| ~~`SECURITY.md`~~ | ✅ **اتشال — والقرار إنه مايرجعش (§11 + ADR-045).** كان بيقول تشفير لـ`platform_accounts` (جدول بلا كود) وتدقيق في `agent_actions` (محدش بيكتبه) وCaddy (اتشال بـADR-025). **سياسة الإفصاح دلوقتي عنوان في `README.md`** — مكان واحد بيتقرا أحسن من ملف تاني بيتنسى ويقدم |
| `supabase/README.md` | **ترتيب التطبيق بيسيب 0004–0007** → قاعدة من غير خزنة ولا تخزين ولا dedup |
| `docs/GO_LIVE.md` + `DEPLOY_DASHBOARD_STEPS.md` | لسه بيقولوا `docker compose up -d --build web caddy` — **الأمر ده بيفشل**، مفيش خدمة caddy. ✅ **`CLAUDE.md` اتصلّح (2026-08-05)** والـ`Caddyfile` اليتيم في الروت **اتمسح**؛ الملفين دول لسه محتاجين تصليح |
| `CLAUDE.md:298` (اتصلّح) | كان بيوجّه على `scratchpad/db/getn8n.mjs` — **المسار ده مش موجود**. الحقيقي `n8n/workflows/getn8n.mjs`، و**بيفكّ `v1` بس** (ISSUES §SEC-12) |

### ١٠.٧ ⚠️ تفاصيل صغيرة بس مهمة

| التفصيلة | التأثير |
|---|---|
| **نافذة ٩٥–١٢٠ ثانية مش مفروضة في أي كود** | نص برومبت بس (`:160`). الـ schema بيحدّد `NUMBER` بس، والفلتر (`:204`) بيتشيّك `end > start` بس، والـ worker بيرفض `> 180` بس. **لحظة ٢٠ ثانية هتعدّي كل البوابات** |
| **«عدم التداخل» مش مفروض** | مفيش أي فحص تداخل |
| **`'failed'` عمره ما بيتكتب** | موجود في الـ constraint وفي الواجهة — **صفر كتّاب** |
| **لينك تيك توك مش شغّال** | `POST_URL_BUILDERS.tiktok` (`clips.ts:25`) بيبني `@me/video/<publish_id>` — بس `publish_id` **مش video id**، ومسوّدة الـ inbox **مالهاش id عام أصلاً** |
| **يوتيوب دايماً `private`** | مثبّت (`:606`) — بس المقطع بيتعلّم «منشور» والكارت بيعرض لينك **لفيديو انت بس اللي شايفه** |
| **`GET /api/pipeline/status` بيعمل كتابة** | مقصود وموثّق (`route.ts:17-23`) — بس GET بأثر جانبي |
| **نتيجة المصحّح بتتلغي** | `route.ts:45` بينده وبيتجاهل النتيجة → المقطع المرجَّع لسه بيبان `scheduled` **لحد الـ poll اللي بعده** |
| **بوابة الأدمن إيميل مثبّت** | `layout.tsx:38` بيقارن بـ `hawser122@gmail.com` — رغم إن الاستعلام بيجيب `role` **وعمره ما بيستخدمه** |
| **صيغة التشفير مكرّرة ٤ مرات** | `encryption.ts` + `seed-tiktok-secrets.mjs:33-44` + `...-standalone.mjs:38-50` + `getkey.mjs:27-33` — **مفيش اختبار بيثبّت الصيغة**. أي انحراف = صفوف مش قابلة للفك |
| **قائمة الخطوات مرآة يدوية** | `steps.ts:11-14` — أي إعادة تسمية في الـ builder **بتحوّل كل مهمة لـ `other` بصمت**. **مفيش اختبار بيفرض ده** |
| **الـ builders القدام لسه موجودين** | `build-workflow.mjs`, `build-resolver.mjs`, `build-publish.mjs` — تشغيل أي واحد فيهم = **webhook paths مكرّرة** |
| **`db.ts` بيغطي ١٢ من ١٩ جدول** | أي استعلام على الباقي **بدون أنواع** |

---

## ١١. الخطوات الجاية

### الأول — اللي فاضل من النشر

| # | المهمة | الحالة |
|---|---|---|
| ~~١~~ | ~~`powershell -File scripts/deploy.ps1`~~ | ✅ **اتعمل** — الكونتينر `Up (healthy)` |
| ~~٢~~ | ~~اشحن `getkey.mjs`~~ | ✅ **اتصلح** — `deploy.ps1` بيشحنه دلوقتي |
| ~~٣~~ | ~~عطّل الـ ٣ workflows القدام~~ | ✅ **اتعمل** — الموحّد ACTIVE لوحده |
| ١ | **جرّب نشر تيك توك مرة واحدة** | 🔴 **الخطوة الجاية** — الإصلاح لايف بس عمره ما اتجرّب |
| ٢ | سجّل الـ redirect URIs في كونسول يوتيوب/فيسبوك/إنستجرام | `https://dashboard.uwumat9.com/auth/<platform>/callback` |
| ٣ | ارفع `uwumat9-site` على Cloudflare Pages | مطلوب لمراجعة تطبيق تيك توك (ToS/Privacy) |

### تاني — إصلاحات حرجة (بالترتيب)

| # | المهمة | الأثر |
|---|---|---|
| ١ | 🔴 **دوّر الأسرار المسرّبة** | `TOKEN_ENCRYPTION_KEY` + service-role key. **تحذير: التدوير بيبطّل كل الأسرار المخزّنة** |
| ٢ | 🔴 **اقفل التسجيل العام** | أي حد بياخد ملكية كاملة دلوقتي |
| ~~٣~~ | ~~ابني تجديد التوكن~~ ✅ **اتعمل 2026-07-18** (§٧.٤) | مسار النشر بيجدّد لوحده |
| ٤ | 🔴 **صلّح فصل الحساب** | ضيف مفاتيح التوكن للـ registry |
| ٥ | 🔴 **صلّح تعارض يوتيوب/R2** | خلّي `Download clip` يستخدم `storageUrl` زي تيك توك |
| ~~٦~~ | ~~خلّي الحالة تقرا `expiresAt`~~ ✅ **اتعمل 2026-07-18** | الحالة صادقة دلوقتي |
| ٧ | ⚠️ **اشحن `s3.mjs` في git** | نسخة نضيفة **مش هتبني** |
| ٨ | ⚠️ **وحّد `deploy.sh` مع `redeploy-worker.sh`** | R2 + preset مختلفين |

### تالت — إكمال الناقص

| المهمة |
|---|
| فرع نشر فيسبوك في الـ Switch (أو شيل `facebook` من الـ schema) |
| مسح من يوتيوب/تيك توك (`DELETERS`) |
| اشتقاق Page token الحقيقي بـ `/me/accounts` |
| فرض نافذة ٩٥–١٢٠ ثانية في `Parse moments` |
| نده `evaluatePublishGuard()` فعلاً |
| اختبارات: دورة تشفير، آلة حالات المقاطع، تطابق أسماء العقد |

### رابع — الدوكيومنتيشن

| المهمة |
|---|
| اكتب `ARCHITECTURE.md` من الأول (خيالي بالكامل) |
| امسح `n8n/README.md` أو اكتبه تاني |
| صلّح ترتيب الـ migrations في `supabase/README.md` (0004–0007 ناقصين) |
| امسح `Caddyfile` + مراجع caddy من `GO_LIVE.md` و`DEPLOY_DASHBOARD_STEPS.md` |
| امسح الـ builders القدام بعد ما الموحّد يثبت نفسه |

---

## ملحق: خريطة سريعة «من الخطوة للكود»

| عايز تفهم إيه | روح فين |
|---|---|
| السكيما كلها | `supabase/migrations/0001_schema.sql` |
| الأمان (RLS) | `supabase/migrations/0002_rls.sql` |
| الخزنة | `supabase/migrations/0005_org_secrets.sql` + `app/src/lib/secrets/vault.ts` |
| التشفير | `app/src/lib/crypto/encryption.ts` |
| **الـ workflow كله** | `n8n/workflows/build-unified.mjs` ← **المصدر الوحيد** |
| التنزيل + الترميز | `media-worker/server.mjs` |
| رفع R2 | `media-worker/s3.mjs` |
| آلة حالات المقاطع | `app/src/lib/data/clips.ts:117-155` |
| أزرار المراجعة والنشر | `app/src/app/(dashboard)/pipeline/actions.ts` |
| الشفاء الذاتي | `app/src/lib/publishing/reconcile.ts` — **بلا منادٍ حاليًا** (`BUG-4`) |
| مبني / قريبًا (المحركات والسطوح المعلنة) | `app/src/lib/engines/registry.ts` — المصدر الوحيد للحالة؛ `components/ui/SoonBadge.tsx` يرسمها (`ADR-058`) |
| OAuth | `app/src/lib/oauth/providers.ts` |
| مركز النشاط | `app/src/lib/studio/derive.ts` (`view.activity`) — *`lib/pipeline-status/service.ts` اتشال 2026-10-22 (`W-15`)* |
| التصميم | `app/src/app/globals.css` |
| النشر | `scripts/deploy.ps1` + `scripts/remote-deploy.sh` |
| القرارات المعمارية | `DECISIONS.md` |
| الحالة + الديون التقنية | `ROADMAP.md` |
