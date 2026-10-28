# HANDOFF — UwUMat9, 2026-10-24 (21:15 Cairo), updated 2026-10-25 (the factory hero) and 2026-10-27 (live statuses, the machine's tools)

> Written by the Claude session that worked on 2026-10-24 in a cloud sandbox (claude.ai), so
> the work continues **in any environment and with any model**: OpenCode or Claude Code on the
> owner's Windows machine, with his own Anthropic API key.
> Every fact below was measured at `c4dd865` or later, not remembered; where something is not
> verified, it says so.
>
> This file is **not** one of the canonical docs (`CLAUDE.md` §11). It is a starting point.
> `ISSUES.md` is the living register and always wins. When this goes stale, rewrite or delete it.
> (It replaces the handoff of 2026-08-05, which described the `phase0-security` worktree era.)
>
> **The latest master handoff is `REMASTER-PLAN/HANDOFF-2026-10-27.md`** (Claude Desktop to Claude
> Code, after live statuses reached production). Read it first; this file keeps the durable facts.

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
**Update 2026-10-25:** the hero is now the owner's own design — the automation factory from his
production pack, built in Blender from code and published as a still plus a transparent loop
(§4, ADR-086; `PRD-16` → `CL-84`). **It is live since 2026-10-25** (`6dfef8f`, on his OK).
**Nothing deploys without his explicit OK.**

### 1 · Where things are

| | |
|---|---|
| Repository | `github.com/godinfinity19/UwU` — default branch **`main`** |
| `main` | includes ADR-093 (the logo's own colours) and ADR-091 (live statuses, amended twice); check CI on GitHub |
| Production | **`https://dashboard.uwumat9.com/api/health` names the live commit.** On 2026-10-27 it was **`3331b05`** (Deploy run `40475684491`): ADR-093's colours and ADR-091's live statuses, seen working (`CL-99`). Before it: `f7f6fee` (run `40383685956`), `babe3b9`, `0c7794b` (run `40289247211`), `2d0ddaf` (run `40225831794`) and `6dfef8f` (run `40173936242`) |
| Owner's checkout | `D:\n8n ERP ZAC CODES` (Windows), up to date with `origin/main` as of 2026-10-27. Untracked there and his, never to be committed: his personal and company PDFs, `.kiro/`, `n8n/`, `New Vision UwUMat9/`, a root `package-lock.json` (it makes Next pick the repo root as the workspace root and warn), and the production pack `UwUMat9_Blender_Production_Pack/` (with `07_DELIVERY/`, the factory's deliverables). Stage files by name |
| Owner's git identity | `godinfinity19 <godinfinity19@gmail.com>`; `core.hooksPath = scripts/hooks` |
| Hosts | `uwumat9.com` (site) · `dashboard.uwumat9.com` (dashboard), one Worker `uwumat9-app` |

Commits made on the owner's machine carry his identity (Claude Code adds a `Co-Authored-By`
trailer); two from 2026-10-24 were authored as `Claude <noreply@anthropic.com>` in a cloud sandbox.

### 2 · Read order, and the rules that are easy to miss

`ISSUES.md` → `CLAUDE.md` → `ROADMAP.md` (Current focus) → `DECISIONS.md` (ADR-091 to ADR-093 are
the latest) → `docs/MASTER_OVERVIEW.md` when you touch code. Then:

- **The memory loop (`CLAUDE.md` §0).** Close every task by updating `ISSUES.md`, `ROADMAP.md`,
  `CHANGELOG.md` and, when a shape was chosen, `DECISIONS.md`. Then append one block to
  `REMASTER-PLAN/SESSION-LOG.md` (append only, English, valid YAML; `npm run memory:strict` lints
  it). **New ids come from the banner at the top of `ISSUES.md`** (next free on 2026-10-27:
  `SEC-48 · BUG-23 · INF-13 · PRD-22 · W-44 · ME-61 · CL-100 · ADR-094`; it moves, so re-read it).
- **Every report carries a "Graph findings" section** (`CLAUDE.md` §0). The owner's machine has
  `graphify-out/`; the cloud sandbox had none and said so.
- **Report to the owner in simple Egyptian Arabic.** Short, no jargon, no long dashes.
- **In Claude Code on his machine, run `powershell -File C:\Users\MSi\.claude\fix-rtl-bidi.ps1`
  first** (idempotent; he has asked for it many times, `ME-5`). Whether it matters in OpenCode is
  not known: ask him. **On 2026-10-27 lean-ctx's shell allowlist refused `powershell`** in both
  `ctx_shell` and Claude Code's Bash: the script runs only once he allows it
  (`lean-ctx allow powershell`, his security setting) or runs it himself. Never route around it.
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
    `scripts/eco-factory/stamp.json`, checked by `still.test.ts`.
  - **The owner's npm is 11, CI's is 10, and they write different lockfiles** (`CL-86`): before
    committing a lockfile from his machine, run `npx -y npm@10.9.4 ci --dry-run --ignore-scripts`
    on a copy of `app/package.json` and `app/package-lock.json`.
  - **Run `gitleaks git --staged` on what a long render will stamp, before it starts** (`ME-41`):
    a file named like a key beside its hash in the stamp blocks the commit, and renaming it means
    rendering again.
  - **The dashboard bar needs two thresholds** (`BUG-12` → `CL-82`): it condenses past 18 px and
    opens only under 6, or it flickers at the bottom of a short page.
- **Glass and contrast (ADR-083):**
  - Text on glass is `ink-600` or darker; small links are `brand-700`.
  - A bar is clear over sky and takes `.over-words` once the page scrolls under it.
  - Never dim a pane with `opacity`.
  - The UI gate's `contrast` group is the check (axe calls glass "incomplete").

### 3 · Running and checking everything (owner's Windows machine)

**The machine's tools (2026-10-27).** Claude Code here can do the work itself, so it does; it asks
the owner only for a sign-in, a secret, a paid or destructive approval, or a product decision.

- **Shell:** Claude Code's tools run Git Bash; the owner's own terminal is PowerShell. lean-ctx gates
  the commands, and its allowlist refuses `powershell` and `tasklist`.
- **git:** remote `https://github.com/godinfinity19/UwU.git` (private), credentials working.
  `pre-commit` runs `gitleaks git --staged` and fails closed; `pre-push` runs `memory-check`, which
  fails when the graph is older than `HEAD`. So: commit, then `graphify update .`, then push, each
  step gated on the one before (`&&` in Bash, `if ($LASTEXITCODE -eq 0) { … }` in PowerShell; `ME-60`).
- **gh:** signed in as `godinfinity19` (`repo`, `workflow`). It dispatches and watches deploys:
  `gh workflow run deploy.yml --ref main -f confirm=deploy`, `gh run watch <id> --exit-status`,
  `gh run view <id> --log-failed`.
- **wrangler:** signed in to the Cloudflare account (the owner says with full permissions). Use it to
  read (`npx wrangler deployments list`, `npx wrangler queues list`); never `wrangler deploy` by hand.
  Ask before `wrangler tail` or the dashboard's "Begin log stream": it restarts the Worker's Durable
  Objects and drops every open page's live socket (ISSUES §3).
- **Local Worker checks:** `npm run cf:build`, then `wrangler dev` with
  `CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV=false`. Never run the scheduled or queue handler, nor sign
  an internal call, locally: `app/.env.local` holds the production Supabase keys. A Worker typecheck
  counts only from a clean clone without env files (`ME-58`).
- **graphify:** `graphify update .` is incremental and free; `graphify label` calls an LLM, so ask
  first; `graphify-out/` is gitignored (`ME-3`).
- **Browsers:** the owner uses Brave. Ask before signing in anywhere; never type a password.
- **Secrets on disk:** never read `app/.dev.vars`, `app/.env.local` or `R2-CREDENTIALS.txt` into the
  context, and never print a key.

Node **22** (`.nvmrc`), npm. From the repo root:

| What | Command |
|---|---|
| Install + hooks | `npm run setup` |
| Dev server | `npm run dev`. It reads `app/.env.local`, which the owner keeps; never print it |
| Type check · lint · unit tests | `npm run typecheck` · `npm run lint` · `npm test` (55 files, 478 tests on 2026-10-25, with the factory hero) |
| Production build | `npm run build`, or the Worker bundle: `cd app && npm run cf:build` |
| **UI gate** (ADR-076) | `cd app && npm run cf:build && npm run ui:check:worker`. It is a bash script: run it from **Git Bash**. It uses the installed Google Chrome and takes 20 to 40 minutes. One group: `UI_CHECK_ONLY=contrast` (also `pages`, `dialogs`, `menus`, `sheets`, `motion`) |
| Dead Tailwind classes | `node scripts/check-dead-classes.mjs` (the only gate for classes outside the replaced scales) |
| Memory files | `npm run memory:strict` · `npm run memory:test` (it also runs as `pre-push`) |
| Secrets in a commit | the `pre-commit` hook runs `gitleaks` and **fails closed** without it (`GITLEAKS_BIN=…` to point at it) |
| Semgrep | `npm run scan:code:diff`, or leave it to CI |
| Share card · hero | `cd app && npm run og:card` · the hero: render headless, then `npm run eco:hero -- --frames <dir>` (`app/scripts/eco-factory/README.md`; then `still.test.ts` passes). Its tools' own tests, which CI does not run (`W-34`): `npm run eco:test` and `python -m unittest discover -s scripts/eco-factory -p "test_*.py"` from `app/` |

The UI gate's verdict at `c4dd865`:
- **Pages:** 488 loads, 0 findings.
- **Dialogs, menus, sheets, motion:** 18, 4, 4 and 2 checked, 0 findings.
- **Contrast:** 244 loads, 1 finding. It was the `BUG-12` flicker. After the fix, a replay of the
  contrast step on the four dashboard pages came back clean three times.
- **The full gate was not run again after that fix.** The Deploy workflow runs it on the bundle it
  ships; run it yourself first if you touch UI.

On 2026-10-25, with the factory hero, on the owner's Windows machine (`next start` with the design
preview): pages 488, motion 2, dialogs 18, menus 4, sheets 4, all with 0 findings; contrast 244 loads
with 119 findings, which stopped the first Deploy too (run `40170642123`). None was the words: the
group measured each run over the font's whole line box (`BUG-15` → `CL-87`). With the middle of the
line box measured instead: contrast 244 loads, 0 findings.

### 4 · The hero: the automation factory (ADR-086)

**History.** The engine-orbit scene (ADR-084) was rejected on 2026-10-24; a toy-town terrarium was
"not professional"; a studio-product terrarium (v3e) never got a verdict. On 2026-10-25 the owner
sent his own production pack (`UwUMat9_Blender_Production_Pack/`, untracked: the approved reference,
White and Dark targets, element sheets, a 12 s loop specification, an acceptance checklist,
`scene_spec.json`) to be built in Blender and put in the hero. For the moving part he chose a
transparent video rendered in Blender, not a live GLB.

**What exists** (`app/scripts/eco-factory/`; its README has the commands):
- `factory/` builds the scene "UwU Automation Factory" from `config.py`'s numbers: the logo slab
  (from `logo_outline.json`, traced by `trace_logo.py`), a 160° belt whose slats hang from one
  rotating carrier, four processing gates with doors, two stations with lips, shutters and lit
  chambers, two arms (an analytic two-link solve keyed frame by frame), seven cubes on
  `Cube_Master`. `apply_mood` switches White and Dark on the same meshes, from
  `factory/moods/white.json` and `dark.json`; a render stamps its own mood's file only, so the
  site's stamp holds White's.
- The loop: 0–6 s the arms pick and place while the belt stands still; 6–11 s the belt advances one
  pitch in two halves, and in the dwell between them every gate's doors are shut while each cube
  becomes one step further (blank → gear → branch → stop → done); 11–12 s everything holds. Frame
  720 equals frame 0.
- `render.py` builds and renders headless: `blender -b --factory-startup -P render.py -- still |
  frames | sequence | views | blend …`. In `-b` it renders the window's scene only (ISSUES §3).
- `encode.mjs` (`npm run eco:hero -- --frames <dir>`) writes the two WebP stills, the WebM (VP9 with
  alpha, BT.709), the previews and the stamp, starting the web loop on `fromFrame` from `still.ts`.
- `HeroVisual.tsx` shows the still; on a capable desktop, after idle, the paused loop covers it and
  then plays, pausing off screen and in a hidden tab. Safari, iOS, phones, data-saver and reduced
  motion keep the still (`W-33`).
- The pack's deliverables that are not web assets (the `.blend`, 2400 px stills and 60 fps frame
  sequences in both moods, reference views, previews, the QA report) are in
  `UwUMat9_Blender_Production_Pack/07_DELIVERY/`, outside git, all rendered from the factory code
  committed in `bc06ac9`.

**Next steps.** It is live (`6dfef8f`).
1. **Any change the owner asks for.** Changes go into `config.py` (sizes, timings),
   `moods/white.json` (colours, finishes, lights) or a part's module; then render White again
   (about an hour on his RTX 5060) and `npm run eco:hero`, or `still.test.ts` fails. A change to
   `moods/dark.json` alone needs only the pack's Dark renders.
2. Optional: a HEVC-with-alpha loop for Safari needs a Mac (`W-33`).

**Blender MCP** is set up on his machine, but a long build through it stopped the addon's server
once (`ME-39`; Blender itself stayed open, with that build unsaved, and nothing has listened on
port 9876 since): use MCP to look and for small edits, and build and render headless. To use it
again he presses Start MCP Server in Blender's N panel.

### 4b · Customer zero: the AWS server (2026-10-25, `CL-90`)

The owner's EC2 instance plays customer zero: **Windows Server 2025 Datacenter, `eu-north-1`
(Stockholm), 2 vCPU, 7.7 GB RAM, 100 GB disk**. He gave the agent full control.

| What | Where |
|---|---|
| SSH from the owner's PC | `ssh -i C:\Users\MSi\.ssh\uwu_aws_ed25519 Administrator@<public IPv4>`. The key's private half never left that PC; the public IPv4 is in his EC2 console. Port 22 is open to his home IP only, in the security group **and** in the Windows Firewall rule `OpenSSH-Server-In-TCP` (his home IP `/32` and `100.64.0.0/10`); RDP likewise. If his IP changes, both rules change |
| Tailscale | One tailnet (account `hawser122`): the server `100.71.70.59`, the owner's PC `100.69.127.8`, his Mac `100.107.123.26`, his iPhone `100.119.195.100`. A device moved between accounts gets a new IP (ISSUES §3) |
| n8n | 2.44.6 on Node 24.22.1, public at **`https://n8n-zero.uwumat9.com`** through the Cloudflare Tunnel `customer-zero` (id `681ce89e-…`, the Windows service `cloudflared`, no inbound port; its route and token were set through the API with wrangler's OAuth login, which has `connectivity (admin)` but only reads DNS, so the CNAME was the owner's). Its token showed in a screenshot and was rotated the same day. n8n is set to that address (`N8N_HOST`, `WEBHOOK_URL`, `N8N_PROTOCOL=https`, secure cookie, `N8N_PROXY_HOPS=1`), so the tailnet address `http://100.71.70.59:5678` still answers but no longer takes a sign-in. Runs from the scheduled task `uwu-n8n` (`C:\uwu\n8n-start.cmd`, at startup, restarts on failure), data in `C:\uwu\n8n-data`, log `C:\uwu\logs\n8n.log`. The owner's account and API key exist; the platform's connection is his (`BUG-18`). Native Windows, not Docker: deprecated by n8n (`W-35`) |
| Download tools | `C:\uwu\bin` (on the machine PATH): `yt-dlp` 2026.10.21, Deno 2.9.8, ffmpeg 9.0.2, gost 3.3.1 |
| Open | `SEC-47`: a security-group rule from `0.0.0.0/0` whose port range reads "0" |

**The YouTube egress pilot (`PRD-18`):**
- From the AWS IP: every client answered `LOGIN_REQUIRED` ("Sign in to confirm you're not a bot").
- Through the owner's home WE line: a reverse SSH tunnel from his PC (`ssh -N -R 127.0.0.1:1081 …`, a SOCKS proxy on the server's loopback whose traffic leaves from his house), with `gost -L http://127.0.0.1:8081 -F socks5://127.0.0.1:1081` in front of it. Download worked with **no login, no cookies and no PO token**; the "most replayed" heatmap came back (100 points); 30 s of 1080p downloaded in 26 s.
- A full clip from the heatmap's peak: 13 s to download the section, 60 s to render 1080×1920 on 2 vCPU.
- **ffmpeg does not speak SOCKS** (ISSUES §3): section downloads need an HTTP proxy.
- Still to run: the mobile path (his Mac running gost on its tailnet IP, online through the iPhone's Vodafone hotspot). It needs the gost credentials he set.

### 5 · What is open, by priority

**A. Waiting on the owner** (`docs/OWNER_TASKS.md`, in Arabic, holds the step-by-step):
- **Contabo** (د-١٨): a business account, the API on, four Worker secrets, then the
  credentials check in Settings. Until then `lib/contabo/` is built from the reference, not a
  live account (`W-31`).
- **Legal review** (د-١٠, `PRD-10`): the terms, privacy and acceptable-use pages, plus the new
  cookie and refund policies and the whitepaper.
- Also: key rotations (د-١), the platform-admin id (د-١٤), a password-reset and invitation test
  after the deploy (د-١٥), Dependabot alerts (د-١٦), Make on his own account (د-١١, `W-22`).

**B. Open in `ISSUES.md`** (11 defects in §2, 1 in §1; 14 weak-logic rows in §4):
- **Product and infrastructure:**
  - `PRD-18`: how the clip workflow downloads from YouTube (pilot results in §4b; the owner's decision on the production egress plan).
  - `SEC-47`: a security-group rule on the customer-zero server from `0.0.0.0/0` with an unclear port range.
  - `PRD-11`: reselling and n8n's licence (ADR-080: managed versus self-managed).
  - `PRD-10`: the legal review.
  - `PRD-14`: the Arabic version is invisible to search engines; one URL serves both languages
    by cookie.
  - `PRD-15`: "API" ×18 and "Webhook" ×1 are still in the Arabic copy, waiting for the owner's term.
  - `INF-8`: every deploy replaces the previous build's assets.
  - Lower priority: `PRD-5`, `PRD-6`, `PRD-7`, `INF-3`, `INF-7`.
- **Weak logic:**
  - `W-33`: the hero's loop plays on Chromium and Firefox desktops only; Safari keeps the still.
  - `W-34`: CI runs none of the factory's tooling tests (`npm run eco:test`, the Python
    `unittest`s); run them by hand after any change under `app/scripts/eco-factory/` or to
    `still.ts`.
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
- **ElevenLabs** answers from the sandbox: the environment's network secret adds `xi-api-key` for
  `api.elevenlabs.io`, so the film scripts send no key (`app/scripts/film/engine/eleven.py`). Locally,
  set `ELEVENLABS_API_KEY`. Its Image & Video API (`/v1/flows/*`) needs a Pro plan: on the owner's
  Creator plan it answers 402 `paid_plan_required` (2026-10-28), so generated pictures come from his
  runs in the web app or from a Gemini API key, added the same way (a network secret for
  `generativelanguage.googleapis.com`, header `x-goog-api-key`; the host answers from the sandbox).
  Gemini's Veo 3.1 previews shut down on 2026-10-22; its video model is `gemini-omni-1.1-flash`
  (first and last frame, 16:9 or 9:16), its newest image model `gemini-nano-banana-2.1`. Vertex AI
  (renamed Gemini Enterprise Agent Platform, still `aiplatform.googleapis.com`) is the other door: a
  network secret of type **GCP access token (with Service Account Key)** holds the service account's
  JSON and the proxy mints the tokens, with explicit hosts (`aiplatform.googleapis.com`,
  `us-central1-aiplatform.googleapis.com`), never `*.googleapis.com`, which overlaps the AI Studio
  secret and leaves the proxy sending only one. `app/scripts/film/engine/google_check.py` tries both
  doors with free calls and says what to fix. Google rejects an unrestricted Cloud API key on the
  Gemini API, and Cloud welcome credits from after 2026-03-02 do not pay for it. The sandbox also had Blender 5.2.3 itself (Linux build, headless Cycles on
  four CPU cores), which rendered the first film (ADR-094).
- **Blender** was the `bpy` wheel in a virtualenv (bpy 5.2.3 on Python 3.13). Locally: real
  Blender, or `pip install bpy` in the Python version the wheel targets.
- **A contrast replay tool** was a scratch script. It lifted `textRuns`, `contrastOf` and
  `settledRuns` out of `app/scripts/ui-check.mjs`, ran the contrast step on chosen paths four at
  a time, and saved the photograph of every look that failed. It is how the bar-edge flaw and
  `BUG-12` were found; rebuild it the same way if a contrast finding looks wrong.
  **A ~1.0:1 finding is almost always a measurement artefact, not the page.** On 2026-10-25 the
  cause of a family of them was found and fixed (`CL-87`): the gate measured the font's whole line
  box, whose empty top and bottom reach a chip's border or a badge's edge. To check a finding,
  photograph the exact rectangle the gate read, with the words transparent, before explaining it.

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
