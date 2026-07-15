const N8N = 'https://n8n.srv1818288.hstgr.cloud'
const API = process.env.N8N_API_KEY

async function createCred(name, type, data) {
  const r = await fetch(`${N8N}/api/v1/credentials`, {
    method: 'POST',
    headers: { 'X-N8N-API-KEY': API, 'content-type': 'application/json' },
    body: JSON.stringify({ name, type, data }),
  })
  const j = await r.json().catch(() => ({}))
  return { name, type, status: r.status, id: j.id ?? null, error: j.message ?? null }
}

const out = []
out.push(await createCred('RF media-worker', 'httpHeaderAuth', {
  name: 'x-worker-secret',
  value: process.env.WORKER_SECRET,
}))
out.push(await createCred('RF Gemini', 'httpQueryAuth', {
  name: 'key',
  value: process.env.GEMINI_KEY,
}))
out.push(await createCred('RF Supabase', 'httpCustomAuth', {
  json: JSON.stringify({
    headers: {
      apikey: process.env.SB_SECRET,
      Authorization: `Bearer ${process.env.SB_SECRET}`,
    },
  }),
}))

console.log(JSON.stringify(out, null, 2))
