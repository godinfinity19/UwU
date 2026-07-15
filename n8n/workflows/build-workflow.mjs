// Builds + installs the "YouTube → Reels (draft)" workflow via the n8n API.
// Secure: all external tools run through our media-worker; secrets live in n8n creds.
const N8N = 'https://n8n.srv1818288.hstgr.cloud'
const API = process.env.N8N_API_KEY
const ORG = '00000000-0000-0000-0000-000000000001'
const SUPA = 'https://tzdrfyzlnicpwawgdtxv.supabase.co/rest/v1'
const MW = 'http://rf-media-worker:8080'
// gemini-2.5-flash was retired for new users (404). gemini-flash-latest is an
// alias that always points to the current stable free flash model — future-proof.
const GEMINI = 'https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-latest:generateContent'

const CRED = {
  worker: { id: 'GcSCWEKaNHBNCpew', name: 'RF media-worker' }, // httpHeaderAuth
  gemini: { id: 'uWjDpgJwwaNaqLXV', name: 'RF Gemini' }, // httpQueryAuth
  supa: { id: 'z4lsCKzUHC8cEwDU', name: 'RF Supabase' }, // httpCustomAuth
  webhook: { id: 'kk9WK6VSNKkUsp1y', name: 'RF Webhook' }, // httpHeaderAuth (x-rf-secret)
}

let X = 0
const pos = () => [((X++) * 260) + 200, 300]

function http({ name, url, method = 'POST', authType, cred, jsonBody, headers = [], sendBody = true }) {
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

function code({ name, jsCode }) {
  return {
    id: name.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
    name,
    type: 'n8n-nodes-base.code',
    typeVersion: 2,
    position: pos(),
    parameters: { language: 'javaScript', jsCode },
  }
}

const SUPA_HEADERS = [
  { name: 'Content-Type', value: 'application/json' },
]

// Force Gemini to return a complete, well-formed JSON array (no truncation, no
// markdown fences). thinkingBudget:0 keeps the whole token budget for output;
// maxOutputTokens gives ample room so the array is never cut off mid-object.
const GEN_CONFIG = {
  responseMimeType: 'application/json',
  temperature: 0.4,
  maxOutputTokens: 2048,
  thinkingConfig: { thinkingBudget: 0 },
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

// Dedup gate: stop the pipeline (no new drafts) if this video was already
// processed. "Dedup: find" (alwaysOutputData) hands us either the existing row
// or an empty placeholder; we normalize across n8n's array-splitting behavior.
const dedupGateCode = `
const dl = $('Download').first().json;
// Landscape-only rule: Reels are cut from WIDE videos. Reject a vertical source
// (a Short) loudly instead of producing bad clips.
const w = Number(dl.width) || 0, h = Number(dl.height) || 0;
if (w && h && h > w) {
  throw new Error('Source is vertical (' + w + 'x' + h + ') — Reels are cut from landscape videos only.');
}
let exists = false;
for (const it of $input.all()) {
  const j = it.json;
  if (Array.isArray(j)) { if (j.length > 0) exists = true; }
  else if (j && j.id) { exists = true; }
}
if (exists) return []; // intentional, visible skip — already processed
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

const nodes = [
  {
    id: 'webhook',
    name: 'Webhook',
    type: 'n8n-nodes-base.webhook',
    typeVersion: 2,
    position: pos(),
    parameters: {
      httpMethod: 'POST',
      path: 'clip-job',
      responseMode: 'onReceived',
      authentication: 'headerAuth', // requires the x-rf-secret header (RF Webhook cred)
      options: {},
    },
    credentials: { httpHeaderAuth: CRED.webhook },
    webhookId: 'rf-clip-job',
  },
  {
    // Downloads can hit transient YouTube/network hiccups — retry a few times.
    ...http({
      name: 'Download',
      url: `${MW}/download`,
      authType: 'httpHeaderAuth',
      cred: CRED.worker,
      jsonBody: '={{ JSON.stringify({ url: $json.body.url }) }}',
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
    }),
    alwaysOutputData: true,
  },
  code({ name: 'Dedup: gate', jsCode: dedupGateCode }),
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
  }),
  code({ name: 'Build prompt', jsCode: buildPromptCode }),
  {
    // Gemini returns transient 503s under load — retry with backoff instead of
    // failing the whole video.
    ...http({
      name: 'AI: pick moments',
      url: GEMINI,
      authType: 'httpQueryAuth',
      cred: CRED.gemini,
      jsonBody: '={{ JSON.stringify($json.geminiBody) }}',
    }),
    retryOnFail: true,
    maxTries: 4,
    waitBetweenTries: 8000,
  },
  code({ name: 'Parse moments', jsCode: parseCode }),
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
    }),
    onError: 'continueRegularOutput',
  },
  code({ name: 'Keep good clips', jsCode: keepGoodClipsCode }),
  http({
    name: 'Save draft clip',
    url: `${SUPA}/clips`,
    authType: 'httpCustomAuth',
    cred: CRED.supa,
    headers: [...SUPA_HEADERS, { name: 'Prefer', value: 'return=representation' }],
    jsonBody: `={{ JSON.stringify({ org_id: "${ORG}", source_video_id: $json.svId, title: ($json.title + ' — مقطع ' + ($json.index + 1)), start_s: $json.start, end_s: $json.end, duration_s: $json.duration, caption: $json.caption, virality_score: $json.score, vertical_path: $json.path, storage_path: $json.storage_path, thumb_storage_path: $json.thumb_storage_path, status: "draft" }) }}`,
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
  }),
]

const order = ['Webhook', 'Download', 'Dedup: find', 'Dedup: gate', 'Save source video', 'Build prompt', 'AI: pick moments', 'Parse moments', 'Clip', 'Keep good clips', 'Save draft clip', 'Mark source done']
const connections = {}
for (let i = 0; i < order.length - 1; i++) {
  connections[order[i]] = { main: [[{ node: order[i + 1], type: 'main', index: 0 }]] }
}

const workflow = { name: 'YouTube → Reels (draft)', nodes, connections, settings: { executionOrder: 'v1' } }

async function main() {
  // Idempotent: remove any prior copy with the same name so the webhook path
  // (clip-job) never collides with a stale active workflow.
  const list = await fetch(`${N8N}/api/v1/workflows?limit=100`, {
    headers: { 'X-N8N-API-KEY': API },
  }).then((r) => r.json())
  for (const w of list.data || []) {
    if (w.name === workflow.name) {
      await fetch(`${N8N}/api/v1/workflows/${w.id}/deactivate`, {
        method: 'POST',
        headers: { 'X-N8N-API-KEY': API },
      }).catch(() => {})
      const del = await fetch(`${N8N}/api/v1/workflows/${w.id}`, {
        method: 'DELETE',
        headers: { 'X-N8N-API-KEY': API },
      })
      console.log('DELETED old id=' + w.id + ' status=' + del.status)
    }
  }
  const create = await fetch(`${N8N}/api/v1/workflows`, {
    method: 'POST',
    headers: { 'X-N8N-API-KEY': API, 'content-type': 'application/json' },
    body: JSON.stringify(workflow),
  })
  const cj = await create.json()
  if (!create.ok) {
    console.log('CREATE FAILED', create.status, JSON.stringify(cj).slice(0, 600))
    return
  }
  const id = cj.id
  console.log('CREATED id=' + id)
  const act = await fetch(`${N8N}/api/v1/workflows/${id}/activate`, {
    method: 'POST',
    headers: { 'X-N8N-API-KEY': API },
  })
  console.log('ACTIVATE status=' + act.status)
  console.log('WEBHOOK=' + N8N + '/webhook/clip-job')
}
main()
