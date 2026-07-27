# 🌌 PRD & Design Specification Master Prompt — ZAC ERP / Reels Factory
> **الوثيقة الشاملة لمواصفات المنتج ونظام التصميم الماستر (Master Prompt & PRD Design System)**
> **تاريخ الإصدار:** 27 يوليو 2026 | **الإصدار:** V2.0 Spatial Cyber Glass

---

## 1) الرؤية والأهداف الأسطورية للمشروع (Product Vision & Core Purpose)

**Reels Factory (ZAC ERP)** هو نظام أتمتة وتخطيط موارد المؤسسات (ERP/CRM) المخصص لصناع المحتوى والوكالات الرقمية. يهدف النظام إلى تحويل الفيديوهات الطويلة (Podcasts / YouTube Videos / Webinars) أوتوماتيكياً بالكامل إلى مقاطع رأسية القصيرة (Reels / Shorts / TikToks) بجودة 1080p ونشرها عبر جميع المنصات الاجتماعية بضغطة زر أو عبر جدولة أتمتة كاملة.

### الأهداف الاستراتيجية:
1. **الأتمتة الكاملة (End-to-End Automation):** استخراج المقاطع، تقييم الانتشار بالذكاء الاصطناعي، التعديل، والنشر المتزامن بدون تدخل بشري عند تفعيل الوضع التلقائي.
2. **الأداء وجودة المخرجات (Museum-Grade Quality):** معالجة الصوت بفرز الضوضاء، قص عمودي دقيق 9:16، وتنسيق الأبعاد بدقة HD.
3. **أمان معتمد وحماية البيانات (Enterprise-Grade Security):** تشفير مفاتيح منصات التواصل الاجتماعي ورموز OAuth في خزنات مشفرة (AES-256-GCM) لا تظهر لأي طرف خارجي.

---

## 2) نظام التصميم والـ UI/UX الكامل (Spatial Cyber Glass / Obsidian V2)

نظام تصميم مستقبلي فاخر يعتمد على الأسطح الزجاجية البلورية الداكنة (Obsidian Glass) وتوهجات النيون الإلكترونية (Electric Cyan & Hyper Violet) مع أنيميشن Framer Motion تفاعلي وسلس.

### أ) لوحة الألوان والهوية (Color Palette Tokens)
- **الخلفية القاعية (Midnight Canvas):** `#070a14` (Obsidian Void)
- **أسطح البطاقات الزجاجية (Glass Surface):** `rgba(15, 23, 42, 0.65)` مع بلور `backdrop-filter: blur(16px)` وحواف `1px solid rgba(255, 255, 255, 0.12)`
- **اللون الرئيسي التفاعلي (Primary Accent):** Electric Cyan `#06b6d4` / `#00f2fe`
- **اللون الثانوي التفاعلي (Secondary Accent):** Hyper Violet `#8b5cf6` / `#a855f7`
- **ألوان حالات النظام (Status Indicators):**
  - **منشور/نجاح (Success):** Emerald Green `#10b981` / `#34d399`
  - **مجدول/انتظار (Warning):** Amber `#f59e0b` / `#fbbf24`
  - **فشل/خطأ (Danger):** Rose Crimson `#f43f5e` / `#fb7185`

### ب) الخطوط والطباعة (Typography Scale)
- **الاتجاه والأصل:** دعم كامل وبنيوي للغة العربية والاتجاه من اليمين إلى اليسار (RTL First).
- **خط العناوين والعرض (Display Font):** `Cairo` و `IBM Plex Sans Arabic` لجميع العناوين والبطاقات.
- **خط البيانات والأرقام (Data & Numbers):** `Space Grotesk` و `Space Mono` مع خيار `tabular-nums` لضمان محاذاة الأرقام والإحصائيات.
- **سلم الأحجام:**
  - `Hero Display`: 56px / Line Height 1.05 / Font Weight 800
  - `Display Large`: 38px / Line Height 1.2 / Font Weight 800
  - `Section Title`: 24px / Line Height 1.3 / Font Weight 700
  - `Body Base`: 16px / Line Height 1.5 / Font Weight 500
  - `Caption / Micro`: 12px / Line Height 1.35 / Font Weight 600

### ج) الحواف، الظلال، والتوهجات (Radii, Shadows & Glows)
- **قواعد الانحناء (Border Radius):**
  - `Small`: 10px (للحقول والأزرار الصغيرة)
  - `Medium`: 14px (للمودال والنوافذ)
  - `Card / Large`: 20px (لبطاقات البيانات)
  - `Pill / Full`: 9999px (للأزرار الرئيسية والشارات)
- **مؤثرات الظلال والتوهج (Neon Shadows & Glows):**
  - `box-shadow: 0 8px 32px rgba(0,0,0,0.37), inset 0 1px 0 rgba(255,255,255,0.1)` (للبطاقات)
  - `box-shadow: 0 0 25px rgba(6,182,212,0.35)` (للتوهج النيوني التفاعلي عند التحويم)

### د) الحركات والأنيميشن (Framer Motion Primitives)
- **`FadeIn`**: ظهور تدريجي مع صعود سلس لجميع العناصر عند تحميل الصفحة.
- **`Stagger` & `StaggerItem`**: ظهور متتابع بفاصل زمن 0.08 ثانية للبطاقات والقوائم.
- **`RevealOnScroll`**: تفعيل الأنيميشن عند التمرير والوصول للعنصر بالشاشة.
- **`MotionCard` & `Tilt`**: تفاعل الحركة وإمالة البطاقات 3D مع حركة الماوس.
- **`AnimatedNumber`**: عداد تصاعدي انسيابي للأرقام والإحصائيات.

---

## 3) معمارية النظام والبنية التحتية (Technical Architecture)

```
 [ Client Browser (Next.js 14 RTL) ]
               │
               ▼
 [ Server Actions / Next.js API Routes ]
        │                  │
        ▼                  ▼
 [ Supabase Postgres ] [ n8n Automation Engine ]
 (Auth / RLS / Vault)      │
                           ▼
                 [ RF Media Worker API ] ◄──► [ Google Gemini AI ]
                 (yt-dlp + ffmpeg)
                           │
                           ▼
               [ Cloudflare R2 Storage ]
```

1. **الواجهة الأمامية (Frontend Framework):** Next.js 14 (App Router) + React 18 + TypeScript Strict + Tailwind CSS + Framer Motion + Lucide Icons + Recharts.
2. **قواعد البيانات والأمان (Backend & Auth):** Supabase PostgreSQL + Auth (SSR HttpOnly Cookies) + Row Level Security (RLS) + Encrypted Vault (`org_secrets`).
3. **محرك الأتمتة (Automation Engine):** n8n Workflow Automation مقترن بشرط تمنّع التضارب (Queue Mutex) لتنفيذ مهام القص والنشر.
4. **خادم المعالجة والميديا (Media Worker):** خادم Node.js مستقل يضم `yt-dlp` و `ffmpeg` ومزود توكنات `bgutil` لتنزيل وقص المعالجات العمودية 1080p.
5. **التخزين السحابي (Object Storage):** Cloudflare R2 للتخزين المؤقت للمقاطع والصورة المصغرة عبر روابط موقعة قصيرة الأجل (Signed URLs).

---

## 4) شاشات المنظومة ومواصفات الواجهات (Screen Manifest & Features)

### 1. صفحة الهبوط الرئيسية (`/`)
- **شريط التنقل العائم (`MarketingNav`):** شعار متوهج، روابط سريعة للـ Wireframes، وزر دخول فوري للأدمن (`admin / admin`).
- **قسم البطل المباشر (`Hero`):** عنوان بطل متدرج النيون مع شاشة محاكاة تفاعلية (Interactive Simulator Wireframe) تسمح بتجربة وضع رابط يوتيوب ومعاينة استخراج 3 مقاطع عمودية 9:16 مع درجات قابلية الانتشار.
- **مسار العمل الخطوي (`HowItWorks`):** بطاقات زجاجية تفاعلية للخطوات الاربع (الصق الرابط → تحليل الذكاء الاصطناعي → المعالجة والقص → النشر المتزامن).
- **شبكة المميزات والأتمتة (`Features`):** بطاقات لمميزات النظام، التشفير بـ AES-256، وأفضل مواعيد النشر.
- **الإحصائيات الحية (`StatsBand`):** عدادات حركية متفاعلة مع خطوط بيانية نيونية.

### 2. صفحة تسجيل الدخول والدخول السريع (`/login`)
- **دعم الدخول الفوري للأدمن:** تفعيل الدخول المباشر بحساب `admin` / `admin` بنقرة واحدة لتجربة الداشبورد بالكامل دون الحاجة لإعداد إيميل خارجي.
- **خيارات متعددة:** دعم كلمة السر، الرابط السحري (Magic Link)، وربط منصات OAuth.

### 3. الداشبورد الرئيسية (`/overview`)
- **بطاقات KPI التفاعلية:** إجمالي المقاطع، المنشورة، بانتظار المراجعة، ومتوسط قابلية الانتشار مع عدادات تصاعدية وخطوط Sparklines.
- **قسم البطل التفاعلي (`HeroSection`):** ملخص الأداء مع كورة WebGL ثلاثية الأبعاد متفاعلة.
- **رؤى الذكاء الاصطناعي (`AiInsightCard`):** بطاقة دوارة تعرض اقتراحات وتحليلات Gemini التلقائية للمحتوى.
- **الرسوم البيانية والحركات:** رسم بياني مساحي للإنتاج اليومي، وتوزيع الحالات بـ Donut Chart زجاجية.

### 4. استوديو وخطة الإنتاج (`/pipeline` & `/studio`)
- **بطاقات المقاطع (Clip Cards 9:16):** معاينة فيديو عمودي مباشر مع أزرار تشغيل، شارات نسبة الانتشار، خيارات التعديل والحذف، وأزرار الاعتماد والرفض والنشر السريع.
- **استوديو النشر المتعدد (`PublishModal`):** نافذة منبثقة زجاجية تسمح باختيار المنصات المربوطة (YouTube Shorts, Instagram Reels, TikTok, Facebook Reels, Snapchat Spotlight) وتعديل العنوان والهاشتاجات لكل منصة بشكل مستقل ثم النشر أو الجدولة.

### 5. إدارات المنظومة والأدوات الأخرى:
- **الاتصالات وحسابات المنصات (`/connections`):** إدارة ربط OAuth والتحقق من حالة الاتصال بـ n8n.
- **التحليلات والمواعيد الذكية (`/analytics`):** خريطة توزع الجمهور الجغرافي وتوصيات المواعيد الذهبية للنشر.
- **الأدوات وسيناريوهات التكلفة (`/tools`):** حاسبة العائد والتكاليف المتوقعة حسب حجم الإنتاج.
- **مكتبة المحتوى والأفكار (`/content`, `/ideas`):** إدارة الأرشيف واستخراج الأفكار الجديدة.
- **الإعدادات والبروفايل (`/settings`, `/profile`, `/assistant`):** ضبط قواعد الأتمتة، حدود النشر اليومي، والتحدث مع المساعد الذكي.

---

## 5) الماستر برومبت الموجه للذكاء الاصطناعي (AI Master Prompt)

> **انسخ واستخدم الماستر برومبت التالي لأي مطور أو نموذج ذكاء اصطناعي لبناء أو تطوير أي جزء في المشروع:**

```markdown
You are an expert Senior Full-Stack Engineer and UI/UX Designer specializing in Next.js 14, React 18, TypeScript, Tailwind CSS, Framer Motion, Supabase, n8n, and Cloudflare Infrastructure.

Your mission is to maintain, build, and expand the "Reels Factory / ZAC ERP" platform following these STRICT design and code architecture laws:

### 1. UI/UX & Design Constitution (Spatial Cyber Glass / Obsidian V2 - ADR-034):
- Theme Canvas: Deep Midnight Obsidian Void `#070a14` with a spatial background grid mesh.
- Card Material: Glassmorphism `rgba(15, 23, 42, 0.65)` with `backdrop-filter: blur(16px)` and 1px specular border `rgba(255, 255, 255, 0.12)`.
- Primary Accent: Electric Cyan `#06b6d4` / `#00f2fe`.
- Secondary Accent: Hyper Violet `#8b5cf6` / `#a855f7`.
- Typography: Cairo & IBM Plex Sans Arabic for UI, Space Grotesk / Space Mono for numbers with `tabular-nums`.
- RTL First: Full native Right-to-Left Arabic layout using logical CSS properties (`ps-*`, `pe-*`, `ms-*`, `me-*`).
- Motion: Use Framer Motion (`FadeIn`, `Stagger`, `RevealOnScroll`, `MotionCard`, `Tilt`, `AnimatedNumber`) for fluid, 60fps micro-interactions.

### 2. Code Quality & Security Laws:
- TypeScript Strict Mode (Zero `any` types).
- Parse and validate all boundaries with `zod`.
- Never expose API keys or secrets in source code; retrieve via encrypted `org_secrets` Vault.
- Pure clean architecture: UI → Application/Services → Domain ← Infrastructure/Adapters.
- Zero conversational fluff; produce clean, tested, functional code.

When generating or editing UI/UX or backend features, adhere 100% to this master specification.
```

---
*تم اعتماد هذه الوثيقة كدليل رسمي وهندسي لمشروع ZAC ERP / Reels Factory.*
