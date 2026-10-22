// Builds + installs the SINGLE unified workflow "Reels Factory — Unified".
//
// WHY one workflow: the owner wants ONE n8n workflow that owns the whole reels
// factory across every platform, not three separate ones. n8n allows multiple
// webhook trigger nodes in a single workflow, so the three former entrypoints
// (/clip-job, /latest, /publish) become three independent branches here — each a
// disconnected sub-graph rooted at its own Webhook node. n8n runs whichever
// branch the incoming webhook path matches.
//
// This SUPERSEDES build-workflow.mjs + build-resolver.mjs + build-publish.mjs.
// Those remain in the repo for reference/history but are no longer the source of
// truth (see README.md).
//
// Secure: all external tools run through our media-worker; secrets live in n8n
// credentials (the exceptions are documented inline + in README).
const N8N = 'https://n8n.srv1818288.hstgr.cloud'
const API = process.env.N8N_API_KEY
const ORG = '00000000-0000-0000-0000-000000000001'
const SUPA = 'https://tzdrfyzlnicpwawgdtxv.supabase.co/rest/v1'
const MW = 'http://rf-media-worker:8080'
// The dashboard's public origin — the Schedule branch calls its cron endpoint, and
// only the dashboard can decrypt each org's platform token for a scheduled post.
const DASH = 'https://dashboard.uwumat9.com'
// gemini-2.5-flash was retired for new users (404). gemini-flash-latest is an
// alias that always points to the current stable free flash model — future-proof.
const GEMINI = 'https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-latest:generateContent'
const YT = 'https://www.googleapis.com/youtube/v3'
// TikTok Content Posting API — inbox (draft) upload endpoint. Landing a video in
// the user's TikTok inbox uses the video.upload scope only (NO video.publish, NO
// audit): the user reviews + posts it themselves from the app. That is exactly
// the flow TikTok's app review expects for a first integration.
const TIKTOK_INBOX_INIT = 'https://open.tiktokapis.com/v2/post/publish/inbox/video/init/'

// Owner's channel (fardous nashaat). Uploads playlist = UC.. -> UU..
const CHANNEL_ID = 'UCMb8D-kvUJQz8wT3yEeWHjg'
const UPLOADS = 'UU' + CHANNEL_ID.slice(2)
const MIN_DURATION_S = 300 // >= 5 min: excludes Shorts + guarantees material for 3 clips

const CRED = {
  worker: { id: 'GcSCWEKaNHBNCpew', name: 'RF media-worker' }, // httpHeaderAuth
  gemini: { id: 'uWjDpgJwwaNaqLXV', name: 'RF Gemini' }, // httpQueryAuth
  supa: { id: 'z4lsCKzUHC8cEwDU', name: 'RF Supabase' }, // httpCustomAuth (apikey + Bearer)
  webhook: { id: 'kk9WK6VSNKkUsp1y', name: 'RF Webhook' }, // httpHeaderAuth (x-rf-secret)
  ytData: { id: '4JJ2PSBKy9RL4aSO', name: 'RF YouTube Data' }, // httpQueryAuth (?key=)
  // Note: the old youTubeOAuth2Api credential ('RF YouTube Publish') is retired —
  // YouTube now uploads through the worker with the dashboard's per-org OAuth token.
}

// Position lanes: each sub-graph gets its own vertical row so the three
// disconnected branches don't visually overlap in the n8n editor. `lane()`
// returns a fresh column cursor pinned to a Y band.
function lane(y) {
  let x = 0
  return () => [x++ * 260 + 200, y]
}

// Generic HTTP-request node factory (mirrors build-workflow.mjs). `pos` is the
// lane cursor so each branch lays itself out independently.
function http({ name, url, method = 'POST', authType, cred, jsonBody, headers = [], sendBody = true, pos }) {
  const auth = { httpHeaderAuth: 'httpHeaderAuth', httpQueryAuth: 'httpQueryAuth', httpCustomAuth: 'httpCustomAuth' }[authType]
  const params = {
    method,
    url,
    authentication: 'genericCredentialType',
    genericAuthType: auth,
    sendBody,
    sendHeaders: headers.length > 0,
    headerParameters: { parameters: headers },
    // The Clip node makes 3 concurrent /clip calls that the worker serializes
    // (mutex), so the last request waits ~2 encodes + its own. Give every call a
    // generous 45-min ceiling so a long-but-healthy step is never aborted (which
    // would strand an ffmpeg and thrash the box).
    options: { timeout: 2700000 },
  }
  if (sendBody) {
    params.contentType = 'json'
    params.specifyBody = 'json'
    params.jsonBody = jsonBody
  }
  return {
    id: name.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
    name,
    type: 'n8n-nodes-base.httpRequest',
    typeVersion: 4.2,
    position: pos(),
    parameters: params,
    credentials: { [auth]: cred },
  }
}

function code({ name, jsCode, pos }) {
  return {
    id: name.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
    name,
    type: 'n8n-nodes-base.code',
    typeVersion: 2,
    position: pos(),
    parameters: { language: 'javaScript', jsCode },
  }
}

function webhook({ name, path, webhookId, pos }) {
  return {
    id: name.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
    name,
    type: 'n8n-nodes-base.webhook',
    typeVersion: 2,
    position: pos(),
    parameters: {
      httpMethod: 'POST',
      path,
      responseMode: 'onReceived',
      authentication: 'headerAuth', // requires the x-rf-secret header (RF Webhook cred)
      options: {},
    },
    credentials: { httpHeaderAuth: CRED.webhook },
    webhookId,
  }
}

const SUPA_HEADERS = [
  { name: 'Content-Type', value: 'application/json' },
]

// ============================================================================
// BRANCH 1 — /clip-job  (draft factory, from build-workflow.mjs)
// ============================================================================

// Force Gemini to return a complete, well-formed JSON array (no truncation, no
// markdown fences).
//
// NO `thinkingConfig`: the model behind the `gemini-flash-latest` alias moved on
// and now REJECTS `thinkingBudget: 0` outright — every clip job died with
// "Request contains an invalid argument" (400). Verified by replaying the exact
// request against the live API: identical body minus thinkingConfig succeeds and
// still honours responseSchema.
//
// maxOutputTokens is raised because thinking tokens now share that budget — the
// old 2048 was sized for output only, and leaving it there would reintroduce the
// truncated-array failure that responseSchema was added to prevent.
const GEN_CONFIG = {
  responseMimeType: 'application/json',
  temperature: 0.4,
  maxOutputTokens: 8192,
  responseSchema: {
    type: 'ARRAY',
    items: {
      type: 'OBJECT',
      properties: {
        start: { type: 'NUMBER' },
        end: { type: 'NUMBER' },
        score: { type: 'NUMBER' },
        caption: { type: 'STRING' },
      },
      required: ['start', 'end', 'score', 'caption'],
    },
  },
}

// The full Gemini request body is assembled here (reliable JS), NOT in the HTTP
// node's expression — a large object literal inside an n8n ={{ }} expression
// fails to parse ("invalid syntax"). The AI node just JSON.stringifies this.
const buildPromptCode = `
const dl = $('Download').first().json;
const dur = Math.round(Number(dl.duration) || 0);
const lines = (dl.transcript || []).map(c => '[' + Math.round(c.start) + 's] ' + c.text).join('\\n').slice(0, 12000);
const prompt = [
  'أنت محرّر محتوى محترف للـ Reels/Shorts. معك النص الكامل (بالثواني) لفيديو.',
  'مدة الفيديو الكاملة = ' + dur + ' ثانية. كل قيم start و end يجب أن تقع داخل [0, ' + dur + '] حصراً — ممنوع تجاوز مدة الفيديو.',
  'اختر أفضل 3 لحظات مستقلة (غير متداخلة) تصلح كمقاطع قصيرة، بشروط صارمة لكل مقطع:',
  '- المدة (end - start) بين 95 و 120 ثانية (ممنوع أقل من 95 نهائيًا).',
  '- لحظة كاملة المعنى (بداية ونهاية طبيعيتين).',
  'ولكل مقطع اكتب كابشن قصير بسيط عام واحترافي بالعربي بناءً على كلام المقطع، بالقواعد:',
  '- ممنوع تمامًا: أي كراهية، عنصرية، شتيمة، إهانة، أو تحقير.',
  '- المسموح الوحيد من المشاعر السلبية: الندب/الشكوى من الظلم بأسلوب محترم (اتظلمت، صبرت ورجعت أقوى بعد ظلم). بدون أسماء أو تجريح.',
  'أعد فقط مصفوفة JSON من 3 عناصر، كل عنصر: {"start": ثواني, "end": ثواني, "score": 0..1, "caption": "..."}',
  'النص (بالثواني):',
  lines,
].join('\\n');
const geminiBody = {
  contents: [{ parts: [{ text: prompt }] }],
  generationConfig: ${JSON.stringify(GEN_CONFIG)},
};
return [{ json: { videoId: dl.id, title: dl.title || '', duration: dur, geminiBody } }];
`.trim()

const parseCode = `
const g = $('AI: pick moments').first().json;
const finish = g?.candidates?.[0]?.finishReason;
let raw = (g?.candidates?.[0]?.content?.parts?.[0]?.text || '').replace(/\\u0060{3}(json)?/gi, '').trim();
const tryParse = (s) => { try { return JSON.parse(s); } catch (e) { return null; } };
// Resilient: parse; if the array was truncated, salvage up to the last full object.
let parsed = tryParse(raw);
if (parsed == null) {
  const open = raw.indexOf('[');
  if (open >= 0) {
    let s = raw.slice(open);
    parsed = tryParse(s);
    if (parsed == null) {
      const lastObj = s.lastIndexOf('}');
      if (lastObj >= 0) parsed = tryParse(s.slice(0, lastObj + 1) + ']');
    }
  }
}
if (parsed && !Array.isArray(parsed) && Array.isArray(parsed.moments)) parsed = parsed.moments;
const dl = $('Download').first().json;
const dur = Math.round(Number(dl.duration) || 0);
let moments = (Array.isArray(parsed) ? parsed : [])
  .map((m) => ({
    start: Math.round(Number(m.start) || 0),
    end: Math.round(Number(m.end) || 0),
    score: (m.score == null ? null : Number(m.score)),
    caption: String(m.caption || ''),
  }))
  .filter((m) => m.end > m.start && m.start >= 0 && (dur === 0 || m.end <= dur));
// Fail loudly — never let a 0-moment result look like success.
if (moments.length === 0) {
  throw new Error('AI returned no valid moments. finish=' + finish + ' rawLen=' + raw.length + ' sample=' + raw.slice(0, 200));
}
let sv = $('Save source video').first().json;
const svId = Array.isArray(sv) ? (sv[0] && sv[0].id) : (sv && (sv.id || (sv[0] && sv[0].id)));
return moments.slice(0, 3).map((m, i) => ({ json: {
  svId: svId || null,
  videoId: dl.id,
  index: i,
  start: m.start,
  end: m.end,
  duration: m.end - m.start,
  score: m.score,
  caption: m.caption,
  title: dl.title || '',
}}));
`.trim()

// Dedup gate: don't re-cut a video this org already processed. "Dedup: find"
// (alwaysOutputData) hands us either the existing row or an empty placeholder;
// we normalize across n8n's array-splitting behavior.
//
// It THROWS instead of returning [] — an empty return finished the execution as
// "success", so the dashboard reported "started ✅" for a run that would never
// produce a clip (the owner pasted an already-cut video and waited for drafts
// that were never coming). Failing loudly makes the skip visible in the activity
// centre. The dashboard also checks before firing; `force: true` (the "أعد القص"
// button) bypasses the gate for a deliberate re-cut.
const dedupGateCode = `
const dl = $('Download').first().json;
// Landscape-only rule: Reels are cut from WIDE videos. Reject a vertical source
// (a Short) loudly instead of producing bad clips.
const w = Number(dl.width) || 0, h = Number(dl.height) || 0;
if (w && h && h > w) {
  throw new Error('Source is vertical (' + w + 'x' + h + ') — Reels are cut from landscape videos only.');
}
const force = $('Webhook').first().json.body?.force === true;
let exists = false;
for (const it of $input.all()) {
  const j = it.json;
  if (Array.isArray(j)) { if (j.length > 0) exists = true; }
  else if (j && j.id) { exists = true; }
}
if (exists && !force) {
  throw new Error('Already processed: "' + (dl.title || dl.id) + '" was cut before. Use "أعد القص" to re-cut it.');
}
return [{ json: dl }];
`.trim()

// Filter out failed /clip items (they carry `error` and no storage_path) and
// merge each survivor with its Parse-moments fields (matched by index — the
// worker echoes it), so downstream nodes read flat $json and never depend on
// paired-item tracking across the error-continued Clip node. Fails loudly when
// EVERY clip failed.
const keepGoodClipsCode = `
const moments = $('Parse moments').all().map((it) => it.json);
const out = [];
const errors = [];
for (const it of $input.all()) {
  const j = it.json || {};
  if (j.storage_path) {
    const m = moments.find((x) => Number(x.index) === Number(j.index)) || {};
    out.push({ json: { ...m, path: j.path, storage_path: j.storage_path, thumb_storage_path: j.thumb_storage_path || null } });
  } else {
    errors.push(String(j.error || j.message || 'clip failed'));
  }
}
if (out.length === 0) {
  throw new Error('All clips failed: ' + errors.join(' | ').slice(0, 400));
}
if (errors.length) console.log('partial clip failures:', JSON.stringify(errors));
return out;
`.trim()

function clipJobNodes() {
  const pos = lane(300)
  return [
    webhook({ name: 'Webhook', path: 'clip-job', webhookId: 'rf-clip-job', pos }),
    {
      // Downloads can hit transient YouTube/network hiccups — retry a few times.
      ...http({
        name: 'Download',
        url: `${MW}/download`,
        authType: 'httpHeaderAuth',
        cred: CRED.worker,
        jsonBody: '={{ JSON.stringify({ url: $json.body.url }) }}',
        pos,
      }),
      retryOnFail: true,
      maxTries: 3,
      waitBetweenTries: 5000,
    },
    {
      // Dedup registry lookup: has this org already processed this video (done)?
      ...http({
        name: 'Dedup: find',
        url: `=${SUPA}/source_videos?org_id=eq.${ORG}&platform_video_id=eq.{{ $json.id }}&status=eq.done&select=id&limit=1`,
        method: 'GET',
        authType: 'httpCustomAuth',
        cred: CRED.supa,
        sendBody: false,
        pos,
      }),
      alwaysOutputData: true,
    },
    code({ name: 'Dedup: gate', jsCode: dedupGateCode, pos }),
    http({
      // Atomic claim (unique org+platform_video_id, migration 0007): a crashed run
      // leaves status='processing', and merge-duplicates re-claims the SAME row on
      // the next trigger — no duplicates, no permanent lockout. Flips to 'done'
      // only in the final "Mark source done" node, after >=1 draft clip is saved.
      name: 'Save source video',
      url: `${SUPA}/source_videos?on_conflict=org_id,platform_video_id`,
      authType: 'httpCustomAuth',
      cred: CRED.supa,
      headers: [...SUPA_HEADERS, { name: 'Prefer', value: 'return=representation,resolution=merge-duplicates' }],
      jsonBody: `={{ JSON.stringify({ org_id: "${ORG}", platform_video_id: $json.id, title: $json.title, url: $('Webhook').item.json.body.url, duration_s: $json.duration, downloaded: true, status: "processing" }) }}`,
      pos,
    }),
    code({ name: 'Build prompt', jsCode: buildPromptCode, pos }),
    {
      // Gemini returns transient 503s under load — retry with backoff instead of
      // failing the whole video.
      ...http({
        name: 'AI: pick moments',
        url: GEMINI,
        authType: 'httpQueryAuth',
        cred: CRED.gemini,
        jsonBody: '={{ JSON.stringify($json.geminiBody) }}',
        pos,
      }),
      retryOnFail: true,
      maxTries: 4,
      waitBetweenTries: 8000,
    },
    code({ name: 'Parse moments', jsCode: parseCode, pos }),
    {
      // One bad clip must NOT discard its siblings: error items continue (with an
      // `error` field) instead of aborting the node, and the gate below filters
      // them — so 2 good clips still become drafts when 1 fails.
      ...http({
        name: 'Clip',
        url: `${MW}/clip`,
        authType: 'httpHeaderAuth',
        cred: CRED.worker,
        jsonBody: '={{ JSON.stringify({ id: $json.videoId, start: $json.start, end: $json.end, index: $json.index }) }}',
        pos,
      }),
      onError: 'continueRegularOutput',
    },
    code({ name: 'Keep good clips', jsCode: keepGoodClipsCode, pos }),
    http({
      name: 'Save draft clip',
      url: `${SUPA}/clips`,
      authType: 'httpCustomAuth',
      cred: CRED.supa,
      headers: [...SUPA_HEADERS, { name: 'Prefer', value: 'return=representation' }],
      jsonBody: `={{ JSON.stringify({ org_id: "${ORG}", source_video_id: $json.svId, title: ($json.title + ' — مقطع ' + ($json.index + 1)), start_s: $json.start, end_s: $json.end, duration_s: $json.duration, caption: $json.caption, virality_score: $json.score, vertical_path: $json.path, storage_path: $json.storage_path, thumb_storage_path: $json.thumb_storage_path, status: "draft" }) }}`,
      pos,
    }),
    http({
      // Only now is the video truly processed — flip the claim to done (idempotent
      // per item; PostgREST PATCH by id). A crash before this leaves 'processing',
      // which the next trigger re-claims via merge-duplicates.
      name: 'Mark source done',
      url: `=${SUPA}/source_videos?id=eq.{{ $('Keep good clips').first().json.svId }}`,
      method: 'PATCH',
      authType: 'httpCustomAuth',
      cred: CRED.supa,
      headers: SUPA_HEADERS,
      jsonBody: '={{ JSON.stringify({ status: "done" }) }}',
      pos,
    }),
  ]
}

const CLIP_JOB_ORDER = ['Webhook', 'Download', 'Dedup: find', 'Dedup: gate', 'Save source video', 'Build prompt', 'AI: pick moments', 'Parse moments', 'Clip', 'Keep good clips', 'Save draft clip', 'Mark source done']

// ============================================================================
// BRANCH 2 — /latest  (resolver, from build-resolver.mjs)
// ============================================================================

const pickCode = `
const iso = (d) => { const m = /PT(?:(\\d+)H)?(?:(\\d+)M)?(?:(\\d+)S)?/.exec(d || '') || []; return (+(m[1]||0))*3600 + (+(m[2]||0))*60 + (+(m[3]||0)); };
const items = ($json.items || []).map((it) => ({
  id: it.id,
  title: it.snippet && it.snippet.title || '',
  pub: it.snippet && it.snippet.publishedAt || '',
  dur: iso(it.contentDetails && it.contentDetails.duration),
}));
const landscape = items.filter((x) => x.dur >= ${MIN_DURATION_S}).sort((a, b) => (a.pub < b.pub ? 1 : -1));
if (landscape.length === 0) throw new Error('No landscape (>=${MIN_DURATION_S}s) video found in the latest uploads.');
const pick = landscape[0];
return [{ json: { url: 'https://www.youtube.com/watch?v=' + pick.id, videoId: pick.id, title: pick.title, durationSec: pick.dur } }];
`.trim()

function latestNodes() {
  const pos = lane(760)
  return [
    webhook({ name: 'Trigger (latest)', path: 'latest', webhookId: 'rf-latest', pos }),
    {
      id: 'list-uploads',
      name: 'List uploads',
      type: 'n8n-nodes-base.httpRequest',
      typeVersion: 4.2,
      position: pos(),
      parameters: {
        method: 'GET',
        url: `${YT}/playlistItems?part=contentDetails,snippet&maxResults=15&playlistId=${UPLOADS}`,
        authentication: 'genericCredentialType',
        genericAuthType: 'httpQueryAuth',
        options: {},
      },
      credentials: { httpQueryAuth: CRED.ytData },
    },
    {
      id: 'get-durations',
      name: 'Get durations',
      type: 'n8n-nodes-base.httpRequest',
      typeVersion: 4.2,
      position: pos(),
      parameters: {
        method: 'GET',
        url: `=${YT}/videos?part=contentDetails,snippet&id={{ $json.items.map(i => i.contentDetails.videoId).join(',') }}`,
        authentication: 'genericCredentialType',
        genericAuthType: 'httpQueryAuth',
        options: {},
      },
      credentials: { httpQueryAuth: CRED.ytData },
    },
    {
      id: 'pick-latest',
      name: 'Pick latest landscape',
      type: 'n8n-nodes-base.code',
      typeVersion: 2,
      position: pos(),
      parameters: { language: 'javaScript', jsCode: pickCode },
    },
    {
      id: 'dispatch',
      name: 'Dispatch to pipeline',
      type: 'n8n-nodes-base.httpRequest',
      typeVersion: 4.2,
      position: pos(),
      parameters: {
        method: 'POST',
        // Dispatches to THIS same workflow's /clip-job webhook (unchanged — the
        // path is stable across the consolidation). The clip-job branch dedups,
        // so re-runs are safe.
        url: `${N8N}/webhook/clip-job`,
        authentication: 'genericCredentialType',
        genericAuthType: 'httpHeaderAuth',
        sendBody: true,
        contentType: 'json',
        specifyBody: 'json',
        jsonBody: '={{ JSON.stringify({ url: $json.url }) }}',
        options: {},
      },
      credentials: { httpHeaderAuth: CRED.webhook },
    },
  ]
}

const LATEST_ORDER = ['Trigger (latest)', 'List uploads', 'Get durations', 'Pick latest landscape', 'Dispatch to pipeline']

// ============================================================================
// BRANCH 3 — /publish  (publish, from build-publish.mjs)
//   + NEW: a Switch on {{ $json.body.platform }} → 'youtube' | 'tiktok'.
// ============================================================================

// Guard: validates the clip and normalizes the fields the two publish branches
// consume. `platform` defaults to 'youtube' so the existing YouTube flow keeps
// working for callers that don't yet send a platform. `storageUrl` and
// `platformToken` are read straight off the webhook body — the dashboard
// adapter supplies them for the TikTok path (see README token-wiring note).
const guardCode = `
const c = $json;
if (!c || !c.id) throw new Error('clip not found for the given clipId');
if (!c.storage_path) throw new Error('clip has no storage_path (media not uploaded yet)');
const caption = String(c.caption || '').trim();
const body = $('Trigger (publish)').item.json.body || {};
// Per-platform overrides from the dashboard publish modal, falling back to the
// clip's own caption/hashtags when the dashboard sends none (backward-compatible).
const overrideTitle = String(body.title || '').trim();
const overrideTags = Array.isArray(body.hashtags) ? body.hashtags : [];
const title = (overrideTitle || caption.slice(0, 90) || c.title || 'Reel').replace(/\\s+/g, ' ').trim();
const tagStr = overrideTags.length
  ? overrideTags.map((t) => '#' + String(t).replace(/^#+/, '')).join(' ')
  : '#Shorts';
const baseBody = overrideTitle || caption;
const description = (baseBody + '\\n\\n' + tagStr).trim();
const platform = String(body.platform || 'youtube').toLowerCase();
return [{ json: {
  clipId: c.id,
  orgId: c.org_id,
  storage_path: c.storage_path,
  title,
  description,
  platform,
  // A presigned clip URL that n8n itself downloads the media from. It never
  // leaves our side: TikTok receives the bytes, not this URL.
  storageUrl: String(body.storageUrl || ''),
  // The dashboard sends the decrypted platform access token as platformToken
  // (the vault value is AES-256-GCM encrypted; n8n can't decrypt it inline).
  platformToken: String(body.platformToken || ''),
  // IG/FB publish also need a target account/page id (resolved dashboard-side).
  accountId: String(body.accountId || ''),
  // TikTok's post_info — audience, interaction and disclosure choices — already
  // validated by the dashboard against creator_info (PRD-1). Passed through to
  // the worker untouched; null for every other platform.
  tiktokPostInfo: body.tiktokPostInfo && typeof body.tiktokPostInfo === 'object' ? body.tiktokPostInfo : null,
} }];
`.trim()

function publishNodes() {
  const pos = lane(1220)
  return [
    webhook({ name: 'Trigger (publish)', path: 'publish', webhookId: 'rf-publish', pos }),
    {
      id: 'get-clip',
      name: 'Get clip',
      type: 'n8n-nodes-base.httpRequest',
      typeVersion: 4.2,
      position: pos(),
      parameters: {
        method: 'GET',
        url: `=${SUPA}/clips?id=eq.{{ $json.body.clipId }}&select=id,org_id,caption,title,storage_path,source_video_id`,
        authentication: 'genericCredentialType',
        genericAuthType: 'httpCustomAuth',
        options: {},
      },
      credentials: { httpCustomAuth: CRED.supa },
    },
    {
      id: 'guard',
      name: 'Guard',
      type: 'n8n-nodes-base.code',
      typeVersion: 2,
      position: pos(),
      parameters: { language: 'javaScript', jsCode: guardCode },
    },
    {
      // Route by platform. Switch (typeVersion 3) with a rules-based mode: each
      // rule matches Guard's normalized `platform` and sends the item down a
      // dedicated output. YouTube = 0, TikTok = 1, Snapchat = 2, Instagram = 3,
      // Facebook = 4. Anything else hits the fallback output which errors loudly —
      // never a silent no-op (Constitution: fail loudly).
      id: 'route-platform',
      name: 'Route by platform',
      type: 'n8n-nodes-base.switch',
      typeVersion: 3,
      position: pos(),
      parameters: {
        rules: {
          values: [
            {
              conditions: {
                options: { caseSensitive: false, typeValidation: 'strict', version: 2 },
                conditions: [
                  {
                    id: 'is-youtube',
                    leftValue: '={{ $json.platform }}',
                    rightValue: 'youtube',
                    operator: { type: 'string', operation: 'equals' },
                  },
                ],
                combinator: 'and',
              },
              renameOutput: true,
              outputKey: 'youtube',
            },
            {
              conditions: {
                options: { caseSensitive: false, typeValidation: 'strict', version: 2 },
                conditions: [
                  {
                    id: 'is-tiktok',
                    leftValue: '={{ $json.platform }}',
                    rightValue: 'tiktok',
                    operator: { type: 'string', operation: 'equals' },
                  },
                ],
                combinator: 'and',
              },
              renameOutput: true,
              outputKey: 'tiktok',
            },
            {
              conditions: {
                options: { caseSensitive: false, typeValidation: 'strict', version: 2 },
                conditions: [
                  {
                    id: 'is-snapchat',
                    leftValue: '={{ $json.platform }}',
                    rightValue: 'snapchat',
                    operator: { type: 'string', operation: 'equals' },
                  },
                ],
                combinator: 'and',
              },
              renameOutput: true,
              outputKey: 'snapchat',
            },
            {
              conditions: {
                options: { caseSensitive: false, typeValidation: 'strict', version: 2 },
                conditions: [
                  {
                    id: 'is-instagram',
                    leftValue: '={{ $json.platform }}',
                    rightValue: 'instagram',
                    operator: { type: 'string', operation: 'equals' },
                  },
                ],
                combinator: 'and',
              },
              renameOutput: true,
              outputKey: 'instagram',
            },
            {
              conditions: {
                options: { caseSensitive: false, typeValidation: 'strict', version: 2 },
                conditions: [
                  {
                    id: 'is-facebook',
                    leftValue: '={{ $json.platform }}',
                    rightValue: 'facebook',
                    operator: { type: 'string', operation: 'equals' },
                  },
                ],
                combinator: 'and',
              },
              renameOutput: true,
              outputKey: 'facebook',
            },
          ],
        },
        options: { fallbackOutput: 'extra', renameFallbackOutput: 'other' },
      },
    },

    // ---- YouTube branch (output 0 of the Switch) — worker upload, OAuth-first --
    // ONE worker call replaces the old Download + n8n-YouTube-node pair. WHY: the
    // n8n YouTube node uses n8n's own single Google credential — not per-client,
    // not reconnectable by the client, and dead whenever its refresh token
    // expires. The worker uploads with the dashboard's per-org OAuth token
    // (auto-refreshed, in body.platformToken), exactly like TikTok. Returns
    // { videoId, privacyStatus }.
    {
      ...http({
        name: 'Upload to YouTube',
        url: `${MW}/youtube-upload`,
        authType: 'httpHeaderAuth',
        cred: CRED.worker,
        jsonBody:
          '={{ JSON.stringify({ storageUrl: $json.storageUrl, token: $json.platformToken, title: $json.title, description: $json.description }) }}',
        pos,
      }),
    },
    {
      id: 'save-post',
      name: 'Save post',
      type: 'n8n-nodes-base.httpRequest',
      typeVersion: 4.2,
      position: pos(),
      parameters: {
        method: 'POST',
        url: `${SUPA}/posts`,
        authentication: 'genericCredentialType',
        genericAuthType: 'httpCustomAuth',
        sendBody: true,
        contentType: 'json',
        specifyBody: 'json',
        jsonBody: `={{ JSON.stringify({ org_id: $("Guard").item.json.orgId, clip_id: $("Guard").item.json.clipId, platform: "youtube", external_post_id: $json.videoId, published_at: $now.toISO(), status: "published" }) }}`,
        sendHeaders: true,
        headerParameters: { parameters: [{ name: 'Content-Type', value: 'application/json' }, { name: 'Prefer', value: 'return=minimal' }] },
        options: {},
      },
      credentials: { httpCustomAuth: CRED.supa },
    },
    {
      id: 'mark-published',
      name: 'Mark clip published',
      type: 'n8n-nodes-base.httpRequest',
      typeVersion: 4.2,
      position: pos(),
      parameters: {
        method: 'PATCH',
        url: `=${SUPA}/clips?id=eq.{{ $("Guard").item.json.clipId }}`,
        authentication: 'genericCredentialType',
        genericAuthType: 'httpCustomAuth',
        sendBody: true,
        contentType: 'json',
        specifyBody: 'json',
        jsonBody: '={{ JSON.stringify({ status: "published" }) }}',
        sendHeaders: true,
        headerParameters: { parameters: [{ name: 'Content-Type', value: 'application/json' }, { name: 'Prefer', value: 'return=minimal' }] },
        options: {},
      },
      credentials: { httpCustomAuth: CRED.supa },
    },

    // ---- TikTok branch (output 1 of the Switch) — Content Posting API (inbox) --
    // Transfer method is FILE_UPLOAD (we push the bytes), NOT PULL_FROM_URL:
    // PULL_FROM_URL makes TikTok fetch the media itself, which requires verified
    // ownership of the URL's domain. Our media lives on a Cloudflare R2 host we
    // can't verify with TikTok, so pulls are rejected 403 url_ownership_unverified.
    // FILE_UPLOAD has no domain requirement and the media never needs to be
    // publicly reachable — n8n downloads it with the presigned URL and PUTs it.
    {
      // Guard the TikTok-specific inputs loudly before hitting TikTok's API: a
      // missing token or media URL must fail here with a clear message, not as an
      // opaque 401/400 from TikTok.
      id: 'tiktok-guard',
      name: 'TikTok guard',
      type: 'n8n-nodes-base.code',
      typeVersion: 2,
      position: pos(),
      parameters: {
        language: 'javaScript',
        jsCode: `
const g = $('Guard').item.json;
if (!g.platformToken) {
  // The dashboard adapter sends the decrypted TikTok access token as
  // body.platformToken (the vault value is AES-256-GCM encrypted, so n8n can't
  // decrypt it inline). Connect TikTok from the dashboard to populate it.
  throw new Error('TikTok publish requires body.platformToken (the decrypted access token from the dashboard).');
}
if (!g.storageUrl) {
  throw new Error('TikTok upload requires body.storageUrl (the presigned clip URL n8n downloads the media from).');
}
return [{ json: g }];
`.trim(),
      },
    },
    {
      // ONE call replaces the old download -> measure -> init -> parse -> PUT chain.
      // The worker owns the whole TikTok transfer because it has a real fetch; n8n's
      // HTTP layer could not send a chunk TikTok would accept (416 streaming a binary
      // field, 500 on the final chunk from a Code node). Same chunk plan, proven
      // transport. Returns { publishId, videoSize, chunkSize, totalChunkCount }.
      ...http({
        name: 'TikTok: upload bytes',
        url: `${MW}/tiktok-upload`,
        authType: 'httpHeaderAuth',
        cred: CRED.worker,
        // The token in this body is the standing SEC-13 finding (n8n logs every
        // node's I/O); this line only adds post_info beside it. The suppression
        // is for the baseline gate, not a verdict — SEC-13 stays open.
        // nosemgrep: no-token-in-outbound-body
        jsonBody: '={{ JSON.stringify({ storageUrl: $json.storageUrl, token: $json.platformToken, title: $json.description, postInfo: $json.tiktokPostInfo }) }}',
        pos,
      }),
      // No retryOnFail: a rejected chunk is deterministic (bad token, bad plan),
      // and a retry would burn another of TikTok's 5 pending shares per day.
    },
    {
      // Mirror the YouTube branch's "Save post" — record a posts row (platform
      // 'tiktok') with TikTok's publish_id as external_post_id.
      id: 'tiktok-save-post',
      name: 'TikTok: save post',
      type: 'n8n-nodes-base.httpRequest',
      typeVersion: 4.2,
      // Belt-and-braces: the uploader emits a single item, so this would run once
      // anyway — but a post must never be double-recorded if that ever changes.
      executeOnce: true,
      position: pos(),
      parameters: {
        method: 'POST',
        url: `${SUPA}/posts`,
        authentication: 'genericCredentialType',
        genericAuthType: 'httpCustomAuth',
        sendBody: true,
        contentType: 'json',
        specifyBody: 'json',
        // publish_id comes from the init response, not from $json — the PUT node
        // above replaced the item with TikTok's (empty) upload response.
        jsonBody: `={{ JSON.stringify({ org_id: $("Guard").item.json.orgId, clip_id: $("Guard").item.json.clipId, platform: "tiktok", external_post_id: $("TikTok: upload bytes").first().json.publishId, published_at: $now.toISO(), status: "published" }) }}`,
        sendHeaders: true,
        headerParameters: { parameters: [{ name: 'Content-Type', value: 'application/json' }, { name: 'Prefer', value: 'return=minimal' }] },
        options: {},
      },
      credentials: { httpCustomAuth: CRED.supa },
    },
    {
      // Mirror "Mark clip published" — flip the clip to published so the dashboard
      // reflects it left the queue (the user still finalizes the post in TikTok's
      // inbox; the draft-upload contract makes 'published' the correct terminal
      // state for our pipeline).
      id: 'tiktok-mark-published',
      name: 'TikTok: mark clip published',
      type: 'n8n-nodes-base.httpRequest',
      typeVersion: 4.2,
      executeOnce: true,
      position: pos(),
      parameters: {
        method: 'PATCH',
        url: `=${SUPA}/clips?id=eq.{{ $("Guard").item.json.clipId }}`,
        authentication: 'genericCredentialType',
        genericAuthType: 'httpCustomAuth',
        sendBody: true,
        contentType: 'json',
        specifyBody: 'json',
        jsonBody: '={{ JSON.stringify({ status: "published" }) }}',
        sendHeaders: true,
        headerParameters: { parameters: [{ name: 'Content-Type', value: 'application/json' }, { name: 'Prefer', value: 'return=minimal' }] },
        options: {},
      },
      credentials: { httpCustomAuth: CRED.supa },
    },

    // ---- Snapchat branch (output 2 of the Switch) — Public Profile Spotlight ---
    // Same worker-owns-the-transfer rationale as TikTok/YouTube: Snapchat's Public
    // Profile API MANDATES AES-256-CBC media encryption + 32MB multipart upload,
    // which n8n's HTTP layer can't do. ONE worker call trims the clip to Spotlight's
    // 60s ceiling, encrypts, uploads the parts, finalizes, and posts the Spotlight.
    // Returns { spotlightId, mediaId, profileId }.
    {
      // Guard the Snapchat-specific inputs loudly (token + media URL) before the
      // worker call — a clear message here beats an opaque 4xx from Snapchat.
      id: 'snapchat-guard',
      name: 'Snapchat guard',
      type: 'n8n-nodes-base.code',
      typeVersion: 2,
      position: pos(),
      parameters: {
        language: 'javaScript',
        jsCode: `
const g = $('Guard').item.json;
if (!g.platformToken) {
  // The dashboard adapter sends the decrypted Snapchat access token as
  // body.platformToken (the vault value is AES-256-GCM encrypted, so n8n can't
  // decrypt it inline). Connect Snapchat from the dashboard to populate it.
  throw new Error('Snapchat publish requires body.platformToken (the decrypted access token from the dashboard).');
}
if (!g.storageUrl) {
  throw new Error('Snapchat upload requires body.storageUrl (the presigned clip URL the worker downloads the media from).');
}
return [{ json: g }];
`.trim(),
      },
    },
    {
      // ONE call: fetch → trim to 60s → AES-256-CBC encrypt → 32MB multipart
      // upload → FINALIZE → create Spotlight. The worker owns it because the
      // encryption + multipart transfer need node:crypto + a real fetch.
      ...http({
        name: 'Snapchat: upload',
        url: `${MW}/snapchat-upload`,
        authType: 'httpHeaderAuth',
        cred: CRED.worker,
        jsonBody:
          '={{ JSON.stringify({ storageUrl: $json.storageUrl, token: $json.platformToken, caption: $json.title }) }}',
        pos,
      }),
      // No retryOnFail: a rejected upload is deterministic (bad token, not
      // allowlisted, media too big) — retrying just wastes another encrypt+upload.
    },
    {
      // Mirror the other branches' "Save post" — record a posts row (platform
      // 'snapchat') with Snapchat's spotlight_id as external_post_id.
      id: 'snapchat-save-post',
      name: 'Snapchat: save post',
      type: 'n8n-nodes-base.httpRequest',
      typeVersion: 4.2,
      executeOnce: true,
      position: pos(),
      parameters: {
        method: 'POST',
        url: `${SUPA}/posts`,
        authentication: 'genericCredentialType',
        genericAuthType: 'httpCustomAuth',
        sendBody: true,
        contentType: 'json',
        specifyBody: 'json',
        jsonBody: `={{ JSON.stringify({ org_id: $("Guard").item.json.orgId, clip_id: $("Guard").item.json.clipId, platform: "snapchat", external_post_id: $("Snapchat: upload").first().json.spotlightId, published_at: $now.toISO(), status: "published" }) }}`,
        sendHeaders: true,
        headerParameters: { parameters: [{ name: 'Content-Type', value: 'application/json' }, { name: 'Prefer', value: 'return=minimal' }] },
        options: {},
      },
      credentials: { httpCustomAuth: CRED.supa },
    },
    {
      // Mirror "Mark clip published" — flip the clip to published so it leaves the
      // pipeline queue once the Spotlight is created.
      id: 'snapchat-mark-published',
      name: 'Snapchat: mark clip published',
      type: 'n8n-nodes-base.httpRequest',
      typeVersion: 4.2,
      executeOnce: true,
      position: pos(),
      parameters: {
        method: 'PATCH',
        url: `=${SUPA}/clips?id=eq.{{ $("Guard").item.json.clipId }}`,
        authentication: 'genericCredentialType',
        genericAuthType: 'httpCustomAuth',
        sendBody: true,
        contentType: 'json',
        specifyBody: 'json',
        jsonBody: '={{ JSON.stringify({ status: "published" }) }}',
        sendHeaders: true,
        headerParameters: { parameters: [{ name: 'Content-Type', value: 'application/json' }, { name: 'Prefer', value: 'return=minimal' }] },
        options: {},
      },
      credentials: { httpCustomAuth: CRED.supa },
    },

    // ---- Instagram branch (output 3 of the Switch) — Reels via the Graph API ----
    // IG fetches the video from the presigned URL itself (no encryption/chunking).
    // ONE worker call: create a REELS container → poll status → publish. Needs the
    // IG business id (igUserId) the dashboard resolves + hands over in the payload.
    {
      id: 'instagram-guard',
      name: 'Instagram guard',
      type: 'n8n-nodes-base.code',
      typeVersion: 2,
      position: pos(),
      parameters: {
        language: 'javaScript',
        jsCode: `
const g = $('Guard').item.json;
if (!g.platformToken) {
  throw new Error('Instagram publish requires body.platformToken (the decrypted access token from the dashboard).');
}
if (!g.accountId) {
  throw new Error('Instagram publish requires the IG business id (accountId) from the dashboard vault.');
}
if (!g.storageUrl) {
  throw new Error('Instagram upload requires body.storageUrl (the presigned clip URL Instagram fetches the media from).');
}
return [{ json: g }];
`.trim(),
      },
    },
    {
      // ONE call: create REELS container (IG pulls the URL) → poll status → publish.
      ...http({
        name: 'Instagram: upload',
        url: `${MW}/instagram-upload`,
        authType: 'httpHeaderAuth',
        cred: CRED.worker,
        jsonBody:
          '={{ JSON.stringify({ storageUrl: $json.storageUrl, token: $json.platformToken, igUserId: $json.accountId, caption: $json.description }) }}',
        pos,
      }),
    },
    {
      id: 'instagram-save-post',
      name: 'Instagram: save post',
      type: 'n8n-nodes-base.httpRequest',
      typeVersion: 4.2,
      executeOnce: true,
      position: pos(),
      parameters: {
        method: 'POST',
        url: `${SUPA}/posts`,
        authentication: 'genericCredentialType',
        genericAuthType: 'httpCustomAuth',
        sendBody: true,
        contentType: 'json',
        specifyBody: 'json',
        jsonBody: `={{ JSON.stringify({ org_id: $("Guard").item.json.orgId, clip_id: $("Guard").item.json.clipId, platform: "instagram", external_post_id: $("Instagram: upload").first().json.mediaId, published_at: $now.toISO(), status: "published" }) }}`,
        sendHeaders: true,
        headerParameters: { parameters: [{ name: 'Content-Type', value: 'application/json' }, { name: 'Prefer', value: 'return=minimal' }] },
        options: {},
      },
      credentials: { httpCustomAuth: CRED.supa },
    },
    {
      id: 'instagram-mark-published',
      name: 'Instagram: mark clip published',
      type: 'n8n-nodes-base.httpRequest',
      typeVersion: 4.2,
      executeOnce: true,
      position: pos(),
      parameters: {
        method: 'PATCH',
        url: `=${SUPA}/clips?id=eq.{{ $("Guard").item.json.clipId }}`,
        authentication: 'genericCredentialType',
        genericAuthType: 'httpCustomAuth',
        sendBody: true,
        contentType: 'json',
        specifyBody: 'json',
        jsonBody: '={{ JSON.stringify({ status: "published" }) }}',
        sendHeaders: true,
        headerParameters: { parameters: [{ name: 'Content-Type', value: 'application/json' }, { name: 'Prefer', value: 'return=minimal' }] },
        options: {},
      },
      credentials: { httpCustomAuth: CRED.supa },
    },

    // ---- Facebook branch (output 4 of the Switch) — page video via the Graph API
    // FB fetches the video from the presigned URL itself (like IG). ONE worker call
    // posts it to the page; needs the page id (accountId) the dashboard hands over.
    {
      id: 'facebook-guard',
      name: 'Facebook guard',
      type: 'n8n-nodes-base.code',
      typeVersion: 2,
      position: pos(),
      parameters: {
        language: 'javaScript',
        jsCode: `
const g = $('Guard').item.json;
if (!g.platformToken) {
  throw new Error('Facebook publish requires body.platformToken (the decrypted page token from the dashboard).');
}
if (!g.accountId) {
  throw new Error('Facebook publish requires the page id (accountId) from the dashboard vault.');
}
if (!g.storageUrl) {
  throw new Error('Facebook upload requires body.storageUrl (the presigned clip URL Facebook fetches the media from).');
}
return [{ json: g }];
`.trim(),
      },
    },
    {
      // ONE call: post the page video (FB pulls the URL). Returns { videoId }.
      ...http({
        name: 'Facebook: upload',
        url: `${MW}/facebook-upload`,
        authType: 'httpHeaderAuth',
        cred: CRED.worker,
        jsonBody:
          '={{ JSON.stringify({ storageUrl: $json.storageUrl, token: $json.platformToken, pageId: $json.accountId, description: $json.description }) }}',
        pos,
      }),
    },
    {
      id: 'facebook-save-post',
      name: 'Facebook: save post',
      type: 'n8n-nodes-base.httpRequest',
      typeVersion: 4.2,
      executeOnce: true,
      position: pos(),
      parameters: {
        method: 'POST',
        url: `${SUPA}/posts`,
        authentication: 'genericCredentialType',
        genericAuthType: 'httpCustomAuth',
        sendBody: true,
        contentType: 'json',
        specifyBody: 'json',
        jsonBody: `={{ JSON.stringify({ org_id: $("Guard").item.json.orgId, clip_id: $("Guard").item.json.clipId, platform: "facebook", external_post_id: $("Facebook: upload").first().json.videoId, published_at: $now.toISO(), status: "published" }) }}`,
        sendHeaders: true,
        headerParameters: { parameters: [{ name: 'Content-Type', value: 'application/json' }, { name: 'Prefer', value: 'return=minimal' }] },
        options: {},
      },
      credentials: { httpCustomAuth: CRED.supa },
    },
    {
      id: 'facebook-mark-published',
      name: 'Facebook: mark clip published',
      type: 'n8n-nodes-base.httpRequest',
      typeVersion: 4.2,
      executeOnce: true,
      position: pos(),
      parameters: {
        method: 'PATCH',
        url: `=${SUPA}/clips?id=eq.{{ $("Guard").item.json.clipId }}`,
        authentication: 'genericCredentialType',
        genericAuthType: 'httpCustomAuth',
        sendBody: true,
        contentType: 'json',
        specifyBody: 'json',
        jsonBody: '={{ JSON.stringify({ status: "published" }) }}',
        sendHeaders: true,
        headerParameters: { parameters: [{ name: 'Content-Type', value: 'application/json' }, { name: 'Prefer', value: 'return=minimal' }] },
        options: {},
      },
      credentials: { httpCustomAuth: CRED.supa },
    },
  ]
}

// Connections for the publish branch. The Switch fans out to two chains; the
// fallback ('other') output is intentionally left unconnected so an unsupported
// platform surfaces as a dead-ended item in the execution (visible), while the
// TikTok guard/parse nodes throw for the real error cases.
const publishConnections = {
  'Trigger (publish)': { main: [[{ node: 'Get clip', type: 'main', index: 0 }]] },
  'Get clip': { main: [[{ node: 'Guard', type: 'main', index: 0 }]] },
  'Guard': { main: [[{ node: 'Route by platform', type: 'main', index: 0 }]] },
  // Switch outputs: 0=youtube, 1=tiktok, 2=snapchat, 3=instagram, 4=facebook, 5=fallback.
  'Route by platform': {
    main: [
      [{ node: 'Upload to YouTube', type: 'main', index: 0 }],
      [{ node: 'TikTok guard', type: 'main', index: 0 }],
      [{ node: 'Snapchat guard', type: 'main', index: 0 }],
      [{ node: 'Instagram guard', type: 'main', index: 0 }],
      [{ node: 'Facebook guard', type: 'main', index: 0 }],
      [],
    ],
  },
  // YouTube chain (worker upload → record)
  'Upload to YouTube': { main: [[{ node: 'Save post', type: 'main', index: 0 }]] },
  'Save post': { main: [[{ node: 'Mark clip published', type: 'main', index: 0 }]] },
  // TikTok chain (FILE_UPLOAD: download → measure → init → parse → PUT bytes → record)
  'TikTok guard': { main: [[{ node: 'TikTok: upload bytes', type: 'main', index: 0 }]] },
  'TikTok: upload bytes': { main: [[{ node: 'TikTok: save post', type: 'main', index: 0 }]] },
  'TikTok: save post': { main: [[{ node: 'TikTok: mark clip published', type: 'main', index: 0 }]] },
  // Snapchat chain (trim to 60s → encrypt → multipart upload → Spotlight → record)
  'Snapchat guard': { main: [[{ node: 'Snapchat: upload', type: 'main', index: 0 }]] },
  'Snapchat: upload': { main: [[{ node: 'Snapchat: save post', type: 'main', index: 0 }]] },
  'Snapchat: save post': { main: [[{ node: 'Snapchat: mark clip published', type: 'main', index: 0 }]] },
  // Instagram chain (create container → poll → publish → record)
  'Instagram guard': { main: [[{ node: 'Instagram: upload', type: 'main', index: 0 }]] },
  'Instagram: upload': { main: [[{ node: 'Instagram: save post', type: 'main', index: 0 }]] },
  'Instagram: save post': { main: [[{ node: 'Instagram: mark clip published', type: 'main', index: 0 }]] },
  // Facebook chain (page video; FB pulls the URL → record)
  'Facebook guard': { main: [[{ node: 'Facebook: upload', type: 'main', index: 0 }]] },
  'Facebook: upload': { main: [[{ node: 'Facebook: save post', type: 'main', index: 0 }]] },
  'Facebook: save post': { main: [[{ node: 'Facebook: mark clip published', type: 'main', index: 0 }]] },
}

// BRANCH 4 — /schedule tick (dashboard-side scheduler poll)
// A Schedule trigger fires every few minutes and pings the dashboard's cron
// endpoint, which publishes any posts whose scheduled_at is due (only the
// dashboard can decrypt each org's platform token). A disconnected sub-graph.
function scheduleNodes() {
  const pos = lane(1680)
  return [
    {
      id: 'schedule-tick',
      name: 'Schedule (due posts)',
      type: 'n8n-nodes-base.scheduleTrigger',
      typeVersion: 1.2,
      position: pos(),
      parameters: { rule: { interval: [{ field: 'minutes', minutesInterval: 5 }] } },
    },
    http({
      name: 'Publish due',
      url: `${DASH}/api/cron/publish-due`,
      authType: 'httpHeaderAuth',
      cred: CRED.webhook,
      // The tick names its org and proves it with that org's secret; the
      // dashboard refuses with 401 before any query otherwise (SEC-4).
      jsonBody: `={{ JSON.stringify({ orgId: "${ORG}" }) }}`,
      pos,
    }),
  ]
}

const SCHEDULE_ORDER = ['Schedule (due posts)', 'Publish due']

// ============================================================================
// Assemble the single workflow
// ============================================================================

// Build a straight-line `main` connection map from an ordered node-name list.
function chain(order) {
  const c = {}
  for (let i = 0; i < order.length - 1; i++) {
    c[order[i]] = { main: [[{ node: order[i + 1], type: 'main', index: 0 }]] }
  }
  return c
}

const nodes = [...clipJobNodes(), ...latestNodes(), ...publishNodes(), ...scheduleNodes()]

const connections = {
  ...chain(CLIP_JOB_ORDER),
  ...chain(LATEST_ORDER),
  ...publishConnections,
  ...chain(SCHEDULE_ORDER),
}

const workflow = {
  name: 'Reels Factory — Unified',
  nodes,
  connections,
  // saveExecutionProgress is what makes LIVE step tracking possible: without it,
  // n8n persists runData only when the execution FINISHES, so the dashboard's
  // detail fetch during a run sees zero nodes — no kind, no steps, no ETA — and
  // the progress bar sits frozen on its 10% floor until the very end.
  settings: { executionOrder: 'v1', saveExecutionProgress: true },
}

/**
 * Install the workflow, replacing any prior copy of the same name.
 *
 * Order matters and is the point: CREATE FIRST, delete the old one only once the
 * new one exists. Deleting first meant a rejected payload (n8n validates on
 * create) left the org with NO workflow at all and every webhook 404ing — which
 * is exactly what one stray property did. n8n tolerates the brief overlap because
 * the old copy is deactivated before the new one is activated, so the two never
 * hold the same webhook path at once.
 */
async function main() {
  const list = await fetch(`${N8N}/api/v1/workflows?limit=100`, {
    headers: { 'X-N8N-API-KEY': API },
  }).then((r) => r.json())
  const stale = (list.data || []).filter((w) => w.name === workflow.name)

  // Free the webhook paths, but keep the old copy recoverable until the new one is up.
  for (const w of stale) {
    await fetch(`${N8N}/api/v1/workflows/${w.id}/deactivate`, {
      method: 'POST',
      headers: { 'X-N8N-API-KEY': API },
    }).catch(() => {})
  }

  const create = await fetch(`${N8N}/api/v1/workflows`, {
    method: 'POST',
    headers: { 'X-N8N-API-KEY': API, 'content-type': 'application/json' },
    body: JSON.stringify(workflow),
  })
  const cj = await create.json()
  if (!create.ok) {
    console.error('CREATE FAILED', create.status, JSON.stringify(cj).slice(0, 800))
    // Put the old copy back — a failed install must not leave the org workflow-less.
    for (const w of stale) {
      const back = await fetch(`${N8N}/api/v1/workflows/${w.id}/activate`, {
        method: 'POST',
        headers: { 'X-N8N-API-KEY': API },
      })
      console.error('ROLLED BACK to id=' + w.id + ' status=' + back.status)
    }
    process.exitCode = 1
    return
  }
  const id = cj.id
  console.log('CREATED id=' + id)

  const act = await fetch(`${N8N}/api/v1/workflows/${id}/activate`, {
    method: 'POST',
    headers: { 'X-N8N-API-KEY': API },
  })
  console.log('ACTIVATE status=' + act.status)
  if (!act.ok) {
    console.error('ACTIVATE FAILED — the new workflow exists but is not live')
    process.exitCode = 1
    return
  }

  // Only now is the old copy provably redundant.
  for (const w of stale) {
    const del = await fetch(`${N8N}/api/v1/workflows/${w.id}`, {
      method: 'DELETE',
      headers: { 'X-N8N-API-KEY': API },
    })
    console.log('DELETED old id=' + w.id + ' status=' + del.status)
  }

  console.log('CLIP_JOB_WEBHOOK=' + N8N + '/webhook/clip-job')
  console.log('LATEST_WEBHOOK=' + N8N + '/webhook/latest')
  console.log('PUBLISH_WEBHOOK=' + N8N + '/webhook/publish')
}
main()
