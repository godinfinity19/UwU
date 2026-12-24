import { describe, expect, it } from 'vitest'

import { mapAll, mapConnection, mapInstall, mapRun, mapServer } from './map'

const row = {
  id: '22222222-2222-4222-8222-222222222222',
  org_id: '11111111-1111-4111-8111-111111111111',
  engine: 'n8n',
  label: null,
  base_url: 'https://n8n.example.com',
  status: 'connected',
  last_tested_at: null,
  last_error: null,
  webhook_secret_ciphertext: 'v2.k1.abc',
  workflow_count: 4,
  created_at: '2026-10-23T08:00:00.000Z',
  updated_at: '2026-10-23T08:00:00.000Z',
}

describe('mapConnection', () => {
  it('renames columns, reports the secret as a boolean and never carries the ciphertext', () => {
    const m = mapConnection(row)
    expect(m.ok).toBe(true)
    if (!m.ok) return
    expect(m.value).toMatchObject({ orgId: row.org_id, baseUrl: row.base_url, hasWebhookSecret: true, label: '', workflowCount: 4 })
    expect(JSON.stringify(m.value)).not.toContain('v2.k1.abc')
  })

  it('reads the last error back as the engine error it was, and an old sentence as its text', () => {
    const forbidden = mapConnection({ ...row, status: 'error', last_error: '{"kind":"forbidden","detail":"Permission denied"}' })
    expect(forbidden.ok && forbidden.value.lastError).toEqual({ kind: 'forbidden', detail: 'Permission denied' })
    const old = mapConnection({ ...row, status: 'error', last_error: 'unauthorized' })
    expect(old.ok && old.value.lastError).toEqual({ kind: 'text', text: 'unauthorized' })
    const none = mapConnection(row)
    expect(none.ok && none.value.lastError).toBeNull()
  })

  it('drops a row whose engine or status is outside the vocabulary', () => {
    expect(mapConnection({ ...row, engine: 'ifttt' }).ok).toBe(false)
    expect(mapConnection({ ...row, status: 'weird' }).ok).toBe(false)
    expect(mapConnection({ ...row, base_url: 'not a url' }).ok).toBe(false)
  })

  it('drops garbage instead of throwing', () => {
    expect(mapConnection(null).ok).toBe(false)
    expect(mapConnection('x').ok).toBe(false)
    expect(mapConnection({}).ok).toBe(false)
  })
})

describe('ids are what Postgres stores, not only RFC 4122 versions', () => {
  /* The seeded organisation's id has no version digit. Postgres's `uuid` type
     takes it; zod 4's `.uuid()` did not, so every row of that workspace was
     dropped and a connected engine read "not connected yet". The shape below is
     the production row's, microseconds and offset included. */
  const SEEDED_ORG = '00000000-0000-0000-0000-000000000001'
  const at = '2026-10-25T20:41:46.632943+00:00'
  const connection = { ...row, org_id: SEEDED_ORG, created_at: at, updated_at: at, last_tested_at: at }

  it('keeps every kind of row that belongs to the seeded organisation', () => {
    expect(mapConnection(connection).ok).toBe(true)
    expect(
      mapInstall({
        id: '33333333-3333-4333-8333-333333333333', org_id: SEEDED_ORG, connection_id: row.id, template_id: 'content-repost',
        template_version: 1, engine_workflow_id: null, status: 'installing', last_error: null, installed_at: at, updated_at: at,
      }).ok,
    ).toBe(true)
    expect(
      mapRun({
        id: '44444444-4444-4444-8444-000000000002', org_id: SEEDED_ORG, connection_id: row.id, install_id: null, engine_run_id: '1',
        engine_workflow_id: '1', workflow_name: null, status: 'succeeded', started_at: at, finished_at: at, error: null, synced_at: at,
      }).ok,
    ).toBe(true)
    expect(
      mapServer({
        id: '55555555-5555-4555-8555-555555555555', org_id: SEEDED_ORG, provider: 'contabo', region: null, plan: null,
        status: 'requested', hostname: null, connection_id: null, requested_at: at, ready_at: null, last_error: null,
      }).ok,
    ).toBe(true)
  })

  it('still drops an id that is not a uuid at all', () => {
    expect(mapConnection({ ...connection, org_id: 'not-a-uuid' }).ok).toBe(false)
    expect(mapConnection({ ...connection, id: '00000000-0000-0000-0000-00000000000' }).ok).toBe(false)
  })
})

describe('mapInstall and the sample its config keeps', () => {
  const at = '2026-12-23T08:00:00.000Z'
  const sample = {
    videoId: 'sampleVid01',
    accountId: '66666666-6666-4666-8666-666666666666',
    fileName: 'sample.mp4',
    fileSizeBytes: 734_003_200,
    durationMs: 1_812_345,
  }
  const install = {
    id: '33333333-3333-4333-8333-333333333333', org_id: row.org_id, connection_id: row.id, template_id: 'content-repost',
    template_version: 1, engine_workflow_id: null, status: 'active', last_error: null, installed_at: at, updated_at: at,
  }

  it('carries the sample, and nothing else of the config', () => {
    const m = mapInstall({ ...install, config: { sample, note: 'for the operator' } })
    expect(m.ok && m.value.sample).toEqual(sample)
    expect(JSON.stringify(m)).not.toContain('for the operator')
  })

  it('names no sample for an install without a whole one, and never drops the install over it', () => {
    for (const config of [undefined, null, {}, 'sample', { sample: null }, { sample: { ...sample, videoId: 'short' } }]) {
      const m = mapInstall({ ...install, config })
      expect(m.ok, JSON.stringify(config)).toBe(true)
      expect(m.ok && 'sample' in m.value, JSON.stringify(config)).toBe(false)
    }
  })
})

describe('mapRun + mapAll', () => {
  it('keeps the good rows and counts the rest', () => {
    const good = {
      id: '44444444-4444-4444-8444-000000000001',
      org_id: row.org_id,
      connection_id: row.id,
      install_id: null,
      engine_run_id: '10',
      engine_workflow_id: '1',
      workflow_name: 'Lead capture',
      status: 'succeeded',
      started_at: '2026-10-23T08:00:00.000Z',
      finished_at: '2026-10-23T08:00:05.000Z',
      error: null,
      synced_at: '2026-10-23T08:01:00.000Z',
    }
    const { items, dropped } = mapAll([good, { ...good, status: 'exploded' }, 42], mapRun)
    expect(items).toHaveLength(1)
    expect(items[0]).toMatchObject({ engineRunId: '10', workflowName: 'Lead capture', installId: null })
    expect(dropped).toBe(2)
  })

  // every dashboard page carries every loaded run to the browser, and a report may be 16 kB
  it('sends a run’s progress only where a page draws it: while it waits or runs, and where a failed one stopped', () => {
    const progress = { seq: 3, receivedAt: '2026-10-23T08:00:04.000Z', floor: 0.5, stages: [{ id: 'tools', expected: 2, state: 'done' }] }
    const base = {
      id: '44444444-4444-4444-8444-000000000001',
      org_id: row.org_id,
      connection_id: row.id,
      install_id: null,
      engine_run_id: '10',
      engine_workflow_id: '1',
      workflow_name: 'Server check',
      started_at: '2026-10-23T08:00:00.000Z',
      finished_at: null,
      error: null,
      synced_at: '2026-10-23T08:01:00.000Z',
      progress,
    }
    const sent = (status: string) => {
      const mapped = mapRun({ ...base, status })
      return mapped.ok ? mapped.value.progress : 'dropped'
    }
    expect(['queued', 'running', 'failed'].map(sent)).toEqual([progress, progress, progress])
    expect(['succeeded', 'cancelled'].map(sent)).toEqual([null, null])
  })
})
