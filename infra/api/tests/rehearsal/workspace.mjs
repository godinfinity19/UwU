// What a customer keeps in the product: an engine, the clips workflow installed on it, and a run of that workflow.
import { randomUUID } from 'node:crypto'

import { database, makePerson, signIn } from './people.mjs'
import { press } from './product.mjs'
import { ENGINE } from './scene.mjs'

const VIDEO = 'dQw4w9WgXcQ'

/** The connect dialog, filled in and sent. */
export function connectEngine(address, cookie) {
  const form = { engine: 'n8n', label: 'A rehearsal', base_url: address, api_key: 'a key made up for a rehearsal' }
  return press('ovh', { action: 'connectEngine', page: '/engines', cookie, form })
}

export const enginesOf = (org) => database(`/rest/v1/engine_connections?org_id=eq.${org}&select=id,status,last_error`)

/** An install of the clips workflow on a connection, with a sample to start from, and a run of it that made its clips. */
export async function makeRun(org, connection) {
  const sample = { videoId: VIDEO, accountId: randomUUID(), fileName: 'a rehearsal.mp4', fileSizeBytes: 1000, durationMs: 60_000 }
  const on = { org_id: org, connection_id: connection, engine_workflow_id: 'uwuContentRepost' }
  const [install] = await database('/rest/v1/workflow_installs', {
    method: 'POST',
    body: { ...on, template_id: 'content-repost', template_version: 1, status: 'active', config: { sample } },
  })
  const [run] = await database('/rest/v1/workflow_runs', {
    method: 'POST',
    body: { ...on, install_id: install.id, engine_run_id: '42', status: 'succeeded', started_at: new Date().toISOString() },
  })
  return { install: install.id, run: run.id }
}

/** The same run again, still at work and waiting for its owner's own file of `bytes`. */
export async function waitForFile(run, bytes) {
  const owner = {
    videoId: VIDEO, channelId: `UC${'x'.repeat(22)}`, fileName: '', fileSizeBytes: bytes, durationMs: 60_000,
    publishedAt: new Date().toISOString(), privacyStatus: 'public',
  }
  const request = {
    v: 1, source: 'youtube', videoId: VIDEO, title: null, channel: null, quality: 'fast', count: 1, destinations: [], owner,
    file: { name: 'a rehearsal.mp4', sizeBytes: bytes },
  }
  await database(`/rest/v1/workflow_runs?id=eq.${run}`, { method: 'PATCH', body: { status: 'running', request } })
}

/** Someone new, signed in, with an engine kept under `address` and what a clips run needs on it. */
export async function makeWorkspace(address = ENGINE) {
  const person = await makePerson()
  const cookie = await signIn('ovh', person)
  const said = await connectEngine(address, cookie)
  const [{ id: connection }] = await enginesOf(person.org)
  return { person, cookie, said, connection, ...(await makeRun(person.org, connection)) }
}
