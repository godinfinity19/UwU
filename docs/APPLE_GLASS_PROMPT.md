# 🍎 الماستر برومبت — «Apple Liquid Glass» (نظام تصميم محايد شفّاف)

> **عقد تنفيذ.** الهدف: واجهة تحسّها **زجاج/بلاستيك آبل الشفّاف** (Materials / Vibrancy)،
> **محايدة بالكامل** — بدون بنفسجي أو أزرق أو ألوان فاقعة. المحتوى هو اللي بيدّي اللون؛
> الواجهة رمادي/أبيض/جرافيت + مواد شفّافة فوق خلفية. مبني على **ألوان آبل الأساسية**
> ونظامهم (System Colors, Materials, Label opacities, SF type, Continuous corners).
> ده يُقرأ فوق [[DESIGN_CONTRACT.md]] ويستبدل بلطة الألوان بيه (الهندسة/الحركة/القوانين تفضل).

---

## 0) الفلسفة (نجمة الشمال)
- **Deference (احترام المحتوى):** الواجهة تختفي، المحتوى يطفو. الزجاج يوجّه، لا يزاحم.
- **Clarity:** رمادي محايد + تباين نظيف + مساحة سلبية سخيّة.
- **Depth عبر المواد، لا الألوان:** الإحساس بالعمق يجي من طبقات الزجاج (blur + vibrancy + specular)، مش من ألوان.
- **Liquid Glass:** أسطح شبه‑شفافة تلتقط ما تحتها (backdrop‑filter) + تشبّع لوني خفيف (saturate) + حدّ ضوئي علوي + ظل ناعم. زيّ Control Center / visionOS / الشريط الزجاجي في macOS.

**ممنوع منعًا باتًا:** ألوان علامة فاقعة (بنفسجي/أزرق/سماوي كـ chrome)، تدرّجات ملوّنة كخلفية، توهّج ملوّن تحت النص. الأكسنت **مونوكروم** (أبيض/جرافيت). الألوان الوحيدة المسموحة = **دلالات آبل** (أخضر/أحمر/برتقالي) وللحالات فقط.

---

## 1) الألوان — نظام آبل الرسمي (محايد)

### 1.1 الوضع الداكن — «Graphite»
| الدور | القيمة | ملاحظة |
|---|---|---|
| Canvas (bg) | `#0A0A0B` | أسود‑محايد شبه OLED |
| Surface (bars) | `#161618` | شريط/سايدبار زجاجي فوقه |
| Card fill | مادة: `rgba(255,255,255,0.06)` | مش لون صلب — مادة شفّافة |
| Elevated (card‑2) | `#2C2C2E` | systemGray5 dark |
| Hairline | `#3A3A3C` | systemGray3 dark |
| Label (أساسي) | `#F5F5F7` | off‑white آبل |
| Secondary label | `rgba(235,235,245,0.60)` | |
| Tertiary label | `rgba(235,235,245,0.30)` | |
| Accent (مونوكروم) | فضّي `#E5E5EA` | للنشط/الحلقات/الأيقونة النشطة |

### 1.2 الوضع الفاتح — «Frost»
| الدور | القيمة |
|---|---|
| Canvas (bg) | `#F2F2F7` (systemGroupedBackground) |
| Surface / Card | أبيض `#FFFFFF` + مادة `rgba(255,255,255,0.70)` |
| Hairline | `#D1D1D6` (systemGray4) |
| Label | `#1D1D1F` (near‑black آبل) |
| Secondary label | `rgba(60,60,67,0.60)` |
| Accent | جرافيت `#48484A` |

### 1.3 الأزرار (مونوكروم — لا ألوان)
- **Primary:** تدرّج جرافيت — داكن `#5A5A5E→#3A3A3C→#232325`، فاتح `#3A3A3C→#1D1D1F` — **نص أبيض**. (زيّ زر "Sign in with Apple" الأسود.)
- **Secondary / Glass:** مادة رفيعة (`ultraThin`) + حدّ ضوئي + نص Label.
- **Tertiary:** بدون خلفية، نص Label، hover = مادة خفيفة.

### 1.4 الدلالات (آبل — للحالات فقط)
| | داكن | فاتح |
|---|---|---|
| Success | `#30D158` | `#34C759` |
| Warning | `#FF9F0A` | `#FF9500` |
| Danger | `#FF453A` | `#FF3B30` |

> **قاعدة:** الدلالة تظهر كنقطة/شارة/أيقونة صغيرة فقط — مش كخلفية كبيرة.

---

## 2) المواد (Materials) — قلب النظام
كل سطح "طافي" = مادة، من تحت لفوق:
1. **Backdrop capture:** `backdrop-filter: blur(B) saturate(180%)`.
2. **Fill:** أبيض شفّاف حسب الطبقة.
3. **Border:** 1px أبيض شفّاف (ينكسر فيه الضوء).
4. **Specular highlight:** `inset 0 1px 0 rgba(255,255,255,α)`.
5. **Outer shadow:** ناعم، y موجب.

| الطبقة | Fill (داكن) | Fill (فاتح) | Blur |
|---|---|---|---|
| UltraThin | `rgba(255,255,255,.04)` | `rgba(255,255,255,.55)` | 20 |
| Thin (كارت افتراضي) | `rgba(255,255,255,.06)` | `rgba(255,255,255,.70)` | 24 |
| Regular | `rgba(255,255,255,.10)` | `rgba(255,255,255,.80)` | 36 |
| Chrome (bars/sheets) | `rgba(22,22,24,.62)` | `rgba(255,255,255,.72)` | 50 |

**قواعد:** أقصى تراكب مادتين. النصوص فوق المواد لازم تعدّي **WCAG AA** (زوّد الـ fill/scrim لو التباين ضعُف). لكل مادة **بديل صلب** عند `@supports not (backdrop-filter)` وعند `prefers-reduced-transparency`.

---

## 3) الهندسة والخطوط (من عقد آبل)
- **Continuous corners (squircle):** `xs 10 · sm 12 · md 16 · lg 20 · xl 26 · pill 999`.
- شبكة 8pt، مناطق لمس ≥ 44pt.
- **الخط:** SF Pro (لاتيني) / SF Arabic — للويب `-apple-system, system-ui` + بديل عربي `IBM Plex Sans Arabic`. أرقام **tabular** للبيانات. سلّم آبل (Large Title 34 / Title 28/22/20 / Headline 17 / Body 17 / Footnote 13 / Caption 12).

---

## 4) الحركة (آبل)
- Springs: Default `response .5 / damping .82` · Interactive `.35 / .86`.
- Easing بديل: `cubic-bezier(0.32, 0.72, 0, 1)`.
- المدد: 200/300/400ms. `transform/opacity` فقط. ضغط الزر scale 0.96.
- احترم `prefers-reduced-motion` (تلاشٍ بدل حركة مكانية).

---

## 5) المكوّنات (كلها مواد محايدة)
- **Card / Panel:** مادة Thin + specular + ظل. hover = رفعة صغيرة + حدّ أنصع (أبيض شفّاف أعلى)، **بدون توهّج ملوّن**.
- **Sidebar / Topbar:** مادة Chrome (شبه‑شفافة + blur) فوق الـ canvas.
- **Buttons:** §1.3.
- **Inputs:** مادة UltraThin + حدّ، focus = حلقة محايدة (`rgba(255,255,255,.3)` داكن / جرافيت فاتح) — لا أزرق.
- **Toggle/Segmented:** كبسولة زجاجية، المحدّد شريحة مادة صلبة تنزلق.
- **Sheets/Popovers:** مادة Chrome + scrim `rgba(0,0,0,.4)`.
- **الشارتات (Charts):** خطوط/أعمدة **رمادية متدرّجة** (فاتح→شفّاف)، الدلالة (أخضر/أحمر) للحالة فقط. الـ tooltip يقرأ توكنز الثيم.

---

## 6) الوصولية
تباين AA فوق كل مادة · بدائل Reduce Transparency/Motion · Dynamic Type · حلقة focus واضحة محايدة · ترتيب قراءة RTL منطقي.

---

## 7) التوكنز الجاهزة (مرجع التنفيذ)
- **الداشبورد:** `app/src/app/globals.css` — بلوك `:root` (داكن) + `[data-theme='light']` (فاتح) + متغيّرات المواد `--mat*`؛ `.card` أصبح مادة؛ `--gradient-brand` جرافيت؛ الأكسنت مونوكروم.
- **الموقع:** `uwumat9-site/styles.css` — `.glass`/`.glass-thin`/`.glass-chrome` + `--base`/`--grad` محايدة.
- **القاعدة الذهبية:** أي لون جديد يمرّ عبر التوكنز فقط؛ ممنوع hex فاقع مرتجل. لو محتاج لون → لازم يكون من نظام آبل هنا.
