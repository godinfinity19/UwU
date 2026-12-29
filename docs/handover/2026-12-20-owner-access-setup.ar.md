# إزاي تدّي الوكيل الجديد الصلاحيات (خطوة بخطوة، وإنت بتعمل كل حاجة بنفسك)

> كتبه وكيل Claude Code على جهازك يوم 2026-12-20، واتعدّل في نفس اليوم على أساس:
> - **إنت اللي بتعمل كل خطوة بنفسك.**
> - **الوكيل بيوصل لريبو GitHub بمفتاح يدوي، مش بالـConnector**، لأن حساب Claude اللي هيشتغل عليه متوصّل بحساب
>   GitHub تاني ومشروع تاني.
>
> الهدف إن وكيل Claude اللي على حساب زميلك يشتغل على خطة يوتيوب الرسمية
> (`docs/plans/2026-12-20-youtube-official-source.md`) من غير ما يقف عند حاجة صغيرة. كل خطوة مكتوب فيها: تروح فين،
> تدوس على إيه، تنسخ إيه، وتحطه فين.
>
> **مفيش ولا سر مكتوب في الملف ده.** الأسرار بتتنقل منك للبيئة مباشرة، ومش بتتكتب في شات ولا في ملف جوه الريبو.

---

## ٠. الخلاصة: هتعمل إيه بالترتيب

| # | الخطوة | لازمة إمتى | الدرجة |
|---|---|---|---|
| ١ | مفتاح GitHub يدوي على ريبو `godinfinity19/UwU` بس | قبل أي حاجة | لازم |
| ٢ | بيئة الشغل: جلسة كلاود على حساب زميلك، أو جهاز | قبل أي حاجة | لازم |
| ٣ | مفاتيح n8n API لمحرك العميل صفر ومحرك المراجع | المرحلة ١ | لازم |
| ٤ | الدخول على سيرفر Contabo | المرحلة ١ | لازم |
| ٥ | Supabase للقراية بس | المرحلة ١ | مهم |
| ٦ | Sentry للقراية | المرحلة ١ | مهم |
| ٧ | Cloudflare: النشر من GitHub بس، ومفتاح قراية اختياري | المرحلة ١ للنشر بكلمتك | النشر لازم، المفتاح اختياري |
| ٨ | أسرار جديدة في الـWorker | المرحلة ٢ | لازم في المرحلة ٢ |
| ٩ | تطبيق Microsoft وتطبيق Dropbox | المرحلة ٢ | لازم في المرحلة ٢ |
| ١٠ | Google Cloud: صلاحية Data Portability | المرحلة ٣، **بعد ما المراجعة تقفل** | لازم في المرحلة ٣ |

**حاجات متتدّيش للوكيل أبدًا:**
- مفتاح SSH بتاعك الشخصي `C:\Users\MSi\.ssh\contabo_ed25519`. الوكيل بياخد مفتاح لوحده (البند ٤).
- باسورد أو كوكيز أي حساب جوجل، وخصوصًا hawser122.
- باسورد GitHub بتاعك، أو مفتاح GitHub «Classic» بيفتح كل ريبوهاتك. المفتاح بيبقى «Fine-grained» على الريبو ده بس.
- `TOKEN_ENCRYPTION_KEY` و `SUPABASE_SERVICE_ROLE_KEY`. الوكيل مش محتاجهم، لأن اختبارات قاعدة البيانات بتشتغل على
  PGlite.
- صلاحية نشر Cloudflare. النشر من GitHub بس، وبكلمتك.

---

## ١. GitHub: مفتاح يدوي على الريبو ده بس (من غير Connector)

**ليه كده؟** حساب Claude اللي هيشتغل عليه الوكيل متوصّل بالـConnector بحساب GitHub تاني ومشروع تاني. فبدل ما نلمس
الربط ده، بنعمل مفتاح من حسابك إنت (`godinfinity19`) **مقفول على ريبو `UwU` بس**، بصلاحيات قليلة، ومدته قصيرة.
- لو اتسرّب، مش هيفتح غير الريبو ده.
- وتقدر تلغيه في ثانية.

### ١-أ. اعمل المفتاح (على حسابك إنت في GitHub)
1. افتح `https://github.com/settings/personal-access-tokens/new`. الطريق بالإيد: صورتك فوق على اليمين، وبعدين
   **Settings**، وبعدين **Developer settings** تحت خالص على الشمال، وبعدين **Personal access tokens**، وبعدين
   **Fine-grained tokens**، وبعدين **Generate new token**.
2. **Token name:** `uwu-agent-youtube`.
3. **Resource owner:** `godinfinity19`.
4. **Expiration:** 30 يوم. ده يكفي المرحلة ١ والرد على جوجل، وتجدّده لو احتجت.
5. **Repository access:** اختار **Only select repositories**، وبعدين `godinfinity19/UwU`، ومتختارش أي ريبو تاني.
6. **Permissions**، وبعدين **Repository permissions**، واختار الأربعة دول بس، وسيب الباقي **No access**:

   | الصلاحية | القيمة | ليه |
   |---|---|---|
   | **Contents** | Read and write | يقرا الكود، ويعمل فرع، ويرفع commits |
   | **Pull requests** | Read and write | يفتح PR ويرد عليه |
   | **Metadata** | Read-only | إجبارية، وبتتعلّم لوحدها |
   | **Actions** | Read-only | يشوف نتايج الـCI والنشر، **من غير ما يقدر يشغّلها** |

   متديهوش **Workflows** ولا **Administration** ولا **Secrets**. كده الوكيل مش هيقدر يغيّر ملفات
   `.github/workflows` ولا يشغّل نشر لوحده.
7. دوس **Generate token**، و**انسخ المفتاح فورًا**. بيبدأ بـ`github_pat_` ومش بيظهر تاني.
8. **لو الريبو بتاع منظمة مش حسابك الشخصي،** ممكن المفتاح يستنى موافقة من صفحة المنظمة. وافق عليه من
   `https://github.com/organizations/<اسم المنظمة>/settings/personal-access-tokens/pending`.

### ١-ب. حط المفتاح في بيئة الوكيل
- **في الكلاود (البند ٢-أ):** متغير بيئة اسمه `GH_TOKEN`.
  - أداة `gh` بتقراه لوحدها، والـgit هيقراه من الإعداد اللي تحت.
  - البيئة دي على حساب زميلك، واللي بيستخدمها بس هو اللي يقدر يشوف القيمة.
- **على جهاز:** متغير بيئة `GH_TOKEN` في الـshell، ومش جوه أي ملف في الريبو.

### ١-ج. إزاي الوكيل بيستخدمه
ده موجود في سكربت الإعداد (البند ٢-أ-٣)، والبرومبت الماستر بيقوله يتأكد منه:

```bash
git config --global credential.helper '!f() { echo username=x-access-token; echo "password=${GH_TOKEN}"; }; f'
git config --global user.name "UwU Agent"
git config --global user.email "agent@users.noreply.github.com"
git clone https://github.com/godinfinity19/UwU.git
gh auth status   # must say it is logged in through GH_TOKEN
```

- المفتاح مش بيتكتب في عنوان الريبو، فمش بيظهر في `git remote -v` ولا في أي لوج.
- **لما الشغل يخلص:** من `https://github.com/settings/personal-access-tokens` تدوس على المفتاح، وبعدين
  **Delete**.

**مهارات Matt Pocock مش محتاجة أي تثبيت.** هي جوه الريبو نفسه في `.claude/skills/` (ADR-174). لو Claude ماحمّلهاش
لوحده لأن الريبو اتعمله clone بالإيد ومش متوصّل بالمشروع، الوكيل يقرا `SKILL.md` بتاعة كل مهارة بنفسه من الفولدر
ده. والبرومبت الماستر بيقوله كده.

---

## ٢. بيئة الشغل: اختار واحد

### (أ) جلسة كلاود على حساب زميلك (`claude.ai/code` أو Projects)

المصدر: صفحتي Anthropic «Configure cloud environments» و«Projects»، اتقروا 2026-12-20.

1. افتح `https://claude.ai/code` على حساب زميلك. تحت صندوق الرسالة فيه زرار اختيار البيئة، دوس عليه، وبعدين
   **New environment**. سمّيها `uwumat9`.
2. **Network access:** اختار **Limited**، وسيب «Allow package managers» متعلّم، وضيف الدومينات دي في
   **Allowed domains**، كل واحد في سطر:

   ```
   github.com
   api.github.com
   *.githubusercontent.com
   *.uwumat9.com
   *.cloudflareaccess.com
   mcp.supabase.com
   *.supabase.co
   *.sentry.io
   developers.google.com
   developers.cloudflare.com
   ```

   لو حاجة اتقفلت أثناء الشغل، زوّد الدومين ده بس. واختيار **Full** يفتح كل حاجة، بس الحماية فيه أقل.
3. **Setup script:** بيشتغل قبل ما Claude يبدأ، ونتيجته بتتحفظ:

   ```bash
   set -e
   node --version || true
   pip install graphifyy==0.9.31
   # cloudflared, for SSH to customer zero through the Cloudflare tunnel (section 4)
   curl -fsSL -o /usr/local/bin/cloudflared https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64
   chmod +x /usr/local/bin/cloudflared
   # gitleaks, the repo's commit gate fails closed without it (check the latest version)
   curl -fsSL https://github.com/gitleaks/gitleaks/releases/download/v8.30.0/gitleaks_8.30.0_linux_x64.tar.gz | tar -xz -C /usr/local/bin gitleaks
   ```

   **تنبيه من الصفحة:** المتغيرات اللي السكربت ده بيعملها مش بتوصل لـClaude، والـsetup script مش بيشوف
   `GH_TOKEN` لو اتحط كـsecret. علشان كده الـclone وإعداد الـgit بيعملهم الوكيل أول ما يبدأ (البند ١-ج)، مش
   السكربت.
4. **Environment variables:** الصقهم كده، سطر لكل واحد:

   ```
   GH_TOKEN=<المفتاح من البند ١-أ>
   N8N_API_URL=https://n8n-zero.uwumat9.com
   N8N_REVIEW_API_URL=https://n8n-review.uwumat9.com
   N8N_API_KEY=<من البند ٣>
   N8N_REVIEW_API_KEY=<من البند ٣>
   SUPABASE_PROJECT_REF=tzdrfyzlnicpwawgdtxv
   SUPABASE_ACCESS_TOKEN=<من البند ٥>
   CONTABO_SSH_HOST=ssh-zero.uwumat9.com
   CF_ACCESS_CLIENT_ID=<من البند ٤>
   CF_ACCESS_CLIENT_SECRET=<من البند ٤>
   ```

   - الصفحة بتقول إن أي حد بيستخدم البيئة يقدر يقرا القيم دي، فالبيئة تفضل لحساب زميلك لوحده، ومتتعملهاش مشاركة.
   - **مفيش سر بيتلزق في رسالة للوكيل.**
5. **لو هتعمل Project:**
   - اختار البيئة `uwumat9` بدل **Default**.
   - **متضيفش أي ريبو من Context.** الريبوهات اللي ظاهرة هناك جاية من الـConnector التاني، ومالهاش علاقة.
   - الوكيل هيعمل clone لـ`UwU` بنفسه بالمفتاح.
6. **ملحوظة من صفحة Projects:** الـthreads في الكلاود مش بتقرا `.mcp.json`. يعني MCP بتاع n8n وSupabase مش هيشتغل
   من ملف الريبو. الوكيل هيكلّمهم بالمفاتيح اللي فوق مباشرة (`curl` على n8n API، وSupabase من الـMCP لو ضافه بنفسه
   في الجلسة).

### (ب) جهاز (لو حبيت تشغّله على جهاز زميلك أو جهاز تاني)
1. ثبّت Claude Code، وحط `GH_TOKEN` كمتغير بيئة، ونفّذ أوامر البند ١-ج.
2. ثبّت الأدوات:
   - Node 22 أو أحدث؛
   - gitleaks؛
   - Python 3.11 أو أحدث؛
   - `pip install graphifyy==0.9.31`.
3. جوه الريبو شغّل `npm run setup`، علشان بوابات الـcommit والـpush تتركب.
4. باقي المفاتيح متغيرات بيئة، أو ملف `.env.agent` **برّه** الريبو.

---

## ٣. مفاتيح n8n API (محرك العميل صفر ومحرك المراجع)

الوكيل محتاجها علشان يقرا الوورك فلو المنشور والتنفيذات ويتحقق منها. **التعديل الحقيقي بيحصل من ملف الوورك فلو
اللي في الريبو + `install.sh`، مش إيد في n8n.**

1. افتح `https://n8n-zero.uwumat9.com` وادخل بحسابك.
2. تحت على الشمال دوس على اسمك، وبعدين **Settings**، وبعدين **n8n API**.
3. دوس **Create an API key**. الاسم `agent-youtube`، والمدة 90 يوم.
4. **انسخ المفتاح فورًا،** لأنه مش بيظهر تاني، وحطه في `N8N_API_KEY` (البند ٢-أ-٤).
5. كرر نفس الخطوات على `https://n8n-review.uwumat9.com`، والمفتاح يتحط في `N8N_REVIEW_API_KEY`.
6. **أداة n8n-mcp (اختيارية، للجهاز بس):**

   ```bash
   claude mcp add n8n-mcp \
     -e MCP_MODE=stdio -e LOG_LEVEL=error -e DISABLE_CONSOLE_OUTPUT=true \
     -e N8N_API_URL=https://n8n-zero.uwumat9.com -e N8N_API_KEY="$N8N_API_KEY" \
     -- npx n8n-mcp
   ```

   العنوان بيتكتب من غير `/api/v1` في آخره.
7. **مهارات n8n:** جوه Claude Code تتكتب `/plugin marketplace add czlonkowski/n8n-skills`، وبعدها
   `/plugin install`. ولو الـplugins مش متاحة في الكلاود، الوكيل يقرا مهاراتها من GitHub مباشرة
   (`czlonkowski/n8n-skills`).
8. **لما الشغل يخلص:** امسح المفتاحين من نفس الصفحة.

---

## ٤. الدخول على سيرفر Contabo (`<عنوان السيرفر من لوحة Contabo>`)

السيرفر النهارده بيقبل SSH من عنوان بيتك بس (قاعدة `uwu-cz` في جدار Contabo)، والكلاود عناوينه مختلفة. علشان كده
بنفتح الباب من نفق Cloudflare، ومش بنغيّر الجدار.

### ٤-أ. خطواتك في Cloudflare (حساب «Support@uwumat9.com's Account»)
1. **مفتاح خدمة للوكيل:**
   1. افتح `https://one.dash.cloudflare.com`، واختار الحساب ده.
   2. **Access controls**، وبعدين **Service credentials**، وبعدين **Service Tokens**، وبعدين **Create Service Token**.
   3. الاسم `uwu-agent-ssh`، والمدة سنة.
   4. **انسخ Client ID و Client Secret فورًا.** الـSecret بيظهر مرة واحدة، وبيتحطوا في `CF_ACCESS_CLIENT_ID` و
      `CF_ACCESS_CLIENT_SECRET`.
2. **تطبيق Access يحمي العنوان:**
   1. **Access controls**، وبعدين **Applications**، وبعدين **Add an application**، وبعدين **Self-hosted**.
   2. Application name: `customer-zero-ssh`. Public hostname: subdomain `ssh-zero`، domain `uwumat9.com`.
   3. **Policy:** Action = **Service Auth**، وفي Include اختار **Service Token**، وبعدين `uwu-agent-ssh`.
   4. احفظ.
3. **سجل DNS:**
   1. `https://dash.cloudflare.com`، وبعدين `uwumat9.com`، وبعدين **DNS**، وبعدين **Add record**.
   2. Type **CNAME**، والـName `ssh-zero`.
   3. Target: `5e3bbdcb-d1d7-4f70-8584-1c34f3110eea.cfargotunnel.com`.
   4. Proxy **مفعّل** (السحابة البرتقاني).
   5. احفظ.

### ٤-ب. الجزء اللي على السيرفر
ممكن أعمله أنا من جهازك لو قلتلي، أو تعمله إنت بالأوامر دي.
1. **ادخل السيرفر من جهازك:**
   `ssh -i C:\Users\MSi\.ssh\contabo_ed25519 root@<عنوان السيرفر من لوحة Contabo>`
2. **خد نسخة من إعدادات النفق الأول:**
   `cp /opt/uwu/cloudflared/config.yml /opt/uwu/backups/config.yml.before-ssh-zero`
3. **ضيف القاعدة دي.** افتح `/opt/uwu/cloudflared/config.yml` (`nano /opt/uwu/cloudflared/config.yml`)، وحطها
   **قبل** آخر قاعدة اللي بتمسك أي حاجة (`service: http_status:404`):

   ```yaml
   - hostname: ssh-zero.uwumat9.com
     service: ssh://host.docker.internal:22
   ```

4. **ضيف السطر ده** في `/opt/uwu/cloudflared-app/compose.yaml`، تحت الخدمة:

   ```yaml
   extra_hosts: ["host.docker.internal:host-gateway"]
   ```

5. **شغّل النفق تاني بالاسم الصح بس:**
   `cd /opt/uwu/cloudflared-app && docker compose -p uwu-tunnel up -d`
   - من غير `-p uwu-tunnel` بيقوم نفق تاني جنبه (`ME-218`).
6. **مفتاح SSH منفصل للوكيل:**
   1. اعمله على جهازك: `ssh-keygen -t ed25519 -C uwu-agent -f C:\Users\MSi\.ssh\uwu_agent`.
   2. الجزء العام (`uwu_agent.pub`) يتضاف سطر في آخر `/root/.ssh/authorized_keys` على السيرفر.
   3. الجزء الخاص يتحط في بيئة الوكيل. في الكلاود بيبقى متغير بيئة `UWU_AGENT_SSH_KEY`، والوكيل بيكتبه في
      `~/.ssh/uwu_agent` بصلاحية 600 أول ما يبدأ.

### ٤-ج. إزاي الوكيل بيدخل
الملف `~/.ssh/config`:

```
Host ssh-zero.uwumat9.com
  User root
  IdentityFile ~/.ssh/uwu_agent
  ProxyCommand cloudflared access ssh --hostname %h --service-token-id ${CF_ACCESS_CLIENT_ID} --service-token-secret ${CF_ACCESS_CLIENT_SECRET}
```

- الوكيل يتأكد من أسماء الخيارات بـ`cloudflared access ssh --help`.
- ومفتاح السيرفر الثابت (host key) لازم يطلع `SHA256:abkmKesJRxpiGBwPgaAQ1KdRT1ATo5IBy/XI89AXMoI`. لو طلع غيره،
  يقف ويسأل.

---

## ٥. Supabase (القراية بس)

> **2026-12-26:** القسم ده بقى تاريخ. قاعدة البيانات على سيرفرنا من 25 ديسمبر (`infra/database/README.md`)، والمشروع ده نسخة قديمة بتتقفل قبل 1 يناير، فمتربطش بيه وكيل جديد.

1. **مفتاح شخصي من حسابك:**
   1. افتح `https://supabase.com/dashboard/account/tokens`، وبعدين **Generate new token**.
   2. الاسم `uwu-agent`.
   3. انسخه وحطه في `SUPABASE_ACCESS_TOKEN`.
   - **انتبه:** المفتاح ده بيفتح حسابك كله على Supabase، فالقراية بس بيحددها الرابط اللي تحت.
   - لو عايز حماية أكتر: ادعي حساب منفصل من **Team**، وبعدين **Invite**، بدور **Developer** (أو **Read-only** لو
     متاح)، والمفتاح يتعمل من الحساب ده.
2. **الوكيل بيربطه للقراية بس، وعلى مشروعنا بس:**

   ```bash
   claude mcp add --transport http supabase \
     "https://mcp.supabase.com/mcp?project_ref=tzdrfyzlnicpwawgdtxv&read_only=true" \
     --header "Authorization: Bearer ${SUPABASE_ACCESS_TOKEN}"
   ```

3. **أي migration للإنتاج بكلمتك إنت بس.** الوكيل بيختبرها على PGlite الأول، وبعدين إنت تشغّلها من **SQL Editor**
   في لوحة Supabase.

---

## ٦. Sentry

- **الأسهل:** من `https://uwu-technologies-llc-5p.sentry.io/settings/account/api/auth-tokens/` اعمل **Create New
  Token**.
  - الصلاحيات: `project:read` و `event:read` و `org:read` بس.
  - حطه في متغير بيئة `SENTRY_AUTH_TOKEN`. الوكيل بيقرا بيه بالـAPI من غير أي Connector.
- **أو** ادعي حساب زميلك كـ**Member** من `https://uwu-technologies-llc-5p.sentry.io/settings/members/`.

---

## ٧. Cloudflare

- **النشر:** من GitHub بس.
  - إنت تفتح `https://github.com/godinfinity19/UwU/actions/workflows/deploy.yml`، وتدوس **Run workflow**، وتكتب
    `deploy` في خانة confirm.
  - مفتاح GitHub بتاع الوكيل مش بيقدر يشغّل ده، لأنه Actions: Read-only. وده مقصود.
- **مفتاح قراية للّوجات (اختياري):**
  1. `https://dash.cloudflare.com/profile/api-tokens`، وبعدين **Create Token**، وبعدين **Custom token**.
  2. الصلاحيات: Account، وبعدين **Workers Scripts: Read** و **Account Analytics: Read** و **Workers Tail: Read**.
  3. الحساب: Support@، والمدة 90 يوم.
  4. حطه في `CLOUDFLARE_API_TOKEN`.
- **Workers AI** هيتضاف كـbinding في `app/wrangler.production.jsonc` جوه PR (YT-6)، ومحتاجش سر.
- **أسرار الـWorker في المرحلة ٢:**
  1. `https://dash.cloudflare.com`، وبعدين **Workers & Pages**، وبعدين `uwumat9-app`، وبعدين **Settings**، وبعدين
     **Variables and Secrets**، وبعدين **Add**.
  2. Type = **Secret**.

  | الاسم | جاي منين | المرحلة |
  |---|---|---|
  | `YOUTUBE_WEBSUB_SECRET` | سطر عشوائي طوله 32 بايت أو أكتر، الوكيل يوريك أمر توليده | ٢ |
  | `MICROSOFT_CLIENT_ID` و `MICROSOFT_CLIENT_SECRET` | تطبيق Microsoft (البند ٩) | ٢ |
  | `DROPBOX_APP_KEY` و `DROPBOX_APP_SECRET` | تطبيق Dropbox (البند ٩) | ٢ |

---

## ٨. Google Cloud: المرحلة ٣ بس، وبعد ما المراجعة تقفل

- **لحد ما رد جوجل يخلص: متلمسش شاشة الموافقة** (OAuth consent screen) خالص.
- **بعد ما المراجعة تقفل:**
  1. افتح `https://console.cloud.google.com/auth/scopes?project=uwu-technologies`، وبعدين **Data Access**، وبعدين
     **Add or remove scopes**.
  2. زوّد `https://www.googleapis.com/auth/dataportability.youtube.public_videos`، وابعته للتحقق. جوجل بتقول «لحد 10
     أيام».
  3. **نفس المشروع، مفيش مشروع تاني.**

---

## ٩. تطبيق Microsoft وتطبيق Dropbox (المرحلة ٢)

**Microsoft (OneDrive):**
1. `https://entra.microsoft.com`، وبعدين **App registrations**، وبعدين **New registration**.
2. الاسم `UwUMat9`. الحسابات: **Accounts in any organizational directory and personal Microsoft accounts**.
3. Redirect URI (Web): الوكيل هيديك العنوان من الكود.
4. **Certificates & secrets**، وبعدين **New client secret**. انسخ الـValue فورًا.
5. **API permissions**، وبعدين Microsoft Graph، وبعدين **Delegated**: `Files.Read` و `offline_access`.

**Dropbox:**
1. `https://www.dropbox.com/developers/apps`، وبعدين **Create app**.
2. **Scoped access**، والنوع **App folder**، والاسم `UwUMat9`.
3. **Permissions**: `files.metadata.read` و `files.content.read`.
4. **Settings**: انسخ App key و App secret، وحط Redirect URI اللي الوكيل هيديهولك.
5. **تنبيه:** لو Takeout بيحط ملفاته برّه فولدر التطبيق، هنحتاج **Full Dropbox**. الوكيل هيقيس ده الأول.

---

## ١٠. جدول كل الأسرار في مكان واحد

| الاسم | جاي منين | بيتحط فين | المرحلة |
|---|---|---|---|
| `GH_TOKEN` | GitHub، مفتاح Fine-grained على `UwU` بس (البند ١) | متغير بيئة | ١ |
| `N8N_API_KEY` | n8n-zero، من Settings، وبعدين n8n API | متغير بيئة | ١ |
| `N8N_REVIEW_API_KEY` | n8n-review، بنفس الطريقة | متغير بيئة | ١ |
| `CF_ACCESS_CLIENT_ID` و `CF_ACCESS_CLIENT_SECRET` | Cloudflare Zero Trust، من Service Tokens | متغيرات بيئة | ١ |
| `UWU_AGENT_SSH_KEY` | مفتاح `uwu_agent` الخاص اللي عملته (البند ٤-ب-٦) | متغير بيئة | ١ |
| `SUPABASE_ACCESS_TOKEN` | supabase.com، من account tokens | متغير بيئة | ١ |
| `SENTRY_AUTH_TOKEN` | Sentry، من Auth Tokens، قراية بس | متغير بيئة | ١ |
| `CLOUDFLARE_API_TOKEN` | Cloudflare، من API Tokens، قراية بس | متغير بيئة | اختياري |
| `YOUTUBE_WEBSUB_SECRET` | يتولّد | سر في الـWorker | ٢ |
| `MICROSOFT_CLIENT_ID` و `MICROSOFT_CLIENT_SECRET` | Entra | سر في الـWorker | ٢ |
| `DROPBOX_APP_KEY` و `DROPBOX_APP_SECRET` | Dropbox App Console | سر في الـWorker | ٢ |

**لما الشغل يخلص، امسح:**
- مفتاح GitHub؛
- مفتاحي n8n؛
- الـService Token؛
- سطر `uwu-agent` من `authorized_keys`؛
- مفتاح Supabase؛
- مفتاح Sentry؛
- مفتاح Cloudflare بتاع القراية.
