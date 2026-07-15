# Deployment — دليل النشر (Production)

> **الخلاصة أولًا:** الداشبورد (تطبيق Next.js) **لا يُرفَع على Cloudflare Pages**.
> Cloudflare Pages يستضيف **ملفات ثابتة فقط** (HTML/CSS/JS)، وهو مناسب للموقع
> التعريفي/القانوني `uwumat9-site/` فقط. أمّا الداشبورد فهو **تطبيق سيرفر حيّ**
> (Server Actions، جلسات Supabase، أسرار مشفّرة، API routes) — لازم يشتغل على
> **Node.js server** يعمل باستمرار. مكانه الصحيح: **الـ VPS بتاعك عبر Docker + Caddy**
> (نفس السيرفر اللي عليه n8n)، أو منصّة Node مُدارة زي **Vercel**.

---

## لماذا لا يعمل الداشبورد على Cloudflare Pages؟

| | الموقع التعريفي `uwumat9-site/` | الداشبورد `app/` |
|---|---|---|
| النوع | ملفات ثابتة | تطبيق Next.js (server) |
| يحتاج سيرفر Node شغّال 24/7 | ❌ لا | ✅ نعم |
| Server Actions / API routes | ❌ | ✅ (login, signup, connections, pipeline) |
| جلسات Supabase (كوكيز httpOnly) + middleware | ❌ | ✅ |
| أسرار السيرفر (`SUPABASE_SERVICE_ROLE_KEY`, `TOKEN_ENCRYPTION_KEY`) | ❌ | ✅ (لا تُكشف للمتصفح أبدًا) |
| **المضيف الصحيح** | **Cloudflare Pages** ✅ | **VPS (Docker) أو Vercel** ✅ |

الداشبورد مبني بـ `output: 'standalone'` (راجع [`app/next.config.mjs`](../app/next.config.mjs))،
يعني `next build` بيطلّع سيرفر Node (`server.js`) لازم يشتغل — مش مجرّد ملفات تُرفع.

---

## المبادئ (Constitution)
- الأسرار عبر env فقط؛ لا شيء حسّاس في git (§8).
- خدمات بلا حالة؛ قابلة للتوسّع أفقيًا (§9).
- الفشل السريع عند غياب/خطأ الإعدادات وقت الإقلاع (§5، §A1).

---

## المسار (أ) — الإنتاج على الـ VPS عبر Docker + Caddy (الموصى به)

كل البنية جاهزة في الريبو:
[`docker-compose.yml`](../docker-compose.yml) + [`Caddyfile`](../Caddyfile) +
[`app/Dockerfile`](../app/Dockerfile). Caddy بيعمل **HTTPS تلقائي** (Let's Encrypt).
السيرفر: `srv1818288.hstgr.cloud` (Hostinger — نفس بوكس n8n).

### الخطوات

1. **جهّز `.env`** في جذر الريبو على السيرفر (انسخ من `.env.example` واملأ القيم الحقيقية):
   ```
   APP_DOMAIN=app.uwumat9.com        # الدومين اللي هيخدم الداشبورد
   APP_URL=https://app.uwumat9.com
   NEXT_PUBLIC_SUPABASE_URL=...
   NEXT_PUBLIC_SUPABASE_ANON_KEY=...
   SUPABASE_SERVICE_ROLE_KEY=...
   TOKEN_ENCRYPTION_KEY=...          # 32 بايت base64
   # + R2_* و N8N_* حسب المرحلة
   ```
   > `NEXT_PUBLIC_*` لازم تكون موجودة **وقت البناء** (Next بيدمجها في الـ bundle) —
   > `docker-compose.yml` بيمرّرها كـ build args تلقائيًا من `.env`.

2. **DNS في Cloudflare:** أضِف سجل `A` باسم `app` يشير إلى IP الـ VPS
   (مثلاً `app.uwumat9.com → <VPS_IP>`). خلّي **Proxy = DNS only (سحابة رمادية)**
   أول مرة عشان Caddy يقدر يصدر شهادة TLS (بعد نجاح الإصدار تقدر تشغّل الـ proxy لو حبيت).
   > `uwumat9.com` نفسه (الموقع التعريفي) يفضل على Cloudflare Pages؛
   > `app.uwumat9.com` (الداشبورد) يشير للـ VPS. الدومينان منفصلان.

3. **ابنِ وشغّل على السيرفر:**
   ```bash
   ssh -i <deploy-key> root@srv1818288.hstgr.cloud
   cd /path/to/repo && git pull
   docker compose up -d --build web caddy
   docker compose logs -f caddy   # تأكد من صدور شهادة TLS
   ```

4. **تأكيد:** افتح `https://app.uwumat9.com` → صفحة الدخول تظهر بخلفية Light Pillar،
   تقدر تعمل حساب/تسجّل دخول وتدخل الداشبورد عادي. فحص الصحّة: `/api/health`.

### تحديثات لاحقة (release)
```bash
git pull && docker compose up -d --build web   # Caddy يفضل شغّال، zero-downtime تقريبًا
```

---

## المسار (ب) — Vercel (أبسط تشغيل، بدون إدارة سيرفر)

لو عايز أسهل طريق بدون Docker/VPS:

1. اربط ريبو الـ GitHub بـ Vercel، واضبط **Root Directory = `app`** (المشروع في مجلد فرعي).
2. أضِف نفس متغيّرات البيئة في Vercel → Project → Settings → Environment Variables
   (الـ `NEXT_PUBLIC_*` و`SUPABASE_SERVICE_ROLE_KEY` و`TOKEN_ENCRYPTION_KEY` و`R2_*`).
3. Vercel يبني وينشر تلقائيًا عند كل push. اربط الدومين `app.uwumat9.com` من Vercel → Domains.
4. **ملاحظة CSP:** `app/next.config.mjs` بيضبط ترويسات أمان صارمة تشتغل زيّ ما هي على Vercel.

> اختَر **(أ)** لو عايز كل شيء على بوكس واحد جنب n8n وتحكّم كامل + مجاني (غير إيجار الـ VPS).
> اختَر **(ب)** لو عايز أسرع go-live وأقل صيانة (فيه tier مجاني للمشاريع الصغيرة).

---

## قائمة الصفحات في وضع الإنتاج

الداشبورد **مش صفحة واحدة** — هو تطبيق كامل بكل المسارات دي (كلها تشتغل مع أي مسار أعلاه):

- **عام:** `/` (لاندينج)، `/login` (دخول + إنشاء حساب في نفس الصفحة بتبويبين).
- **الداشبورد (بعد الدخول):** `/overview`، `/pipeline`، `/analytics`، `/calendar`،
  `/ideas` (+ `/ideas/[id]`)، `/tools` (+ `/tools/[id]`)، `/assistant`،
  `/connections` (الاتصال والحسابات)، `/settings`، `/profile`.
- **API/داخلي:** `/api/health`، `/auth/callback`، `/api/connections/*`، `/api/pipeline/*`.

الحماية: `middleware.ts` + إعادة التحقق في `(dashboard)/layout.tsx` — أي مستخدم غير
مسجّل يُعاد توجيهه إلى `/login`.

---

## الموقع التعريفي (`uwumat9-site/`) — على Cloudflare Pages

منفصل تمامًا عن الداشبورد. صفحات قانونية ثابتة (`index.html`, `terms.html`, `privacy.html`)
لتوثيق تطبيق TikTok. النشر: Cloudflare Pages → Upload assets (أو ربط GitHub) →
اربط `uwumat9.com`. تفاصيل في [`uwumat9-site/README.md`](../uwumat9-site/README.md).

---

## Release runbook (مختصر)
1. `npm run typecheck && npm run build` أخضر محليًا.
2. طبّق أي migrations جديدة على قاعدة Supabase.
3. `git push` → (أ) `docker compose up -d --build web` على الـ VPS، أو (ب) Vercel ينشر تلقائيًا.
4. دخان: افتح `/`، `/login`، اعمل دخول، افتح `/overview`، تحقّق `/api/health` = 200.
5. راقب `docker compose logs` (المسار أ) أو Vercel logs (المسار ب).
