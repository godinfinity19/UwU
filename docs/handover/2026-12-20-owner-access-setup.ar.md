# إزاي تدّي الوكيل الجديد الصلاحيات (خطوة بخطوة)

> كتبه وكيل Claude Code على جهازك يوم 2026-12-20، علشان وكيل Claude التاني اللي على حساب زميلك يشتغل على
> خطة يوتيوب الرسمية (`docs/plans/2026-12-20-youtube-official-source.md`) من غير ما يقف عند حاجة صغيرة.
> كل خطوة مكتوب فيها: تروح فين، تدوس على إيه، تنسخ إيه، وتحطه فين.
> **مفيش ولا سر مكتوب في الملف ده.** الأسرار بتتنقل منك للبيئة مباشرة، ومش بتتكتب في شات ولا في ملف جوه الريبو.

---

## ٠. الخلاصة: الوكيل محتاج إيه بالظبط، ومحتاجه إمتى

| الحاجة | لازمة إمتى | مين بيعملها | الدرجة |
|---|---|---|---|
| ١. زميلك يبقى عنده صلاحية على الريبو `godinfinity19/UwU` | قبل أي حاجة | إنت | لازم |
| ٢. مكان شغل الوكيل: على جهاز زميلك، أو في الكلاود | قبل أي حاجة | زميلك، ومعاه إنت | لازم |
| ٣. مفاتيح n8n API لمحرك العميل صفر ومحرك المراجع | المرحلة ١ (YT-9 و YT-10) | إنت | لازم |
| ٤. الدخول على سيرفر Contabo | المرحلة ١ (تثبيت خدمة الميديا والوورك فلو) | إنت، والوكيل بيكمّل الجزء اللي على السيرفر | لازم |
| ٥. Supabase للقراية بس | المرحلة ١ | إنت، أو زميلك بدعوة منك | مهم |
| ٦. Sentry للقراية | المرحلة ١ | إنت (دعوة) | مهم |
| ٧. Cloudflare: النشر بيحصل من GitHub بس. مفتاح قراية للّوجات اختياري | المرحلة ١ للنشر بكلمتك | إنت | النشر لازم، المفتاح اختياري |
| ٨. أسرار جديدة في الـWorker | المرحلة ٢ | إنت | لازم في المرحلة ٢ |
| ٩. تطبيق Microsoft وتطبيق Dropbox | المرحلة ٢ | إنت | لازم في المرحلة ٢ |
| ١٠. Google Cloud: الصلاحية الجديدة لـData Portability | المرحلة ٣، **بعد ما المراجعة تقفل** | إنت بس | لازم في المرحلة ٣ |

**حاجات متتدّيش للوكيل أبدًا:**
- مفتاح SSH بتاعك الشخصي `C:\Users\MSi\.ssh\contabo_ed25519`. الوكيل بياخد مفتاح لوحده (البند ٤).
- باسورد أو كوكيز أي حساب جوجل، وخصوصًا hawser122.
- `TOKEN_ENCRYPTION_KEY` و `SUPABASE_SERVICE_ROLE_KEY`. الوكيل مش محتاجهم، لأن اختبارات قاعدة البيانات بتشتغل
  على PGlite.
- صلاحية نشر Cloudflare. النشر بيحصل من GitHub بس، وبكلمتك.

---

## ١. GitHub: زميلك يدخل على الريبو

1. افتح `https://github.com/godinfinity19/UwU/settings/access`.
2. دوس **Add people**، واكتب اسم حساب زميلك على GitHub.
3. اختار الدور **Write**، وهو يقبل الدعوة من الإيميل بتاعه.
4. **لو الوكيل هيشتغل في الكلاود (claude.ai/code):** زميلك يفتح `https://claude.ai/code`، ويدوس على ربط GitHub
   (Connect GitHub). ولما GitHub يسأله يدّي تطبيق Claude صلاحية على أنهي ريبوهات، يختار `godinfinity19/UwU`.
   - لو الريبو مش ظاهر عنده، يبقى إنت كمالك لازم توافق على تثبيت التطبيق على الريبو من
     `https://github.com/settings/installations`.

**مهارات Matt Pocock مش محتاجة أي تثبيت.** هي جوه الريبو نفسه في `.claude/skills/` (ADR-174)، وأي Claude Code
بيفتح الريبو بيلاقيها لوحده، سواء على جهاز أو في الكلاود.

---

## ٢. فين الوكيل هيشتغل؟ اختار واحد

### (أ) Claude Code على جهاز زميلك (الأسهل)

1. زميلك يثبّت Claude Code، ويعمل `git clone` للريبو، ويشغّل `claude` جوه الفولدر.
2. يثبّت الأدوات اللي الريبو محتاجها:
   - **Node 22 أو أحدث** (`node --version`)؛
   - **gitleaks** (بوابة الـcommit بتقف من غيره، `scripts/hooks/pre-commit`)؛
   - **Python 3.11 أو أحدث**؛
   - **Graphify**: `pip install graphifyy==0.9.31`. اسم الحزمة فيه حرفين y، وده مقصود.
3. يشغّل `npm run setup` جوه الريبو، علشان بوابات الـcommit والـpush تتركب.
4. الأسرار تتحط في متغيرات بيئة على جهازه، أو في ملف `.env.agent` برّه الريبو، **مش جواه**.

### (ب) Claude Code في الكلاود (`claude.ai/code`)

دي البيئة اللي بتتحدد لكل جلسة كلاود (المصدر: صفحة Anthropic «Configure cloud environments»، اتقرت 2026-12-20).

1. زميلك يفتح `https://claude.ai/code`. تحت صندوق الرسالة فيه زرار اختيار البيئة، يدوس عليه، وبعدين
   **New environment**.
2. **Network access:** يختار **Limited**، ويسيب «Allow package managers» متعلّم، ويضيف الدومينات دي في
   **Allowed domains**، كل واحد في سطر:

   ```
   *.uwumat9.com
   *.cloudflareaccess.com
   github.com
   *.githubusercontent.com
   api.github.com
   mcp.supabase.com
   *.supabase.co
   *.sentry.io
   developers.google.com
   developers.cloudflare.com
   ```

   لو حاجة اتقفلت أثناء الشغل، يزوّد الدومين ده بس. واختيار **Full** يفتح كل حاجة، بس الحماية فيه أقل.
3. **Setup script:** بيشتغل قبل ما Claude يبدأ، والنتيجة بتتحفظ:

   ```bash
   set -e
   # Node 22 for the repo (the image may already have it: check first)
   node --version || true
   pip install graphifyy==0.9.31
   # cloudflared, for SSH to customer zero through the Cloudflare tunnel (section 4)
   curl -fsSL -o /usr/local/bin/cloudflared https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64
   chmod +x /usr/local/bin/cloudflared
   # gitleaks, the repo's commit gate fails closed without it
   curl -fsSL https://github.com/gitleaks/gitleaks/releases/download/v8.30.0/gitleaks_8.30.0_linux_x64.tar.gz | tar -xz -C /usr/local/bin gitleaks
   ```

   الوكيل هيتأكد بنفسه من رقم أحدث إصدار من gitleaks، ويعدّله في السطر لو اتغيّر.
4. **Environment variables:** دي القيم اللي من غير أسرار. أي حد بيستخدم البيئة يقدر يشوفها:

   ```
   N8N_API_URL=https://n8n-zero.uwumat9.com
   N8N_REVIEW_API_URL=https://n8n-review.uwumat9.com
   SUPABASE_PROJECT_REF=tzdrfyzlnicpwawgdtxv
   CONTABO_SSH_HOST=ssh-zero.uwumat9.com
   ```

5. **الأسرار:** بتتحط في **Add secret** (network secrets) لو الخدمة بتقبلها كـheader على دومين معروف. ده بينفع مع
   مفتاح n8n على `n8n-zero.uwumat9.com` (header اسمه `X-N8N-API-KEY`)، ومع Supabase على `mcp.supabase.com`.
   - الأسرار اللي أداة محلية محتاجاها كقيمة، زي مفتاحي Cloudflare Access بتوع `cloudflared` (البند ٤)، بتتحط في
     Environment variables. الكلاود بيقول إن اللي بيستخدم البيئة يقدر يشوفها، والبيئة دي بتاعة زميلك لوحده.
   - **مفيش سر بيتلزق في رسالة للوكيل.** الصفحة نفسها بتقول كده.

---

## ٣. مفاتيح n8n API (محرك العميل صفر ومحرك المراجع)

الوكيل محتاجها علشان يقرا الوورك فلو المنشور والتنفيذات ويتحقق منها. **التعديل الحقيقي بيحصل من ملف الوورك فلو
اللي في الريبو + `install.sh`، مش إيد في n8n.**

1. افتح `https://n8n-zero.uwumat9.com` وادخل بحسابك.
2. تحت على الشمال، دوس على اسمك، وبعدين **Settings**، وبعدين **n8n API**.
3. دوس **Create an API key**. الاسم مثلًا `agent-<اسم زميلك>`، والمدة 90 يوم (أقل مدة تكفي الشغل).
4. **انسخ المفتاح فورًا،** لأنه مش بيظهر تاني. وحطه:
   - كمتغير `N8N_API_KEY` على جهاز زميلك؛
   - أو في الكلاود كـsecret للدومين `n8n-zero.uwumat9.com` باسم header `X-N8N-API-KEY`.
5. كرر نفس الخطوات على `https://n8n-review.uwumat9.com` (محرك المراجع)، وسمّيه `N8N_REVIEW_API_KEY`.
6. **أداة n8n-mcp** بتدّي الوكيل توثيق كل الـnodes وتحقق من الوورك فلو، وهي اختيارية ومفيدة جدًا. على جهاز زميلك:

   ```bash
   claude mcp add n8n-mcp \
     -e MCP_MODE=stdio -e LOG_LEVEL=error -e DISABLE_CONSOLE_OUTPUT=true \
     -e N8N_API_URL=https://n8n-zero.uwumat9.com -e N8N_API_KEY="$N8N_API_KEY" \
     -- npx n8n-mcp
   ```

   العنوان بيتكتب من غير `/api/v1` في آخره (توثيق n8n-mcp).
7. **مهارات n8n:** جوه Claude Code تتكتب `/plugin marketplace add czlonkowski/n8n-skills`، وبعدها `/plugin install`
   ويختار الحزمة اللي ظهرت.
8. **لما الشغل يخلص:** من نفس الصفحة امسح المفتاح، بزرار الحذف جنبه.

---

## ٤. الدخول على سيرفر Contabo (`13.140.173.48`)

السيرفر النهارده بيقبل SSH من عنوان بيتك بس (قاعدة `uwu-cz` في جدار Contabo). الكلاود وجهاز زميلك عناوينهم
مختلفة. فيه طريقين:

### الطريق الموصى به: SSH من نفق Cloudflare (من غير ما نغيّر جدار Contabo، وبيشتغل من الكلاود)

**خطواتك إنت في Cloudflare.** كلها على حساب الشركة «Support@uwumat9.com's Account»:

1. **مفتاح خدمة للوكيل:**
   1. افتح `https://one.dash.cloudflare.com`، واختار الحساب ده.
   2. من القايمة: **Access controls**، وبعدين **Service credentials**، وبعدين **Service Tokens**، وبعدين
      **Create Service Token**.
   3. الاسم `uwu-agent-ssh`، والمدة سنة.
   4. **انسخ Client ID و Client Secret فورًا.** الـSecret بيظهر مرة واحدة بس.
2. **تطبيق Access يحمي العنوان:**
   1. من القايمة: **Access controls**، وبعدين **Applications**، وبعدين **Add an application**، وبعدين
      **Self-hosted**.
   2. Application name: `customer-zero-ssh`. Public hostname: subdomain `ssh-zero`، domain `uwumat9.com`.
   3. **Policy:** Action = **Service Auth**، وفي Include اختار **Service Token**، وبعدين `uwu-agent-ssh`.
   4. احفظ.
3. **سجل DNS:**
   1. افتح `https://dash.cloudflare.com`، وبعدين `uwumat9.com`، وبعدين **DNS**، وبعدين **Add record**.
   2. Type **CNAME**، والـName `ssh-zero`.
   3. Target: `5e3bbdcb-d1d7-4f70-8584-1c34f3110eea.cfargotunnel.com` (ده نفق `customer-zero`).
   4. Proxy **مفعّل** (السحابة البرتقاني).
   5. احفظ.
4. ابعت Client ID و Client Secret لزميلك من طريق آمن (مش الشات)، وهو يحطهم:
   - في `CF_ACCESS_CLIENT_ID` و `CF_ACCESS_CLIENT_SECRET` على جهازه؛
   - أو في متغيرات بيئة الكلاود (البند ٢-ب-٥).

**الجزء اللي على السيرفر:** الوكيل يقدر يعمله بكلمتك، أو أعمله أنا من جهازك قبل ما تسلّم.
1. **قاعدة دخول في إعدادات النفق.** في `/opt/uwu/cloudflared/config.yml` تتضاف قاعدة **قبل** القاعدة الأخيرة اللي
   بتمسك أي حاجة:

   ```yaml
   - hostname: ssh-zero.uwumat9.com
     service: ssh://host.docker.internal:22
   ```

2. **السطر ده في `/opt/uwu/cloudflared-app/compose.yaml`،** علشان الحاوية توصل لـSSH بتاع السيرفر:

   ```yaml
   extra_hosts: ["host.docker.internal:host-gateway"]
   ```

3. **إعادة تشغيل النفق بالاسم الصح بس:** `docker compose -p uwu-tunnel up -d`.
   - من غير `-p uwu-tunnel` بيقوم نفق تاني جنبه (`ME-218`).
4. **مفتاح SSH منفصل للوكيل:**
   - زميلك يعمل مفتاح جديد: `ssh-keygen -t ed25519 -C uwu-agent -f ~/.ssh/uwu_agent`.
   - يبعتلك **الجزء العام بس** (`uwu_agent.pub`).
   - المفتاح العام ده بيتضاف لـ`/root/.ssh/authorized_keys`، وجنبه تعليق `uwu-agent`. علشان لما الشغل يخلص،
     السطر ده لوحده يتمسح.

**على جهاز زميلك أو في الكلاود:** الملف `~/.ssh/config`:

```
Host ssh-zero.uwumat9.com
  User root
  IdentityFile ~/.ssh/uwu_agent
  ProxyCommand cloudflared access ssh --hostname %h --service-token-id ${CF_ACCESS_CLIENT_ID} --service-token-secret ${CF_ACCESS_CLIENT_SECRET}
```

- الوكيل يتأكد من أسماء الخيارات بـ`cloudflared access ssh --help`، لأني لقيت أسماءها من صفحات Cloudflare العامة
  ومن غير ما أجرّبها.
- **ومفتاح السيرفر الثابت (host key)** لازم يطلع `SHA256:abkmKesJRxpiGBwPgaAQ1KdRT1ATo5IBy/XI89AXMoI`. لو طلع غيره،
  يقف ويسأل.

### الطريق الأبسط: لو زميلك شغال من جهازه وعنوانه ثابت

1. افتح لوحة Contabo، وبعدين **Firewall**، وبعدين القاعدة `uwu-cz`.
2. زوّد عنوان زميلك في **Source** لبورت **22 بس**. وماتحطش **Any** أبدًا (`SEC-56`).
3. مفتاح SSH منفصل زي اللي فوق، والعنوان المباشر `13.140.173.48`.

---

## ٥. Supabase (القراية بس)

1. **دعوة زميلك:**
   1. افتح `https://supabase.com/dashboard`، وبعدين المنظمة، وبعدين **Team**، وبعدين **Invite**.
   2. لو دور **Read-only** متاح في خطتك اختاره. لو مش متاح اختار **Developer**، والقراية بس هيحددها الرابط اللي
      تحت.
2. **مفتاح شخصي:**
   1. زميلك يفتح `https://supabase.com/dashboard/account/tokens`، وبعدين **Generate new token**.
   2. الاسم `uwu-agent`.
   3. ينسخه ويحطه في `SUPABASE_ACCESS_TOKEN`.
3. **ربط Supabase MCP للقراية بس، وعلى مشروعنا بس:**

   ```bash
   claude mcp add --transport http supabase \
     "https://mcp.supabase.com/mcp?project_ref=tzdrfyzlnicpwawgdtxv&read_only=true" \
     --header "Authorization: Bearer ${SUPABASE_ACCESS_TOKEN}"
   ```

   - `read_only=true` بيخلّي كل الاستعلامات تتنفذ بمستخدم قراية بس.
   - `project_ref` بيقفل الأداة على المشروع ده بس (توثيق Supabase MCP).
4. **أي migration للإنتاج بكلمتك إنت بس.** الوكيل بيختبرها على PGlite الأول (`npx vitest run src/test/sql`)، وبعدين:
   - يا إنت تشغّلها من **SQL Editor** في لوحة Supabase؛
   - يا تدّيه صلاحية كتابة مؤقتة للخطوة دي بس.

---

## ٦. Sentry

1. افتح `https://uwu-technologies-llc-5p.sentry.io/settings/members/`، وبعدين **Invite Members**.
2. اكتب إيميل زميلك، بدور **Member**.
3. لو بيستخدم Sentry MCP، بيدخل بحسابه هو من `/mcp` جوه Claude Code.

---

## ٧. Cloudflare

- **النشر:** من GitHub بس.
  - إنت تفتح `https://github.com/godinfinity19/UwU/actions/workflows/deploy.yml`، وتدوس **Run workflow**، وتكتب
    `deploy` في خانة confirm.
  - أو تقول للوكيل صراحةً «انشر الرن ده». **كلمتك بتغطي رن واحد.**
- **مفتاح قراية للّوجات (اختياري):**
  1. افتح `https://dash.cloudflare.com/profile/api-tokens`، وبعدين **Create Token**، وبعدين **Custom token**.
  2. الصلاحيات: Account، وبعدين **Workers Scripts: Read**، و **Account Analytics: Read**، و **Workers Tail: Read**.
  3. الحساب: Support@، والمدة 90 يوم.
  4. الوكيل ياخده في `CLOUDFLARE_API_TOKEN`.
- **Workers AI** هيتضاف كـbinding في `app/wrangler.production.jsonc` جوه pull request (التفريغ النصي، YT-6). ده
  مش محتاج سر، بس محتاج إن خطة Workers المدفوعة (5 دولار) تكون شغالة على الحساب، وهي شغالة دلوقتي.
- **أسرار الـWorker في المرحلة ٢.** بتتحط كده:
  1. افتح `https://dash.cloudflare.com`، وبعدين **Workers & Pages**، وبعدين `uwumat9-app`، وبعدين **Settings**،
     وبعدين **Variables and Secrets**، وبعدين **Add**.
  2. Type = **Secret**، والاسم زي الجدول تحت.

  الأسرار مش بتتقري تاني بعد ما تتحط، فخلّي عندك نسخة في مكان آمن.

  | الاسم | جاي منين | المرحلة |
  |---|---|---|
  | `YOUTUBE_WEBSUB_SECRET` | سطر عشوائي طوله 32 بايت أو أكتر، الوكيل يوريك أمر توليده | ٢ |
  | `MICROSOFT_CLIENT_ID` و `MICROSOFT_CLIENT_SECRET` | تطبيق Microsoft (البند ٩) | ٢ |
  | `DROPBOX_APP_KEY` و `DROPBOX_APP_SECRET` | تطبيق Dropbox (البند ٩) | ٢ |

---

## ٨. Google Cloud: المرحلة ٣ بس، وبعد ما المراجعة تقفل

- **لحد ما رد جوجل يخلص: متلمسش شاشة الموافقة** (OAuth consent screen) خالص، لا صلاحيات ولا اسم ولا لوجو ولا
  روابط. أي تغيير هناك بيبدأ التحقق من الأول.
- **بعد ما المراجعة تقفل** (إنت بس):
  1. افتح `https://console.cloud.google.com/auth/scopes?project=uwu-technologies`، وبعدين **Data Access**، وبعدين
     **Add or remove scopes**.
  2. زوّد `https://www.googleapis.com/auth/dataportability.youtube.public_videos`، وابعته للتحقق.
  3. جوجل بتقول «لحد 10 أيام» للصلاحيات الحساسة.
  4. **نفس المشروع، مفيش مشروع تاني.** سياسة يوتيوب بتقول مشروع واحد لكل تطبيق.
  5. الكود مش بيطلب الصلاحية دي غير بعد الموافقة.

---

## ٩. تطبيق Microsoft وتطبيق Dropbox (المرحلة ٢)

**Microsoft (OneDrive):**
1. افتح `https://entra.microsoft.com`، وبعدين **App registrations**، وبعدين **New registration**.
2. الاسم `UwUMat9`. الحسابات المدعومة: **Accounts in any organizational directory and personal Microsoft accounts**.
3. Redirect URI (Web): الوكيل هيديك العنوان بالظبط من الكود، وغالبًا هيكون على `https://dashboard.uwumat9.com/...`.
4. **Certificates & secrets**، وبعدين **New client secret**. انسخ الـValue فورًا.
5. **API permissions**، وبعدين Microsoft Graph، وبعدين **Delegated**: `Files.Read` و `offline_access`. الوكيل
   هيأكد القايمة النهائية من الكود.

**Dropbox:**
1. افتح `https://www.dropbox.com/developers/apps`، وبعدين **Create app**.
2. **Scoped access**، والنوع **App folder**، والاسم `UwUMat9`.
3. من **Permissions**: `files.metadata.read` و `files.content.read`.
4. من **Settings**: انسخ App key و App secret، وحط Redirect URI اللي الوكيل هيديهولك.
5. **تنبيه:** لو Takeout بيحط ملفاته برّه فولدر التطبيق، هنحتاج نوع **Full Dropbox** وموافقة Dropbox للإنتاج. الوكيل
   هيقيس ده الأول (D4 في الخطة) قبل ما تغيّر حاجة.

---

## ١٠. جدول كل الأسرار في مكان واحد

| الاسم | جاي منين | بيتحط فين | المرحلة |
|---|---|---|---|
| `N8N_API_KEY` | n8n-zero، من Settings، وبعدين n8n API | جهاز زميلك، أو secret في الكلاود (header `X-N8N-API-KEY`) | ١ |
| `N8N_REVIEW_API_KEY` | n8n-review، بنفس الطريقة | زي اللي فوق | ١ |
| `CF_ACCESS_CLIENT_ID` و `CF_ACCESS_CLIENT_SECRET` | Cloudflare Zero Trust، من Service Tokens | متغيرات بيئة | ١ |
| مفتاح SSH `uwu_agent` | زميلك بيعمله | عنده بس، والجزء العام على السيرفر | ١ |
| `SUPABASE_ACCESS_TOKEN` | supabase.com، من account tokens | متغير بيئة، أو secret لـ`mcp.supabase.com` | ١ |
| `CLOUDFLARE_API_TOKEN` (قراية) | Cloudflare، من API Tokens | متغير بيئة | اختياري |
| `YOUTUBE_WEBSUB_SECRET` | يتولّد | سر في الـWorker | ٢ |
| `MICROSOFT_CLIENT_ID` و `MICROSOFT_CLIENT_SECRET` | Entra | سر في الـWorker | ٢ |
| `DROPBOX_APP_KEY` و `DROPBOX_APP_SECRET` | Dropbox App Console | سر في الـWorker | ٢ |

**لما الشغل يخلص:** امسح مفتاحي n8n، والـService Token، وسطر `uwu-agent` من `authorized_keys`، ومفتاح Cloudflare
بتاع القراية لو عملته.
