# GO-LIVE — رفع الموقع + ربط الداشبورد على دومين فرعي

> دليل عملي خطوة بخطوة. جزءان مستقلّان:
> **(أ)** رفع الموقع التعريفي على Cloudflare Pages (ملفات ثابتة).
> **(ب)** تشغيل الداشبورد على `dashboard.uwumat9.com` من الـ VPS.
> وفي الآخر: **لماذا نفضل على Supabase ومتى نستخدم Cloudflare** (سؤالك المهم).

---

## معمارية المشروع باختصار (اقرأها الأول)

فيه **حاجتين منفصلتين تمامًا**، وكل واحدة ليها استضافة مختلفة:

| | الموقع التعريفي | الداشبورد |
|---|---|---|
| المجلد | `uwumat9-site/` | `app/` |
| النوع | HTML/CSS/JS ثابت | تطبيق Next.js (سيرفر) |
| الدومين | `uwumat9.com` | `dashboard.uwumat9.com` |
| الاستضافة | **Cloudflare Pages** | **الـ VPS (Docker + Caddy)** |

الاتنين على نفس حساب Cloudflare للـ DNS، بس الاستضافة مختلفة لأن الداشبورد سيرفر حيّ مش ملفات.

---

## (أ) رفع الموقع التعريفي على Cloudflare Pages

### إيه اللي بترفعه بالظبط
**كل محتويات مجلد `uwumat9-site/`** (مش المشروع كله). الملفات المطلوبة:
```
uwumat9-site/
├── index.html
├── privacy.html
├── terms.html
├── styles.css
├── light-pillar.js
├── vercel.json           (اختياري — Cloudflare بيقرأ _redirects بدلًا منه، مش مشكلة)
└── assets/               (اللوجو + الفافيكون + three.module.min.js)
```
> **مهم:** الملفات الجديدة اللي فيها أزرار الدخول/الداشبورد اتعملها commit خلاص. اتأكد إنك بترفع آخر نسخة (git pull في مجلد `uwumat9-site`).

### طريقة الرفع (الأسهل — سحب وإفلات)
1. `dash.cloudflare.com` → **Workers & Pages** → **Create** → **Pages** → **Upload assets**.
2. اسحب **محتويات** `uwumat9-site/` (مش المجلد نفسه — الملفات اللي جواه) وارفعها.
3. اسم المشروع: `uwumat9-site` → **Deploy**. هيديك رابط مؤقت `xxxx.pages.dev`.
4. **Custom domains** → **Set up a domain** → اكتب `uwumat9.com` (و `www.uwumat9.com` لو حابب) → Cloudflare بيضيف الـ DNS تلقائيًا لأن الدومين على حسابك.

### الروابط النظيفة (`/privacy` و `/terms`)
Cloudflare Pages بيخدم `privacy.html` على `/privacy` تلقائيًا (extension-less). لو حصلت مشكلة، ضيف ملف اسمه **`_redirects`** جوه `uwumat9-site/`:
```
/privacy    /privacy.html    200
/terms      /terms.html      200
```

### التحديث بعد كده
أي تعديل: ارفع الملفات تاني بنفس الطريقة (أو اربط GitHub repo فيعمل deploy تلقائي مع كل push).

---

## (ب) ربط `dashboard.uwumat9.com` وتشغيل الداشبورد على الـ VPS

الداشبورد تطبيق سيرفر، فبيتشغّل على الـ VPS بتاعك (`srv1818288.hstgr.cloud`، نفس بوكس n8n) عبر **Docker + Caddy** — والبنية جاهزة في الريبو (`docker-compose.yml` + `Caddyfile` + `app/Dockerfile`). Caddy بيعمل شهادة HTTPS تلقائيًا.

### 1) اعرف IP السيرفر
```bash
ssh root@srv1818288.hstgr.cloud "curl -s ifconfig.me"     # ده IPv4 السيرفر
```

### 2) ضيف سجل DNS في Cloudflare
`dash.cloudflare.com` → دومين `uwumat9.com` → **DNS** → **Add record**:
- **Type:** `A`
- **Name:** `dashboard`
- **IPv4 address:** IP السيرفر من فوق
- **Proxy status:** **DNS only** (السحابة رمادية 🔘) ← مهم أول مرة عشان Caddy يقدر يطلع شهادة TLS. بعد ما تشتغل تقدر ترجّعها Proxied لو حبيت.

> النتيجة: `dashboard.uwumat9.com` هيشاور على السيرفر مباشرة.

### 3) جهّز `.env` على السيرفر
في جذر الريبو على السيرفر، ملف `.env` (انسخه من `.env.example`):
```
APP_DOMAIN=dashboard.uwumat9.com
APP_URL=https://dashboard.uwumat9.com
NEXT_PUBLIC_SUPABASE_URL=...            # نفس القيم اللي شغّالة محليًا
NEXT_PUBLIC_SUPABASE_ANON_KEY=...
SUPABASE_SERVICE_ROLE_KEY=...
TOKEN_ENCRYPTION_KEY=...                # 32 بايت base64
R2_ACCOUNT_ID=...  R2_ACCESS_KEY_ID=...  R2_SECRET_ACCESS_KEY=...  R2_BUCKET=...
```
> `Caddyfile` بيقرأ `APP_DOMAIN` تلقائيًا ويخدم عليه مع HTTPS. مفيش تعديل في الكود مطلوب.
> **تحديث Supabase:** ضيف `https://dashboard.uwumat9.com/auth/callback` في Supabase → Authentication → URL Configuration → **Redirect URLs**، وحط `https://dashboard.uwumat9.com` في **Site URL**.

### 4) ابنِ وشغّل
```bash
ssh root@srv1818288.hstgr.cloud
cd /path/to/repo && git pull
docker compose up -d --build web caddy
docker compose logs -f caddy      # استنى سطر إصدار شهادة TLS لـ dashboard.uwumat9.com
```

### 5) تأكيد
افتح **https://dashboard.uwumat9.com** → صفحة الدخول تظهر بخلفية Light Pillar، اعمل حساب/سجّل دخول، هتدخل `/overview`. فحص الصحّة: `https://dashboard.uwumat9.com/api/health` = 200.

الأزرار في الموقع التعريفي دلوقتي بتوصّلك هنا:
- **الداشبورد / Dashboard** → `dashboard.uwumat9.com/overview` (لو مسجّل دخول يدخل عادي، لو لأ الـ layout بيحوّله تلقائيًا لـ `/login`).
- **تسجيل الدخول / Login** → `dashboard.uwumat9.com/login`.

### التحديثات اللاحقة
```bash
git pull && docker compose up -d --build web    # Caddy يفضل شغّال
```

---

## (ج) لماذا نفضل على Supabase — ومتى نستخدم Cloudflare؟

سؤالك مشروع، والجواب: **إحنا فعلاً بنستخدم Cloudflare — بس للحاجات اللي هو الأفضل فيها، ومكملين على Supabase للحاجات اللي هو الأفضل فيها.** مش تعارض، ده تقسيم صحيح.

### التقسيم الحالي (وهو الصح)
| الوظيفة | المزوّد | ليه |
|---|---|---|
| **قاعدة البيانات (Postgres)** | **Supabase** | Postgres حقيقي + RLS (أمان صف-بصف) + 7 migrations + استعلامات في كل صفحة |
| **تسجيل الدخول (Auth)** | **Supabase** | نظام auth كامل جاهز (جلسات، OAuth، إعادة تعيين كلمة السر) — مبنيّ ومختبَر |
| **خزنة الأسرار المشفّرة** | **Supabase** (service-role) | توكنز المنصّات مشفّرة at-rest في جدول محميّ |
| **تخزين الكليبات (فيديو)** | **Cloudflare R2** | 10GB مجاني + **egress مجاني** + ملفات كبيرة — أرخص وأسرع من تخزين Supabase للفيديو |
| **الموقع التعريفي** | **Cloudflare Pages** | ملفات ثابتة، bandwidth غير محدود مجانًا |
| **DNS + الحماية** | **Cloudflare** | إدارة الدومين + CDN |

يعني **Cloudflare مستخدَم بالفعل للتخزين والاستضافة والـ DNS** — وهي بالظبط الحاجات اللي نسخته المجانية أقوى فيها.

### ليه منقلناش الـ DB + Auth لـ Cloudflare كمان؟
- **Cloudflare D1** قاعدة **SQLite** مش Postgres — نقلها معناه **إعادة كتابة كل الاستعلامات + الـ migrations + فقدان RLS** (أمان الصفوف) اللي بيحمي بيانات كل عميل. مجهود أسابيع + مخاطرة كبيرة، من غير مكسب حقيقي دلوقتي.
- **Cloudflare مالوش نظام Auth جاهز** زي Supabase. لو نقلنا، هنبني تسجيل الدخول والجلسات وOAuth من الصفر — ده اللي Supabase بيوفّره مجانًا وجاهز.
- Supabase نسخته المجانية سخيّة كفاية للمرحلة دي (500MB DB + auth كامل + مستخدمين غير محدودين تقريبًا).

### الخلاصة
**مفيش سيرة Supabase بتتقال بالغلط** — هي فعلًا عمود المشروع (DB + Auth + الخزنة)، وCloudflare عمود تاني (R2 + الموقع + DNS). ده أنضف إيكوسيستم للتطبيق ده. لو كبرنا جدًا وحبينا نراجع القرار ده مستقبلًا نعمله كـ epic منفصل بخطة هجرة واضحة — بس مش دلوقتي، ومش لأنه "مشكلة".
