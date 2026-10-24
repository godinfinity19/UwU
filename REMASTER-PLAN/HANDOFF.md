# HANDOFF — UwUMat9, 2026-10-24 (21:15 Cairo)

> Written by the Claude session that worked on 2026-10-24 in a cloud sandbox (claude.ai), so
> the work continues **in any environment and with any model**: OpenCode or Claude Code on the
> owner's Windows machine, with his own Anthropic API key.
> Every fact below was measured at `c4dd865` or later, not remembered; where something is not
> verified, it says so.
>
> This file is **not** one of the canonical docs (`CLAUDE.md` §11). It is a starting point.
> `ISSUES.md` is the living register and always wins. When this goes stale, rewrite or delete it.
> (It replaces the handoff of 2026-08-05, which described the `phase0-security` worktree era.)

---

## الجزء أ · للمالك (زاك): تشغيل المشروع من OpenCode بمفتاح Anthropic

**ليه المفتاح مش شغّال هنا؟** تطبيق Claude (الشات على الويب أو الكمبيوتر) بيشتغل بحسابك واشتراكك،
مش بمفتاح API. المفتاح بيشتغل في أدوات زي **OpenCode** أو **Claude Code** في الترمينال. الاتنين
بيشتغلوا على نفس فولدر المشروع اللي على جهازك.

### ١) حدّث نسخة المشروع على جهازك (مرة واحدة)
المشروع على جهازك في `D:\n8n ERP ZAC CODES`، على الفرع `main`، وكان **متأخر ٩٨ كوميت** عن GitHub
(اتقاس 21:05 من ملفات `.git`). افتح PowerShell:
```powershell
cd "D:\n8n ERP ZAC CODES"
git status                       # لازم يقول: nothing to commit, working tree clean
git pull --ff-only origin main
npm run setup                    # بيسطّب حزم app وبيركّب الـhooks
```
لو `git status` طلّع ملفات متعدّلة: **ماتعملش pull**، وابعت النتيجة للموديل يقرّر معاك.

### ٢) OpenCode بمفتاحك
1. **التثبيت:** `npm install -g opencode-ai` (أو `scoop install opencode` أو `choco install opencode`).
   موقعهم بينصح بـ WSL على الويندوز عشان أحسن أداء، بس الويندوز العادي شغّال.
2. **افتحه في المشروع:**
   ```powershell
   cd "D:\n8n ERP ZAC CODES"
   opencode
   ```
3. **المفتاح:** جوّه OpenCode اكتب `/connect` ← اختار **Anthropic** ← الصق مفتاحك. المفتاح بيتعمل من
   Claude Console (`platform.claude.com` ← API keys). OpenCode بيحفظه على جهازك في
   `~/.local/share/opencode/auth.json`. **ماتحطّوش في أي ملف جوّه المشروع، ولا تبعته في أي شات.**
4. **الموديل:** اكتب `/models` واختار:
   - `anthropic/claude-opus-5-5`: الأقوى، ومناسب للمشروع ده (قرارات معمارية وأمان وتصميم).
   - `anthropic/claude-sonnet-5-5`: أرخص، للمهام الصغيرة.
5. **قواعد المشروع بتتحمّل لوحدها:** المشروع فيه `opencode.json` بيخلّي OpenCode يقرا `CLAUDE.md`
   (دستور المشروع) مع كل جلسة. وكمان `AGENTS.md` بيوجّه أي موديل للملف ده الأول.
6. **أول رسالة تبعتها للموديل:**
   > اقرأ `REMASTER-PLAN/HANDOFF.md` ثم `ISSUES.md` و`ROADMAP.md`. قولّي بالعربي البسيط وصلنا لفين
   > والخطوة الجاية إيه. ماتعدّلش أي ملف لسه.

**التكلفة:** الدفع بالتوكن من رصيد الـConsole. `CLAUDE.md` حوالي ٥٣ كيلوبايت (تقريبًا ١٤ ألف توكن)،
وبيتبعت مع كل رسالة. لو التكلفة عالية، شيل سطر `instructions` من `opencode.json`، وقول للموديل يقرا
`CLAUDE.md` بنفسه أول كل جلسة.

### ٣) Blender MCP مع OpenCode (عشان صورة البطل)
- اعمل خطوات `docs/OWNER_TASKS.md` د-١٩ من **١ لـ٣** زي ما هي: بلندر، وuv، والإضافة جوّه بلندر.
- **بدل خطوة ٤** (اللي كانت لتطبيق Claude) حط ده في ملف الإعدادات العام بتاع OpenCode
  `C:\Users\MSi\.config\opencode\opencode.json` (في مجلد المستخدم بتاعك؛ لو الملف فيه حاجة، ضيف `mcp` جنبها):
  ```json
  {
    "$schema": "https://opencode.ai/config.json",
    "mcp": {
      "blender": {
        "type": "local",
        "command": ["cmd", "/c", "uvx", "mcp-for-blender"],
        "enabled": true,
        "environment": { "DISABLE_TELEMETRY": "true" }
      }
    }
  }
  ```
- افتح بلندر ← اضغط **N** ← تبويب **MCP for Blender** ← **Start MCP Server** ← وبعدها افتح `opencode`.
- **احفظ شغلك في بلندر الأول.** الإضافة بتشغّل كود بايثون من غير كلمة سر على `localhost:9876`،
  فماتفتحش البورت ده لبرّه جهازك.

### ٤) بديل أسهل: Claude Code بنفس المفتاح
المشروع متبني على Claude Code أصلًا: `CLAUDE.md`، و`.claude/settings.json`، وإضافة UX skills.
- **التثبيت:** `winget install Anthropic.ClaudeCode` (أو في PowerShell: `irm https://claude.ai/install.ps1 | iex`).
- **التشغيل:** `cd "D:\n8n ERP ZAC CODES"` ثم `claude`. اختار الدخول بحساب **Claude Console** (رصيد API)،
  أو حط المفتاح في متغير البيئة `ANTHROPIC_API_KEY` وهو هيسألك توافق عليه.
- بيقرا `CLAUDE.md` لوحده، ومش محتاج `opencode.json`.

### ٥) حدود ثابتة مهما كان البرنامج أو الموديل
- **النشر بموافقتك بس.** بيتعمل من GitHub ← Actions ← **Deploy** ← اكتب `deploy` في خانة التأكيد.
  الخطوة دي بتعيد كل الفحوصات قبل ما تنشر.
- **الموديل مايقراش ملفات الأسرار:** `app/.dev.vars`، `app/.env.local`، `R2-CREDENTIALS.txt`.
- **مفيش توليد صور أو فيديو مدفوع** غير بموافقتك.

---

## Part B · For the agent (any model, any tool)

### 0 · The ninety-second version

UwUMat9 is an **engine-agnostic automation control plane** (Next.js 15.5 + React 19 on Cloudflare
Workers through OpenNext, Supabase for DB/Auth/vault). Read `CLAUDE.md` §0 and §0.1 before
anything; it is the law of the project. Today (2026-10-24) the site became twenty pages with a
nine-screen landing, the glass went 90% clear with contrast measured on real pixels, the brand
line became "Control the Eco", and the reseller path got a hosting port with a Contabo adapter.
**The one piece of work in flight is the landing's hero picture** (§4, `PRD-16`): the owner
rejected the 3D engine-orbit scene and then a toy-town terrarium ("not professional"). A
studio-product terrarium (v3e) is **awaiting his verdict**. **Nothing deploys without his
explicit OK.** He wants the landing to wait for the new hero.

### 1 · Where things are

| | |
|---|---|
| Repository | `github.com/godinfinity19/UwU` — default branch **`main`** |
| `main` | `c4dd865` plus the commit that adds this file; **CI green on `c4dd865`** |
| Production | **`60ab3bd`**, deployed 2026-10-24 (Deploy run `40088553137`, smoke green). `main` is three commits ahead: `d583611` (docs), `12388ad` (hosting port + Contabo, ADR-080/081), `c4dd865` (Control the Eco, ADR-082/083/084) |
| Owner's checkout | `D:\n8n ERP ZAC CODES` (Windows), branch `main` at `a4e27c2`: **98 commits behind** as of 21:05. Working-tree cleanliness not checked: run `git status` before `git pull --ff-only` |
| Owner's git identity | `godinfinity19 <godinfinity19@gmail.com>`; `core.hooksPath = scripts/hooks` |
| Hosts | `uwumat9.com` (site) · `dashboard.uwumat9.com` (dashboard), one Worker `uwumat9-app` |

The last two commits were authored as `Claude <noreply@anthropic.com>` and signed by the cloud
sandbox. Commits made on the owner's machine carry his identity, as all earlier ones do.

### 2 · Read order, and the rules that are easy to miss

`ISSUES.md` → `CLAUDE.md` → `ROADMAP.md` (Current focus) → `DECISIONS.md` (ADR-079 to ADR-084 are
today's) → `docs/MASTER_OVERVIEW.md` when you touch code. Then:

- **The memory loop (`CLAUDE.md` §0).** Close every task by updating `ISSUES.md`, `ROADMAP.md`,
  `CHANGELOG.md` and, when a shape was chosen, `DECISIONS.md`. Then append one block to
  `REMASTER-PLAN/SESSION-LOG.md` (append only, English, valid YAML; `npm run memory:strict` lints
  it). **New ids come from the banner at the top of `ISSUES.md`** (next free today: `SEC-46 ·
  BUG-14 · INF-12 · PRD-17 · W-33 · ME-37 · CL-84 · ADR-085`).
- **Every report carries a "Graph findings" section** (`CLAUDE.md` §0). The owner's machine has
  `graphify-out/`; the cloud sandbox had none and said so.
- **Report to the owner in simple Egyptian Arabic.** Short, no jargon, no long dashes.
- **In Claude Code on his machine, run `powershell -File C:\Users\MSi\.claude\fix-rtl-bidi.ps1`
  first** (idempotent; he has asked for it many times, `ME-5`). Whether it matters in OpenCode is
  not known: ask him.
- **Deploy only with his explicit OK**, and only through the `Deploy` workflow
  (`gh workflow run deploy.yml --ref main -f confirm=deploy`, or the Actions page). Never deploy a
  build made in a sandbox without Google Fonts (`CLAUDE.md`, hosting).
- **Secrets:** never read `app/.dev.vars`, `app/.env.local` or `R2-CREDENTIALS.txt` into your
  context; never print a key; the Supabase `service_role` key is never the anon key. Contabo's
  four credentials go only into Cloudflare Worker secrets (`lib/contabo/secrets.ts` names them).
- **Copy:** every string is a key in `lib/messages.ts` (English primary, Arabic complete). One
  version, one language (`copy-rules.test.ts`). No long dashes in the site's sentences.
  Hyphen-joined names go through `keepNamesWhole`. No price printed while nothing is sold.
- **Built or Soon has one source:** `lib/engines/registry.ts` and `lib/templates/catalog.ts`
  (ADR-058). Unbuilt things are shown locked with a Soon badge, never as working, never hidden.
- **Today's traps** (all in `ISSUES.md`):
  - **One URL space for sites and dashboards** (`ME-33`). A site path must never repeat a
    dashboard path: route groups share one URL space.
  - **Judge an animation by samples on the page's clock** (`ME-34`), not by one screenshot.
  - **Measure a token change on every surface that reads it** (`ME-35`).
  - **A generated still is stamped with the hashes of its sources** (`ME-36`):
    `scripts/eco-still/stamp.json`, checked by `still.test.ts`.
  - **The dashboard bar needs two thresholds** (`BUG-12` → `CL-82`): it condenses past 18 px and
    opens only under 6, or it flickers at the bottom of a short page.
- **Glass and contrast (ADR-083):**
  - Text on glass is `ink-600` or darker; small links are `brand-700`.
  - A bar is clear over sky and takes `.over-words` once the page scrolls under it.
  - Never dim a pane with `opacity`.
  - The UI gate's `contrast` group is the check (axe calls glass "incomplete").

### 3 · Running and checking everything (owner's Windows machine)

Node **22** (`.nvmrc`), npm. From the repo root:

| What | Command |
|---|---|
| Install + hooks | `npm run setup` |
| Dev server | `npm run dev`. It reads `app/.env.local`, which the owner keeps; never print it |
| Type check · lint · unit tests | `npm run typecheck` · `npm run lint` · `npm test` (54 files, 471 tests at `c4dd865`) |
| Production build | `npm run build`, or the Worker bundle: `cd app && npm run cf:build` |
| **UI gate** (ADR-076) | `cd app && npm run cf:build && npm run ui:check:worker`. It is a bash script: run it from **Git Bash**. It uses the installed Google Chrome and takes 20 to 40 minutes. One group: `UI_CHECK_ONLY=contrast` (also `pages`, `dialogs`, `menus`, `sheets`, `motion`) |
| Dead Tailwind classes | `node scripts/check-dead-classes.mjs` (the only gate for classes outside the replaced scales) |
| Memory files | `npm run memory:strict` · `npm run memory:test` (it also runs as `pre-push`) |
| Secrets in a commit | the `pre-commit` hook runs `gitleaks` and **fails closed** without it (`GITLEAKS_BIN=…` to point at it) |
| Semgrep | `npm run scan:code:diff`, or leave it to CI |
| Share card · hero still | `cd app && npm run og:card` · `npm run eco:still` (then `still.test.ts` passes) |

The UI gate's verdict at `c4dd865`:
- **Pages:** 488 loads, 0 findings.
- **Dialogs, menus, sheets, motion:** 18, 4, 4 and 2 checked, 0 findings.
- **Contrast:** 244 loads, 1 finding. It was the `BUG-12` flicker. After the fix, a replay of the
  contrast step on the four dashboard pages came back clean three times.
- **The full gate was not run again after that fix.** The Deploy workflow runs it on the bundle it
  ships; run it yourself first if you touch UI.

### 4 · The work in flight: the hero picture (`PRD-16`)

**History.**
1. The three.js engine-orbit scene (`app/src/app/_site/eco/scene.ts`, ADR-084) was rejected at 19:29.
2. The owner chose "a glass dome holding a small working system", built in Blender on his machine
   through Blender MCP, with no paid concept images.
3. The first Blender draft, a toy town of shops, parcels and trees, was rejected at 20:28 as
   "not professional".
4. The direction became a studio product shot:
   - a gunmetal base with an aluminium ring under the glass;
   - one knurled persimmon dial on the base, with a 270° gauge lit up to where it is set (the
     Controller);
   - a thin, clear glass cloche (the page's sky shows through);
   - inside, an **abstract** system (the Eco): soft mint contour terraces, a glowing persimmon
     core floating in a glass shell, service nodes (glass, sky, lilac, peach, mint) on the
     terraces or floating, and fine threads of light with beads from the core to each.
5. Draft **v3e** was rendered on CPU in the sandbox (1120 px, 128 samples) and sent at about
   20:55. **It is awaiting his verdict.** Reference: `docs/hero/terrarium-v3e.jpg`.

**The source** is `app/scripts/eco-terrarium/`:
- **`terrarium.py`** builds everything from data (bmesh and node materials, no operators).
  - It works in Blender's UI and through MCP's `execute_blender_code`: run the file, or
    `terrarium.build()`.
  - It builds into a scene of its own ("UwU Eco Terrarium"), so the open file is never touched.
  - It replaces only its own collection when re-run.
  - Switch: `BASE_FINISH = "graphite" | "pearl"`.
  - Render settings: Cycles, transparent film with **transparent glass**, the Standard view (so
    persimmon stays persimmon), a dim studio world so the glass is drawn by dark edges and
    strip highlights, and the cloche invisible to shadow rays (no caustic noise).
- **`render.py`** renders without a window: `python render.py out.png 1120 256` with
  `pip install bpy`, or `blender -b -P render.py -- out.png 1120 256`.
- **`oversky.py`** composites a transparent render over an approximation of the site's sky:
  `python oversky.py in.png out.png`. Judge it there, not on white.

**Next steps, in order.**
1. **The owner's verdict on v3e.** Adjust what he asks for. Things already seen that could improve:
   - the lower half of the dome hazes a little over the terraces;
   - the base reads as polished steel rather than satin graphite;
   - the threads are thin at 560 px CSS.
2. **Blender MCP on his machine** (Part A §3; `OWNER_TASKS` د-١٩). Run `terrarium.py` there and
   iterate with viewport screenshots. Render final stills with his GPU at higher samples:
   - in Blender, Preferences → System → Cycles device;
   - for background renders, set the compute device in the script if needed.
3. **Ship the still.**
   - Replace `app/public/brand/eco-hero.webp` (1120 px, at most 220 kB) and
     `eco-hero-640.webp` (at most 100 kB) with WebP from the Blender render, keeping the alpha.
   - **Then change the stamp:** today `scripts/eco-still/render.mjs` stamps the hashes of
     `scene.ts` and `still.ts`. If the still now comes from Blender, stamp `terrarium.py` instead
     (and `still.ts`), and update `still.test.ts`. The rule (`ME-36`) is that a derived picture
     carries the hashes of what made it.
4. **Decide the live layer with the owner.**
   - **(a)** A `.glb` exported from Blender and loaded by three.js after idle on a fast desktop,
     like today's scene. WebGL glass will not match Cycles. Draco needs `'wasm-unsafe-eval'` in
     the CSP (`lib/net/csp.ts`), so export **without** Draco, or decide it in writing.
   - **(b)** A short looping video rendered in Blender.
   - **(c)** The still alone, with a gentle CSS float.
   - Whatever he picks, keep the delivery in `HeroVisual.tsx`: the still first, the live layer
     only after idle on a fast desktop with motion allowed.
5. **Retire `scene.ts`** if the live layer changes (A4: prefer deletion). Update `ADR-084`'s
   status, `PRD-16`, `CLAUDE.md` (the site bullet), `CHANGELOG.md` and `ROADMAP.md`.
6. **Run the full UI gate, then ask the owner to deploy.**

### 5 · What is open, by priority

**A. Waiting on the owner** (`docs/OWNER_TASKS.md`, in Arabic, holds the step-by-step):
- **His verdict on the hero (v3e)**, then **Blender MCP** (د-١٩).
- **Deploy approval.** `main` is three commits ahead of production; he wants the new hero first.
- **Contabo** (د-١٨): a business account, the API on, four Worker secrets, then the
  credentials check in Settings. Until then `lib/contabo/` is built from the reference, not a
  live account (`W-31`).
- **Legal review** (د-١٠, `PRD-10`): the terms, privacy and acceptable-use pages, plus the new
  cookie and refund policies and the whitepaper.
- Also: key rotations (د-١), the platform-admin id (د-١٤), a password-reset and invitation test
  after the deploy (د-١٥), Dependabot alerts (د-١٦), Make on his own account (د-١١, `W-22`).

**B. Open in `ISSUES.md`** (12 defects in §2, 0 in §1; 11 weak-logic rows in §4):
- **Product and infrastructure:**
  - `PRD-16`: the hero, above.
  - `INF-9`: no n8n server to play customer zero on. The first Contabo server can be it.
  - `PRD-11`: reselling and n8n's licence (ADR-080: managed versus self-managed).
  - `PRD-10`: the legal review.
  - `PRD-14`: the Arabic version is invisible to search engines; one URL serves both languages
    by cookie.
  - `PRD-15`: "API" ×18 and "Webhook" ×1 are still in the Arabic copy, waiting for the owner's term.
  - `INF-8`: every deploy replaces the previous build's assets.
  - Lower priority: `PRD-5`, `PRD-6`, `PRD-7`, `INF-3`, `INF-7`.
- **Weak logic:**
  - `W-32`: 50 dashboard keys (93 strings) still hold long dashes.
  - `W-27`: n8n 2.x deprecates `activate`/`deactivate`.
  - `W-21`, `W-22`: Make (sync reads 10 scenarios at most; never tried on a live account).
  - `W-28`: way names in the workflow viewer are inferred.
  - `W-30`: the mascot is upscaled on the share card.
  - `W-31`: Contabo, built from the reference.
  - `W-18`, `W-4`, `W-9`, `W-26`: see their rows.

**C. Not built yet** (shown locked with Soon, ADR-058):
- the button that orders a server through the hosting port (ADR-081; `lib/hosting/port.ts` exists);
- installing a catalogue template;
- capability slots;
- billing;
- the Zapier and Albato adapters;
- the RAG builder.

### 6 · What exists only in the cloud sandbox (and how to redo it locally)

- **Google Fonts mock** (`NEXT_FONT_GOOGLE_MOCKED_RESPONSES`). The sandbox could not reach Google
  Fonts. Locally you do not need it; never deploy a build made with it.
- **Blender** was the `bpy` wheel in a virtualenv (bpy 5.2.3 on Python 3.13). Locally: real
  Blender, or `pip install bpy` in the Python version the wheel targets.
- **A contrast replay tool** was a scratch script. It lifted `textRuns`, `contrastOf` and
  `settledRuns` out of `app/scripts/ui-check.mjs`, ran the contrast step on chosen paths four at
  a time, and saved the photograph of every look that failed. It is how the bar-edge flaw and
  `BUG-12` were found; rebuild it the same way if a contrast finding looks wrong.
  **A ~1.0:1 finding is almost always a measurement artefact, not the page.**

### 7 · Today's decisions, in one line each

- **ADR-079:** the product is "the automation control plane". No "broker" in any string. One
  version, one language.
- **ADR-080:** two server modes. *Managed*: we host n8n closed. *Self-managed*: the customer
  installs n8n and can revoke us.
- **ADR-081:** a hosting port, with Contabo as the first adapter, month by month, from the
  company's account.
- **ADR-082:** the brand line "Control the Eco" and "Eco Controller" (Arabic «تحكّم في منظومتك» ·
  «متحكّم المنظومة»). The descriptions keep "the automation control plane".
- **ADR-083:** clear glass and contrast measured on pixels. Bars are clear over sky and thick
  over words. The success ink is `#08613F`.
- **ADR-084:**
  - The site is pages, and the landing is nine one-screen blocks snapped one at a time on a desktop.
  - Its hero delivery: the still first, the live scene after idle. Its subject is reopened (`PRD-16`).

---

**Sources for Part A** (checked 2026-10-24):
- OpenCode: [Providers](https://opencode.ai/docs/providers) · [Rules](https://opencode.ai/docs/rules) ·
  [MCP servers](https://opencode.ai/docs/mcp-servers) · [Intro](https://opencode.ai/docs) ·
  [Models](https://opencode.ai/docs/models)
- Claude Code: [Quickstart](https://code.claude.com/docs/en/quickstart.md)
- Blender MCP: [mcp-for-blender](https://github.com/ahujasid/mcp-for-blender)
