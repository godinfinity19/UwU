// Installs "YouTube: latest → clip-job" — resolves the newest LANDSCAPE video
// from the channel and dispatches it to the proven clip-job pipeline (which
// dedups, so re-runs are safe). Manual webhook trigger now; a Schedule node can
// be added later for full automation.
const N8N = 'https://n8n.srv1818288.hstgr.cloud'
const API = process.env.N8N_API_KEY
const YT = 'https://www.googleapis.com/youtube/v3'

// Owner's channel (fardous nashaat). Uploads playlist = UC.. -> UU..
const CHANNEL_ID = 'UCMb8D-kvUJQz8wT3yEeWHjg'
const UPLOADS = 'UU' + CHANNEL_ID.slice(2)
const MIN_DURATION_S = 300 // >= 5 min: excludes Shorts + guarantees material for 3 clips

const CRED = {
  ytData: { id: '4JJ2PSBKy9RL4aSO', name: 'RF YouTube Data' }, // httpQueryAuth (?key=)
  webhook: { id: 'kk9WK6VSNKkUsp1y', name: 'RF Webhook' }, // httpHeaderAuth (x-rf-secret)
}

let X = 0
const pos = () => [X++ * 280 + 200, 300]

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

const nodes = [
  {
    id: 'trigger',
    name: 'Trigger',
    type: 'n8n-nodes-base.webhook',
    typeVersion: 2,
    position: pos(),
    parameters: { httpMethod: 'POST', path: 'latest', responseMode: 'onReceived', authentication: 'headerAuth', options: {} },
    credentials: { httpHeaderAuth: CRED.webhook },
    webhookId: 'rf-latest',
  },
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

const order = ['Trigger', 'List uploads', 'Get durations', 'Pick latest landscape', 'Dispatch to pipeline']
const connections = {}
for (let i = 0; i < order.length - 1; i++) {
  connections[order[i]] = { main: [[{ node: order[i + 1], type: 'main', index: 0 }]] }
}

const workflow = { name: 'YouTube: latest → clip-job', nodes, connections, settings: { executionOrder: 'v1' } }

async function main() {
  const list = await fetch(`${N8N}/api/v1/workflows?limit=100`, { headers: { 'X-N8N-API-KEY': API } }).then((r) => r.json())
  for (const w of list.data || []) {
    if (w.name === workflow.name) {
      await fetch(`${N8N}/api/v1/workflows/${w.id}/deactivate`, { method: 'POST', headers: { 'X-N8N-API-KEY': API } }).catch(() => {})
      const del = await fetch(`${N8N}/api/v1/workflows/${w.id}`, { method: 'DELETE', headers: { 'X-N8N-API-KEY': API } })
      console.log('DELETED old id=' + w.id + ' status=' + del.status)
    }
  }
  const create = await fetch(`${N8N}/api/v1/workflows`, {
    method: 'POST',
    headers: { 'X-N8N-API-KEY': API, 'content-type': 'application/json' },
    body: JSON.stringify(workflow),
  })
  const cj = await create.json()
  if (!create.ok) { console.log('CREATE FAILED', create.status, JSON.stringify(cj).slice(0, 600)); return }
  console.log('CREATED id=' + cj.id)
  const act = await fetch(`${N8N}/api/v1/workflows/${cj.id}/activate`, { method: 'POST', headers: { 'X-N8N-API-KEY': API } })
  console.log('ACTIVATE status=' + act.status)
  console.log('RESOLVER_WEBHOOK=' + N8N + '/webhook/latest')
}
main()
