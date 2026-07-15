// Installs "YouTube: publish clip" — fetches an approved clip from Supabase
// Storage and uploads it to the channel as a private Short via the YouTube node,
// then records it in `posts` and flips the clip to status=published.
const N8N = 'https://n8n.srv1818288.hstgr.cloud'
const API = process.env.N8N_API_KEY
const ORG = '00000000-0000-0000-0000-000000000001'
const SUPA = 'https://tzdrfyzlnicpwawgdtxv.supabase.co/rest/v1'
const STORAGE = 'https://tzdrfyzlnicpwawgdtxv.supabase.co/storage/v1'

const CRED = {
  supa: { id: 'z4lsCKzUHC8cEwDU', name: 'RF Supabase' }, // httpCustomAuth (apikey + Bearer)
  webhook: { id: 'kk9WK6VSNKkUsp1y', name: 'RF Webhook' }, // httpHeaderAuth (x-rf-secret)
  youtube: { id: 'vupSvxYHjJOFVbzX', name: 'RF YouTube Publish' }, // youTubeOAuth2Api
}

let X = 0
const pos = () => [X++ * 260 + 200, 300]

const guardCode = `
const c = $json;
if (!c || !c.id) throw new Error('clip not found for the given clipId');
if (!c.storage_path) throw new Error('clip has no storage_path (media not uploaded yet)');
const caption = String(c.caption || '').trim();
const title = (caption.slice(0, 90) || c.title || 'Reel').replace(/\\s+/g, ' ').trim();
const description = (caption + '\\n\\n#Shorts').trim();
return [{ json: { clipId: c.id, orgId: c.org_id, storage_path: c.storage_path, title, description } }];
`.trim()

const nodes = [
  {
    id: 'trigger',
    name: 'Trigger',
    type: 'n8n-nodes-base.webhook',
    typeVersion: 2,
    position: pos(),
    parameters: { httpMethod: 'POST', path: 'publish', responseMode: 'onReceived', authentication: 'headerAuth', options: {} },
    credentials: { httpHeaderAuth: CRED.webhook },
    webhookId: 'rf-publish',
  },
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
    id: 'download',
    name: 'Download clip',
    type: 'n8n-nodes-base.httpRequest',
    typeVersion: 4.2,
    position: pos(),
    parameters: {
      method: 'GET',
      url: `=${STORAGE}/object/clips/{{ $json.storage_path }}`,
      authentication: 'genericCredentialType',
      genericAuthType: 'httpCustomAuth',
      options: { response: { response: { responseFormat: 'file', outputPropertyName: 'data' } } },
    },
    credentials: { httpCustomAuth: CRED.supa },
  },
  {
    id: 'upload',
    name: 'Upload to YouTube',
    type: 'n8n-nodes-base.youTube',
    typeVersion: 1,
    position: pos(),
    parameters: {
      resource: 'video',
      operation: 'upload',
      title: '={{ $("Guard").item.json.title }}',
      categoryId: '22',
      regionCode: 'US',
      binaryProperty: 'data',
      options: {
        description: '={{ $("Guard").item.json.description }}',
        privacyStatus: 'private',
        tags: 'shorts',
      },
    },
    credentials: { youTubeOAuth2Api: CRED.youtube },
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
      jsonBody: `={{ JSON.stringify({ org_id: $("Guard").item.json.orgId, clip_id: $("Guard").item.json.clipId, platform: "youtube", external_post_id: ($json.uploadId || $json.id), published_at: $now.toISO(), status: "published" }) }}`,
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
]

const order = ['Trigger', 'Get clip', 'Guard', 'Download clip', 'Upload to YouTube', 'Save post', 'Mark clip published']
const connections = {}
for (let i = 0; i < order.length - 1; i++) {
  connections[order[i]] = { main: [[{ node: order[i + 1], type: 'main', index: 0 }]] }
}

const workflow = { name: 'YouTube: publish clip', nodes, connections, settings: { executionOrder: 'v1' } }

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
  if (!create.ok) { console.log('CREATE FAILED', create.status, JSON.stringify(cj).slice(0, 800)); return }
  console.log('CREATED id=' + cj.id)
  const act = await fetch(`${N8N}/api/v1/workflows/${cj.id}/activate`, { method: 'POST', headers: { 'X-N8N-API-KEY': API } })
  console.log('ACTIVATE status=' + act.status)
  console.log('PUBLISH_WEBHOOK=' + N8N + '/webhook/publish')
}
main()
