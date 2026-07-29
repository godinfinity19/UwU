# UwUMat9 — Site (Legal + Landing) → **uwumat9.com**

موقع UwUMat9 الرسمي: صفحة تعريفية + سياسة الخصوصية + شروط الخدمة — مبني بنظام تصميم
«Aurora Glass» (Apple iOS × Glassmorphism، عربي RTL). ملفات ثابتة 100% — بدون build.

**الدومين:** `uwumat9.com` (GoDaddy) · **الاستضافة:** Cloudflare Pages (مجاني، bandwidth
غير محدود، مسموح تجاريًا — يستحمل startup كاملة).

## النشر على Cloudflare Pages (مرة واحدة)

### أ) نقل الدومين لـ Cloudflare (DNS فقط — الملكية تفضل عند GoDaddy)
1. من [dash.cloudflare.com](https://dash.cloudflare.com) → **Add a domain** → `uwumat9.com` → خطة **Free**.
2. Cloudflare هيدّيك **2 nameservers** (مثل `xxx.ns.cloudflare.com`).
3. في GoDaddy → My Products → uwumat9.com → **DNS / Nameservers** → **Change** →
   الصق الاثنين → Save. (التفعيل من دقائق لساعات).

### ب) رفع الموقع على Pages
1. Cloudflare dashboard → **Workers & Pages** → **Create** → **Pages**.
2. الأسهل: **Upload assets** (اسحب مجلد `uwumat9-site` كامل) — أو اربط GitHub repo
   للنشر التلقائي مع كل push.
3. بعد الرفع → تبويب **Custom domains** → **Set up a custom domain** → `uwumat9.com`
   (وبعدها أضف `www.uwumat9.com` برضه — Cloudflare بيظبط الـDNS تلقائيًا).

## النشر بعد كده (سطر واحد)

اسم المشروع الفعلي على Cloudflare هو **`uwumate9site`** (مش `uwumat9`)، وفرع الإنتاج `main`:

```bash
wrangler pages deploy uwumat9-site --project-name uwumate9site --branch main
```

من غير `--branch main` الرفع بيطلع **preview** مش production.

> ⚠️ **متحطّش ملف `_redirects` فيه قواعد clean-URL.** Pages بتقدّم `privacy.html`
> على `/privacy` **تلقائيًا** وبتعمل 308 من `/privacy.html` للرابط النضيف — فأي
> قاعدة `/privacy → /privacy.html 200` بتعمل **حلقة إعادة توجيه لا نهائية** وتوقّع
> كل الصفحات القانونية (حصل فعلًا واتصلح 2026-07-26).
>
> ملف `vercel.json` موجود احتياطيًا لو رجعنا لـ Vercel يومًا — Pages بيتجاهله.

> ⚠️ **الدومين الأساسي `uwumat9.com` لسه على صفحة GoDaddy المؤقتة** — المربوط
> بالمشروع هو `www.uwumat9.com` بس. لازم يتضاف `uwumat9.com` من
> **Workers & Pages → uwumate9site → Custom domains**، لأن الروابط المقدّمة
> لتيك توك/ميتا/جوجل مبنية على الدومين الأساسي.

## الروابط النهائية (للصق في فورم TikTok)

- **Terms of Service URL:** `https://uwumat9.com/terms`
- **Privacy Policy URL:** `https://uwumat9.com/privacy`
- **Web/Desktop URL:** `https://uwumat9.com`

## توثيق الدومين في TikTok (URL verification)

لما TikTok يطلب توثيق الـ URL property، اختَر أي طريقة:

- **DNS TXT (الأسهل بعد النقل لـ Cloudflare):** TikTok بيدّيك سجل TXT → أضِفه في
  Cloudflare → DNS → Records → **Add record** (Type: TXT, Name: `@`, Content: الكود).
- **طريقة الملف:** حط ملف التوثيق (مثل `tiktokXXXX.txt`) في جذر المجلد ده → إعادة رفع/push.
- **طريقة الـ meta tag:** ضيف الوسم داخل `<head>` في `index.html` → إعادة رفع/push.

> ابعت كود التوثيق لـ Claude وهو هيضيفه ويجهّز كل حاجة.

## بنية الملفات

```
index.html      الصفحة التعريفية (عربي RTL)
privacy.html    سياسة الخصوصية (EN أساسي + AR)
terms.html      شروط الخدمة (EN أساسي + AR)
styles.css      نظام تصميم «Apple» (ADR-033) — فاتح افتراضي + داكن مشتق
assets/         اللوجو (A2) + favicon
vercel.json     احتياطي لـ Vercel (cleanUrls) — Cloudflare Pages يتجاهله
```
