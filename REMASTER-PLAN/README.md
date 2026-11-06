# REMASTER-PLAN — مكان الحقيقة الواحد

> **القاعدة: كاتب واحد لكل ملف، ومكان واحد لكل حقيقة.**
>
> **الحالة 2026-10-22:** `phase0-security` اندمج في `main` — فالمعتمد الآن هو **هذا المجلد على `main`**
> (الصف التاني في الجدول تحت). الـworktree وأمر النسخ في آخر الملف تاريخ؛ لا مرآة ولا نسخ بعد كده.

## أي نسخة معتمدة؟

| المرحلة | المعتمد (Canonical) | النسخة التانية |
|---|---|---|
| **أثناء Phase 0 (الآن)** | `REMASTER-PLAN\` داخل الـworktree:<br>`E:\n8n ERP ZAC CODES\.claude\worktrees\phase0-security\REMASTER-PLAN\`<br>(متتبَّع على فرع `phase0-security` — التعديل هنا يُكومِت) | هذا المجلد في الجذر — **مرآة للقراءة فقط**، غير متتبَّع على `design-transplant`، يتحدَّث بنسخ من المعتمد |
| **بعد دمج `phase0-security` ← `main`** | هذا المجلد على `main` | الـworktree يُمسح بالكامل بعد الدمج |

## لماذا؟

الـworktree هو مكان التنفيذ الفعلي (الفرع عليه الكوميتات)، والجذر شغّل على
`design-transplant` حيث هذا المجلد **untracked** — تعديل هنا لا يُحفَظ في git.
القاعدة دي موجودة لمنع تكرار الحادثة السابقة: `MASTER-PLAN-phase0.md` اتفرّع
لسختين (نسخة الجذر كانت قديمة وبتنصح بحط مفتاح SSH في Vault عكس ADR-044).

## الملفات — أدوارها (بلا تكرار)

| الملف | دوره |
|---|---|
| `SESSION-BRIEF.md` | موجز الاستئناف — اقرأه أولًا في كل جلسة phase0 |
| `PHASE0-COMPLETION.en.md` | خطة الإكمال STEP 1–9 (بنية WHY/AGREED/NEED/ROUTE/NOT) |
| `STOP3-isolation.en.md` | بريف STOP ③ (العزل) — قواعده (شبكة مجزّأة، لا مفتاح كوني، لا `root`) هي اللي أي سيرفر n8n نديره لعميل يتبني بيها (`ISSUES` `CL-39`) |
| `STOP2-security-scanners.en.md` | ريبورت STOP ② — مكتمل، مرجع فقط |
| `PHASE0-LOGIC-SPEC.md` | قبل/بعد لكل عيب — أرقامه SEC محلية (شاهد لافتة الأعلى) |
| `PHASE0-CH2-CH3-DESIGN.en.md` | تصميم الفصلين ٢ و٣ (التذاكر + إزالة المفتاح الكوني) |
| `PHASE0-EXECUTION-CONTRACT.en.md` | العقد التنفيذي: القيود والممنوعات |
| `HANDOFF.md` | نقطة البداية لأي بيئة أو موديل جديد (`AGENTS.md`): الشغل واقف فين، والمفتوح، وإزاي يتشغّل ويتفحص كل حاجة. مش من الوثائق المعتمدة (`CLAUDE.md` §11)، و`ISSUES.md` بيكسب لو اختلفوا؛ بيتكتب من جديد لما يقدم |
| `HANDOFF-2026-10-27.md` | تسليم كامل من Claude Desktop لـClaude Code يوم 2026-10-27 — مرجع بتاريخه |
| `SESSION-LOG.md` | سجل إلحاقي: كل entry له why + evidence |
| `MASTER-EXEC-phase0.md` | خطة التنفيذ المُصحَّحة (تنسخ MASTER-PLAN) |
| `MASTER-PROMPT-phase0.md` | الدستور + قوانين Graphify لهذه المرحلة |
| `MASTER-PLAN-phase0.md` | ⚠️ مهجور تاريخيًا — بقيت خططه سارية فقط عبر EXEC؛ لا تنفّذ منه مباشرة |
| `PROMPT-security-tooling.md` | بريف أدوات الفحص — جزئيًا سبقته STOP2 (Sentry: لا الآن) |
| `UWUMAT3-BROKER-MASTER-PLAN.ar.md` | الخطة الهندسية الشاملة للمنتج (`CLAUDE.md` §0.1) — حالتها مكتوبة يوم 2026-10-22، والحالة النهارده في `ISSUES.md` و`ROADMAP.md` |

**قاعدة التحديث:** عدِّل في المعتمد فقط، ثم انسخ للمرآة:
```powershell
Copy-Item '.claude\worktrees\phase0-security\REMASTER-PLAN\*' 'REMASTER-PLAN\' -Force
```
