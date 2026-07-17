# Google Stitch — Master Prompt for "Reels Factory / مصنع الريلز"

> **How to use:** Stitch works best iteratively. Paste **PROMPT 0 (Master Context)**
> first — it sets brand, style, and rules. Then generate screens one by one with
> the numbered prompts, always in the same chat so the brand stays consistent.
> Style was selected by genuine randomization per our process:
> **Dark Mode First** (primary) fused with **Luxury Minimal** restraint.

---

## PROMPT 0 — MASTER CONTEXT (paste first)

You are designing the complete product identity and UI for **Reels Factory (مصنع الريلز)** — an Arabic-first, RTL SaaS that turns one long YouTube video into daily-ready vertical Reels automatically: AI picks the most viral moments, cuts and enhances them to 9:16 1080×1920 with cinematic color and clean voice, the owner reviews drafts on a dashboard, and one click publishes to YouTube Shorts, Facebook Reels, Instagram, Threads and TikTok. Design EVERYTHING in this brief as one coherent, breathing design system.

**Design style — Dark Mode First × Luxury Minimal.** The interface lives natively in darkness: deep near-black surfaces (#0B0B10 base, #12121A elevated, #1A1A24 raised), never pure black, with a single luminous accent system — an indigo→violet→sky gradient (#6366F1 → #8B5CF6 → #38BDF8) used sparingly, like jewelry. High-contrast off-white text (#F4F4F6), muted slate secondary text (#9CA3AF). Semantic tones: success #34D399, warning #FBBF24, danger #F87171 — always as soft 10-15% tinted fills with vivid text, never heavy blocks. The feeling: a professional creator's studio at night — calm, focused, expensive. Visitors should feel they've entered a precision instrument, not a toy: every surface earns its place, every glow is intentional, whitespace (blackspace) is generous and confident. Use colorful elements only where meaning lives: status, progress, growth numbers, the gradient accent.

**Apple-grade engineering fundamentals (apply to every screen):** an 8pt spacing grid; one type scale with clear optical hierarchy (Display 34/28, Title 22, Headline 17 semibold, Body 15, Caption 13, Micro 11); corner radius system (24 hero cards, 16 cards, 12 controls, pill badges); layered depth via subtle borders (1px, 8% white) + soft ambient shadows, not harsh drop-shadows; glass-morphism reserved for floating layers only (popovers, sticky nav — 70% blur backdrop). Motion is physics-based and restrained: springs (stiffness ~380, damping ~30), 250-350ms, transform/opacity only; hover = 2px lift + border glow; page transitions = gentle fade+rise; numbers count up; progress bars have a slow light shimmer; nothing bounces twice. Interactions feel liquid and inevitable — the Apple principle: the interface responds like a physical object with mass.

**Language & RTL:** The ENTIRE product UI is **Arabic, right-to-left**. Sidebar sits on the RIGHT. Text aligns right; icons mirror logically; numbers/times/URLs render LTR inline (isolated). Font: **Cairo** for Arabic (600/700 for headings), with tabular numerals for stats. Provide every label in Arabic exactly as specified per screen below.

**Brand identity to design:** logo mark = a 9:16 rounded frame containing a play triangle, cut by a film-strip notch, filled with the brand gradient; wordmark "مصنع الريلز" in Cairo Bold with "Reels Factory" latin secondary. Deliver: logo on dark, app icon, favicon, empty-state illustration style (thin gradient line-art), and a consistent icon language (outlined, 1.5px stroke, rounded caps).

Acknowledge this context. All following screens belong to this system.

---

## PROMPT 1 — PUBLIC HOME / LANDING PAGE (one page, before the dashboard)

*(Three-paragraph atmosphere brief, per our landing methodology:)*

Design a ONE-PAGE public landing page in the **Dark Mode First × Luxury Minimal** system above for Reels Factory — a service that turns one long video into a month of daily Reels automatically. As visitors arrive they should feel the quiet confidence of a high-end studio: a nearly black canvas, a single gradient light source breathing behind a bold Arabic headline, and a floating mosaic of 9:16 phone frames playing imaginary reels. The emotional arc of the scroll: intrigue (hero) → understanding (how it works) → belief (features + live numbers) → desire (the glowing final call-to-action). Color appears only as light: the gradient accent, soft status glows, luminous counters climbing.

Typography should feel authoritative yet warm — Cairo Bold headlines that command, generous line-height body text that reassures. Interactions are liquid and precise: the sticky glass nav condenses on scroll; sections reveal with a gentle rise as they enter view; the step chips of "كيف يعمل" light up sequentially like a production line coming alive; hovering a feature card lifts it 2px with a hairline gradient border-glow. The single-page journey reads as one continuous machine demo: paste a link, watch AI choose the moments, see clips born in 1080 vertical glory, end at a button that promises the factory is yours.

For atmosphere, channel the feeling of a private screening room, a flagship-store product table at night, the disciplined luxury of a Swiss watch dial — craftsmanship expressed through restraint, darkness used as a material, light used as meaning. Let those references shape the negative space, the patience of the animations, and the confidence of the final call-to-action.

**Required structure & exact Arabic copy:**
- Sticky glass nav: logo + مصنع الريلز | anchors: المميزات، كيف يعمل، الأسعار | buttons: **تسجيل الدخول** (ghost) + **ابدأ مجانًا** (gradient, glowing).
- Hero: H1 **"حوّل فيديو واحد طويل إلى ريلز يومية جاهزة للنشر"**; sub: **"الذكاء الاصطناعي يختار أفضل اللحظات، يقصّها 9:16 بجودة 1080، وينشرها على منصاتك — تلقائيًا"**; CTAs: ابدأ مجانًا / شاهد كيف يعمل; visual: floating 9:16 reel frames mosaic with fake players.
- Strip "كيف يعمل" — 4 gradient step chips: ١ الصق رابط الفيديو ← ٢ الذكاء يختار اللحظات ← ٣ قص وتحسين 1080 ← ٤ راجع وانشر بضغطة.
- Features grid (6): اختيار اللحظات بالذكاء الاصطناعي • جودة 1080 وصوت نقي • نشر متعدد المنصات • متابعة حية للإنتاج • خزنة مفاتيح مشفّرة • أفضل وقت للنشر بالتحليلات.
- Stats band (animated counters on gradient glass): 595K+ متابع تُدار • 55M+ مشاهدة • 9 مقاطع من كل فيديو.
- Final CTA: **"جاهز تشغّل مصنعك؟"** + button ابدأ مجانًا; minimal footer with حقوق + صُنع في مصر 🇪🇬.
- Buttons ابدأ مجانًا → signup screen; تسجيل الدخول → login screen (design those next).

## PROMPT 2 — AUTH (تسجيل الدخول / إنشاء حساب)
One elegant dark card centered on the glow backdrop: tabs **تسجيل الدخول | إنشاء حساب**; fields البريد الإلكتروني/كلمة المرور with floating labels; primary gradient button; secondary "رابط سحري عبر البريد"; after signup: confirmation state "راجع بريدك لتأكيد الحساب ✉️"; error/success toasts; link back to الرئيسية. Micro-motion: card rises on load; tab underline slides; button shows inline spinner.

## PROMPT 3 — DASHBOARD SHELL (global chrome)
RTL app shell: right sidebar (272px) with gradient logo, nav (نظرة عامة، الأفكار، خط الإنتاج، التقويم، التحليلات، الأدوات والتكاليف، ملف المحتوى، الاتصال والحسابات، الإعدادات، المساعد الذكي) — active item gets a soft gradient pill + start-edge notch; hover slides 4px. Topbar (glass, sticky): **التقدّم** live-status pill (colored dot + count) • **ساعة عالمية** chip (🇪🇬 HH:MM:SS, expands to Egypt/Saudi/UAE/Kuwait/Bahrain/Lebanon/Morocco each with its own time + offset) • currency toggle دولار/جنيه • user avatar + sign-out. Include skeleton-loading and empty-state patterns.

## PROMPT 4 — نظرة عامة (Overview)
Gradient hero panel: welcome line "أهلًا بك في مصنع الريلز", live status badge, 3 glass KPI tiles with count-ups (أفكار المحتوى، الأدوات المتاحة، الميزانية الشهرية) + mini sparklines. Below: 3 stat cards (مسودات في الانتظار، مجدول هذا الأسبوع، إجمالي المشاهدات) with gradient icon tiles; "مقارنة سيناريوهات التكلفة" bar chart card; "ابدأ من هنا" numbered checklist card. Everything reveals on scroll.

## PROMPT 5 — خط الإنتاج (Pipeline) — the heart
Header + status filter chips (الكل، مسودة، معتمد، مجدول، منشور، مرفوض، فشل). Trigger row: two cards — **معالجة آخر فيديو** (one gradient button) and **من رابط محدد** (URL input + ابدأ). Grid of **clip cards**: 9:16 video preview with play overlay, status badge (top-right), 3-dots menu (top-left → حذف نهائي with confirm), caption (2 lines), timecodes chip (LTR 1:53–3:48 · 115s), virality percentage with trend icon, action row by status: draft → اعتماد/رفض; approved → نشر على يوتيوب + رجوع لمسودة; scheduled → spinner جارٍ الرفع; published → مشاهدة على المنصة link; failed → استرجاع. Include the empty state ("لسه مفيش مقاطع").

## PROMPT 6 — التقدّم popover (live pipeline progress)
Floating glass panel (380px) from the topbar pill: header حالة الإنتاج + refresh/close; status banner (شغّال الآن: قص وتحسين ورفع المقاطع… / مفيش عمليات شغّالة / آخر عملية فشلت); per-video card: workflow chip + video title + elapsed timer, current step label, gradient progress bar with light shimmer, "الخطوة 9/10"، ETA "متبقّي ~6 دقايق", stuck warning state (amber) "بياخد وقت أطول من المعتاد"; 10-step checklist (done ✓ / active pulsing / pending) from استلام الطلب to حفظ المسودّات; counters row (مقاطع اليوم، بانتظار المراجعة، إجمالي); scrollable activity log (15 rows: dot color by outcome, workflow name, Cairo time, duration, real error text in red tint). Footer: آخر تحديث + متوسط العملية.

## PROMPT 7 — الاتصال والحسابات (Connections)
Top: n8n connect card (URL + API key fields with "محفوظ ✓" chips, حفظ واختبار button, status badge تم الاتصال). Below: **platform containers** — يوتيوب، فيسبوك، إنستجرام، ثريدز، تيك توك — each: brand icon tile (official color), live status dot (متصل/ناقص/غير متصل), one-line description, chevron. Clicking EXPANDS the container full-width with spring animation revealing: (a) ربط يدوي بالمفاتيح — form generated per platform (password fields, doc hints, وثائق المنصة الرسمية ↗ link, حفظ في الخزنة button, فصل المنصة danger action); (b) live insights: 3 stat tiles (متابعون/مشاهدات/منشورات), الأفضل أداءً rows (thumbnail + الأسبوع/الشهر badges + views/likes/comments), **أفضل أوقات النشر (توقيت القاهرة)** pill chips (best one filled gradient), آخر المنشورات scrollable list with thumbnails and LTR metric triplets.

## PROMPT 8 — remaining screens (generate one by one)
- **الأفكار**: idea cards (title, platforms icons, niche tag, status) + detail drawer.
- **التقويم**: month grid RTL with scheduled-post chips per day + upcoming list.
- **التحليلات**: line/area charts (views over time), platform split donut, top clips table.
- **الأدوات والتكاليف**: tools list with cost, currency toggle aware, scenario comparison chart, total band.
- **ملف المحتوى**: form sections (النيتش، الجمهور، نبرة الصوت، الأهداف، الميزانية) with autosave toasts.
- **الإعدادات**: automation level slider (يدوي/شبه تلقائي/تلقائي), AI provider select, guardrails toggles (تأكيد قبل النشر، حد يومي للنشر), danger zone.
- **المساعد الذكي**: chat workspace (RTL bubbles, tool-action cards, suggested prompts).
- **States**: 404, loading skeletons for each page, global toast system, confirm dialogs (danger = حذف نهائي pattern).

---

*Design tokens should match our TypeUI workspace when exported; keep component names semantic (Button/Primary, Card/Clip, Badge/Status…) so they map cleanly to code.*
