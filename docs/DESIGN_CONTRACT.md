# عقد التصميم — «Aurora Glass» (Apple iOS × Glassmorphism، عربي RTL)

> **هذا هو عقد التصميم الملزم للمشروع بالكامل** (اعتمده المالك 2026-07-14).
> يُطبَّق على كل شاشات الداشبورد واللاندينج شاشة‑بـ‑شاشة. أول تنفيذ حي له:
> موقع `uwumat9-site/` (اللاندينج + الصفحات القانونية). المرجع الكامل النصي
> عند المالك؛ هذا الملف هو الخلاصة التنفيذية الكاملة للتوكنز والقواعد.

## 1. الفلسفة
- **Apple HIG:** وضوح (تسلسل هرمي صارم + مساحة سلبية) · احترام (المحتوى هو البطل) · عمق (طبقات زجاجية).
- **التوقيع البصري:** «Aurora Glass» — شفق ملوّن (نيلي→بنفسجي→أزرق→تركوازي→نعناعي) خلف زجاج مصنفر.
- عربي أولًا + RTL أصلية. الأرقام/الروابط/الأسماء اللاتينية LTR معزولة (`unicode-bidi: isolate`).

> **تحديث 2026-07-15 — بلطة «Violet Aurora» (مرجع Figma الملزم):** المالك اعتمد ملف
> Figma «Dashboard Design – Light/Dark» (node 4-11) كمرجع الألوان النهائي. القيم
> المعتمدة (معيَّنة بالبكسل من الملف): canvas `#0E0128` · surface `#140D2D` ·
> card `#22144A` · card-2 `#301D64` · border `#3E297A` · brand `#8B5CF6` ·
> gradient `#8B5CF6→#5B2CD1→#3E7BFA` · fg `#ECE7FF` · muted `#A49BC8`.
> فاتح «Frost»: canvas `#F0EEFA` + لوحات بيضاء + fg `#16102B` + شفق باستيل.
> جداول الألوان أدناه تُقرأ من خلال هذا التحديث؛ باقي العقد (زجاج/هندسة/حركة/قوانين) كما هو.

## 2. التوكنز — داكن «Aurora» (افتراضي)

| توكن | قيمة |
|---|---|
| Base | `#05060E` |
| Aurora radials | نيلي `#4338CA/.55` · بنفسجي `#7C3AED/.45` · أزرق `#2563EB/.50` · تركوازي `#0EA5E9/.40` · نعناعي `#10B981/.30` + grain أبيض 0.02–0.04 |
| Glass Ultra-thin | fill `rgba(255,255,255,.04)` · blur 20 · sat 150% |
| Glass Thin | fill `.06` · blur 30 · sat 180% · shadow `0 8 24 /.30` |
| **Glass Regular** (كارت افتراضي) | fill `.08` · blur 40 · sat 180% · border `rgba(255,255,255,.14)` · shadow `0 20 40 /.40` |
| Glass Thick | fill `rgba(20,22,40,.55)` · blur 50 · sat 160% |
| **Chrome** (Nav/TabBar/Sheet) | fill `rgba(10,12,24,.60)` · blur 60 · sat 200% |
| Specular | `inset 0 1 0 rgba(255,255,255,.18)` — إلزامي على كل زجاج |
| Primary | `#4F7CFF` · Gradient التوقيع `#4F7CFF → #22D3EE → #34D399` · iOS-Blue `#0A84FF` |
| Semantic | Success `#30D158` · Warning `#FFD60A` · Danger `#FF453A` · Info `#64D2FF` |
| نص | Label `rgba(255,255,255,.95)` · Secondary `rgba(235,235,245,.60)` · Tertiary `.30` · Quaternary `.16` |

## 3. التوكنز — فاتح «Frost»
Base `#EEF0FA` + شفق باستيل · Glass Regular `rgba(255,255,255,.55)` blur 40، border `rgba(255,255,255,.70)`، shadow `0 20 40 rgba(31,38,80,.12)` · Chrome `rgba(255,255,255,.65)` blur 60 · Label `rgba(0,0,0,.92)` · Secondary `rgba(60,60,67,.60)` · Tertiary `.30` · Warning → `#FFB800`.

## 4. الهندسة
- شبكة **8pt** (فرعية 4pt). أعمدة: موبايل 4 / تابلت 8 / ديسكتوب 12. Gutters 16/20/24. Margins 16/24/32–48.
- Radius: `xs 8 · sm 12 · md 16 · lg 20 · xl 28 · sheet 38 · pill 999` (squircle، smoothing ≈60%).
- Elevation: `e1 0 4 12/.25 · e2 0 8 24/.30 · e3 0 20 40/.40 · e4 0 30 60/.50`.
- Spacing scale: `4 8 12 16 20 24 32 40 56 64`.
- مناطق اللمس ≥ **44×44pt**.

## 5. الخطوط
- عربي: `IBM Plex Sans Arabic` (ويب) / SF Arabic (آبل). لاتيني: `-apple-system, system-ui` + Inter بديل.
- أرقام لاتينية + **tabular-nums** للبيانات.
- السلّم (pt): Display 48–72/Bold · LargeTitle 34 · Title1 28 · Title2 22 · Title3 20/SB · Headline 17/SB · Body 17 · Callout 16 · Subhead 15 · Footnote 13 · Caption 12/11.
- سطر عربي 1.5–1.7 · دعم Dynamic Type.

## 6. الحركة
- Springs: Default `response .5, damping .82` · Interactive `.35/.86` · Bouncy `.5/.70`.
- Easing: iOS-out `cubic-bezier(0.32,0.72,0,1)` · Emphasized `cubic-bezier(0.2,0,0,1)` · Exit `cubic-bezier(0.4,0,1,1)`.
- المدد: 100/200/300/400/550ms. **transform/opacity فقط** (هدف 120fps).
- Stagger 40–60ms · Shared Element للكارت→التفصيل · ضغط زر scale 0.96 · skeleton shimmer زجاجي.
- Haptics على الموبايل: Selection/Impact/Notification حسب الفعل.

## 7. الوصولية (إلزامي)
- تباين WCAG **AA** لكل نص فوق زجاج (scrim تحت النص عند الحاجة).
- `prefers-reduced-transparency` → أسطح صلبة. `prefers-reduced-motion` → تلاشٍ فقط.
- `@supports not (backdrop-filter)` → fallback معتم. حلقة focus واضحة. ترتيب قراءة RTL منطقي.

## 8. القوانين الحديدية
1. ممنوع تخطّي أي شاشة/حالة من المانيفست. 2. ممنوع Lorem Ipsum — نصوص عربية حقيقية.
3. كل شاشة: افتراضي/تحميل/فارغ/خطأ/نجاح/disabled/focus/hover/pressed/selected.
4. الثيمان معًا (Aurora + Frost). 5. أقصى 3 مستويات زجاج متراكبة. 6. الالتزام بالتوكنز حرفيًا.

## 9. مانيفست الشاشات (الترتيب الملزم للتنفيذ)
1. ~~Landing (uwumat9-site)~~ ✅ 2026-07-14 · 2. تسجيل الدخول · 3. إنشاء حساب · 4. OTP
5. نسيت كلمة المرور · 6. Onboarding (4 خطوات) · 7. App Shell (Sidebar يمين + TabBar)
8. نظرة عامة · 9. الأفكار · 10. خط الإنتاج (كل حالات الكليب) · 11. محرّر الكليب
12. التقويم · 13. التحليلات · 14. الأدوات والتكاليف · 15. ملف المحتوى
16. الاتصال والحسابات · 17. الإعدادات · 18. المساعد الذكي · 19. نافذة التقدّم
20. الحالات العامة (404/Empty/Skeletons/Toasts/Dialogs/Splash/Offline)

## 10. مرجع التنفيذ الحي
`uwumat9-site/styles.css` = Aurora Glass v1 (توكنز CSS جاهزة: `.glass` / `.glass-thin` /
`.glass-chrome` / `.aurora` / `.grain` + fallbacks). عند نقل النظام للداشبورد: حوّل
التوكنز لـ Tailwind CSS variables في `app/src/app/globals.css` + `tailwind.config.ts`.
