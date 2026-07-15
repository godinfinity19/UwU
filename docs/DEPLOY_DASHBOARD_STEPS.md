# رفع الداشبورد على السيرفر — خطوة بخطوة (للمالك)

> دليل عملي كامل. اتبعه بالترتيب من فوق لتحت. كل خطوة مكتوب فيها:
> **إيه** تعمله · **فين** تعمله · **الأمر/القيمة** بالظبط.

---

## نظرة سريعة — إحنا بنعمل إيه؟

الداشبورد تطبيق سيرفر، فبنشغّله على الـ VPS بتاعك (نفس بوكس n8n) جوّه **Docker**.
٤ مراحل:
1. **نصلّح الـ DNS** — نخلّي `dashboard.uwumat9.com` يشاور على السيرفر الصح.
2. **نوصّل ملفات المشروع للسيرفر** (الريبو مش على GitHub، فهنرفعه zip).
3. **نجهّز ملف `.env`** بالأسرار الحقيقية على السيرفر.
4. **نبني ونشغّل** بأمر Docker واحد.

المدة المتوقعة: ١٥–٣٠ دقيقة.

---

## المرحلة ١ — صلّح الـ DNS في Cloudflare

**المشكلة الحالية:** `dashboard.uwumat9.com` بيشاور على Cloudflare بدل سيرفرك — عشان كده بيجيب 404.

1. افتح **dash.cloudflare.com** → اختر دومين **uwumat9.com** → تبويب **DNS**.
2. دوّر على سجل اسمه **`dashboard`** (نوع A).
   - **لو موجود:** اضغط **Edit**، وغيّر خانة **IPv4 address** لـ:
     ```
     76.13.3.213
     ```
   - **لو مش موجود:** اضغط **Add record**:
     - Type = **A**
     - Name = **dashboard**
     - IPv4 address = **76.13.3.213**
3. خانة **Proxy status**: خلّيها **DNS only** (السحابة رمادية 🔘 مش برتقالية 🟠).
   > مهم جدًا: لازم رمادية عشان Caddy يقدر يطلّع شهادة HTTPS. بعد ما يشتغل، تقدر ترجّعها برتقالية لو حابب.
4. **Save**.

> **تأكيد الـ IP:** لو عايز تتأكد إن `76.13.3.213` هو IP السيرفر الصح، افتح Browser Terminal (المرحلة ٢) واكتب `curl -s ifconfig.me` — الرقم اللي يطلع لازم يطابق. لو اختلف، استعمل اللي طلع من السيرفر.

---

## المرحلة ٢ — افتح Browser Terminal على السيرفر

1. ادخل **hpanel.hostinger.com** → **VPS** → اختر السيرفر بتاعك.
2. من القائمة الجانبية دوّر على **Browser terminal** (أو **Terminal**) واضغط عليه.
3. هتفتحلك شاشة سوداء (سطر أوامر) — دي بتكتب فيها **على السيرفر مباشرة**. كل الأوامر الجاية تتكتب هنا.

اختبار سريع — اكتب ده واضغط Enter:
```bash
curl -s ifconfig.me; echo
```
لازم يطلع IP السيرفر (المفروض `76.13.3.213`).

---

## المرحلة ٣ — وصّل ملفات المشروع للسيرفر

الريبو مش على GitHub، فهنرفعه كملف مضغوط. **على جهازك أنت** (مش على السيرفر):

### أ) اعمل نسخة مضغوطة من المشروع
- افتح مجلد المشروع `e:\n8n ERP ZAC CODES`
- اضغط بالزرّ اليمين على **مجلد `app`** → Send to → Compressed (zipped) folder → هيطلع `app.zip`.
  > مهم: نضغط مجلد `app` بس (هو الداشبورد)، مش كل المشروع.
  > كمان محتاج ٣ ملفات من جذر المشروع: `docker-compose.yml` و `Caddyfile` و `.env.example`.

### ب) ارفعهم على السيرفر (اختَر طريقة)

**الطريقة الأسهل — File Manager بتاع Hostinger:**
1. في hPanel → VPS → **File Manager** (لو متاح) — أو استعمل **SFTP**.
2. اعمل مجلد جديد على السيرفر اسمه `/root/reels` (أو أي اسم).
3. ارفع `app.zip` + `docker-compose.yml` + `Caddyfile` + `.env.example` جوّه المجلد ده.
4. ارجع للـ Browser Terminal وفكّ الضغط:
   ```bash
   cd /root/reels
   unzip app.zip          # لو مفيش unzip: apt-get update && apt-get install -y unzip
   ls                     # لازم تشوف: app  docker-compose.yml  Caddyfile  .env.example
   ```

> **بديل لو عندك SSH من جهازك (PowerShell):** من مجلد المشروع على جهازك:
> ```powershell
> scp -r app docker-compose.yml Caddyfile .env.example root@srv1818288.hstgr.cloud:/root/reels/
> ```

---

## المرحلة ٤ — جهّز ملف `.env` بالأسرار

على **Browser Terminal** (على السيرفر)، جوّه `/root/reels`:

```bash
cd /root/reels
cp .env.example .env
nano .env
```

`nano` محرّر نصوص جوّه التيرمنال. **املأ القيم دي بالأسرار الحقيقية** (موجودة عندك في `app\.env.local` على جهازك — افتحه وانسخ منه):

```
APP_DOMAIN=dashboard.uwumat9.com
APP_URL=https://dashboard.uwumat9.com
NODE_ENV=production

NEXT_PUBLIC_SUPABASE_URL=<انسخه من .env.local>
NEXT_PUBLIC_SUPABASE_ANON_KEY=<انسخه من .env.local>
SUPABASE_SERVICE_ROLE_KEY=<انسخه من .env.local>
TOKEN_ENCRYPTION_KEY=<انسخه من .env.local — 32 بايت base64>

R2_ACCOUNT_ID=<من R2-CREDENTIALS.txt>
R2_ACCESS_KEY_ID=<من R2-CREDENTIALS.txt>
R2_SECRET_ACCESS_KEY=<من R2-CREDENTIALS.txt>
R2_BUCKET=reels-clips
```

- للحفظ في nano: **Ctrl+O** ثم **Enter**، وللخروج: **Ctrl+X**.
- الباقي (n8n / AI / OAuth) سيبه فاضي دلوقتي — مش لازم لأول تشغيل للداشبورد.

> **مهم — حدّث Supabase:** ادخل **supabase.com** → مشروعك → Authentication → **URL Configuration**:
> - **Site URL** = `https://dashboard.uwumat9.com`
> - **Redirect URLs**: أضِف `https://dashboard.uwumat9.com/auth/callback`
> من غير ده، تسجيل الدخول هيفشل بعد الرفع.

---

## المرحلة ٥ — تأكّد إن Docker متسطّب

على السيرفر:
```bash
docker --version && docker compose version
```
- لو طلع أرقام إصدارات → تمام، عدِّ للمرحلة ٦.
- لو قال "command not found" → سطّب Docker:
  ```bash
  curl -fsSL https://get.docker.com | sh
  ```
  (n8n بيشتغل بـ Docker على نفس البوكس غالبًا، فالأرجح متسطّب.)

---

## المرحلة ٦ — ابنِ وشغّل الداشبورد

على السيرفر، جوّه `/root/reels`:
```bash
docker compose up -d --build web caddy
```
- أول مرة بتاخد **٣–٧ دقايق** (بيبني التطبيق). استنى لحد ما يخلّص.
- تابع سجلّ Caddy (شهادة الـ HTTPS):
  ```bash
  docker compose logs -f caddy
  ```
  لما تشوف سطر فيه `certificate obtained` أو اسم `dashboard.uwumat9.com` → اضغط **Ctrl+C** للخروج من السجل (ده مش بيوقّف السيرفر، بس بيوقف عرض السجل).

---

## المرحلة ٧ — تأكيد نهائي

1. افتح المتصفح على **https://dashboard.uwumat9.com** → لازم تظهر **صفحة الدخول** بخلفية Side Rays.
2. اعمل حساب / سجّل دخول → لازم تدخل `/overview`.
3. فحص الصحّة: افتح **https://dashboard.uwumat9.com/api/health** → لازم يرجّع حالة سليمة.
4. جرّب أزرار الموقع التعريفي (`uwumat9.com`) → "الداشبورد" و"تسجيل الدخول" لازم يشتغلوا دلوقتي.

---

## لو حصلت مشكلة

| العرض | السبب المحتمل | الحل |
|---|---|---|
| لسه 404 | الـ DNS لسه بيشاور على Cloudflare | تأكد سجل `dashboard` A = `76.13.3.213` + DNS only، واستنى ٥–١٠ دقايق للانتشار |
| خطأ شهادة HTTPS | Proxy برتقالي في Cloudflare | خلّيه **DNS only** (رمادي)، وأعد `docker compose up -d caddy` |
| صفحة بيضا/خطأ Supabase | القيم في `.env` ناقصة/غلط | راجع `.env`، وأعد `docker compose up -d --build web` |
| الدخول بيفشل | Redirect URL مش مضاف في Supabase | أضِف `https://dashboard.uwumat9.com/auth/callback` |
| build فشل | ذاكرة السيرفر قليلة | جرّب تاني، أو أضِف swap للسيرفر |

## تحديثات لاحقة
أي تعديل في الكود → ارفع الـ `app` تاني (نفس المرحلة ٣) وبعدين:
```bash
cd /root/reels && docker compose up -d --build web
```
