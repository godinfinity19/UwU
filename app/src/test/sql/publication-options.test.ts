import type { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { asServiceRole, asUser, attempt, createUser, freshDatabase, type TestUser } from './harness'

/**
 * What a publication was asked, when it goes out, and its A/B test (migration 0023, ADR-117), as Postgres itself
 * decides it: a scheduled publication says when, `options` is a small object, an A/B test's id is digits, and
 * the states are the eight the server writes. The table stays the server's only.
 */

const KEY = 'ciphertext-of-a-key'

async function scene(db: PGlite): Promise<{ owner: TestUser; orgId: string; runId: string; accountId: string }> {
  const owner = await createUser(db, 'owner@example.com')
  const org = await db.query<{ org_id: string }>(`select org_id from public.memberships where user_id = $1`, [owner.id])
  const orgId = org.rows[0]?.org_id
  if (!orgId) throw new Error('no organization')
  return asServiceRole(db, async () => {
    const connection = await db.query<{ id: string }>(
      `insert into public.engine_connections (org_id, engine, label, base_url, api_key_ciphertext) values ($1, 'n8n', 'n8n', 'https://n8n.example.com', $2) returning id`,
      [orgId, KEY],
    )
    const run = await db.query<{ id: string }>(
      `insert into public.workflow_runs (org_id, connection_id, engine_run_id, engine_workflow_id, status) values ($1, $2, '16', 'uwuContentRepost', 'succeeded') returning id`,
      [orgId, connection.rows[0]?.id],
    )
    const account = await db.query<{ id: string }>(
      `insert into public.publishing_accounts (org_id, platform, external_id, name, token_ciphertext) values ($1, 'facebook', '1234567890', 'Page', $2) returning id`,
      [orgId, KEY],
    )
    const runId = run.rows[0]?.id
    const accountId = account.rows[0]?.id
    if (!runId || !accountId) throw new Error('no run or account')
    return { owner, orgId, runId, accountId }
  })
}

const INSERT = `insert into public.publications (org_id, account_id, run_id, clip_number, status, options, scheduled_for, ab_test_id) values ($1, $2, $3, $4, $5, $6, $7, $8)`

describe('a publication’s options, time and test (0023)', () => {
  let db: PGlite
  let s: Awaited<ReturnType<typeof scene>>

  beforeAll(async () => {
    db = await freshDatabase()
    s = await scene(db)
  }, 60_000)

  afterAll(async () => {
    await db.close()
  })

  const insert = (clip: number, status: string, options: unknown, scheduledFor: string | null, abTestId: string | null = null) =>
    asServiceRole(db, () => attempt(db, INSERT, [s.orgId, s.accountId, s.runId, clip, status, JSON.stringify(options), scheduledFor, abTestId]))

  it('keeps a scheduled publication with its time and what was asked', async () => {
    expect(await insert(1, 'scheduled', { instagram: { caption: 'Words' } }, '2026-11-18T09:30:00Z')).toMatchObject({ ok: true })
  })

  it('refuses a scheduled publication that does not say when', async () => {
    expect(await insert(2, 'scheduled', {}, null)).toMatchObject({ ok: false, code: '23514' })
  })

  it('takes the three new states and refuses one it does not know', async () => {
    expect(await insert(3, 'testing', {}, null, '777')).toMatchObject({ ok: true })
    expect(await insert(4, 'cancelled', {}, '2026-11-18T09:30:00Z')).toMatchObject({ ok: true })
    expect(await insert(5, 'queued', {}, null)).toMatchObject({ ok: false, code: '23514' })
  })

  it('keeps options an object, and small', async () => {
    expect(await insert(6, 'uploading', ['a list'], null)).toMatchObject({ ok: false, code: '23514' })
    expect(await insert(6, 'uploading', { caption: 'x'.repeat(20_000) }, null)).toMatchObject({ ok: false, code: '23514' })
  })

  it('keeps an A/B test’s id to digits', async () => {
    expect(await insert(7, 'testing', {}, null, '12; drop')).toMatchObject({ ok: false, code: '23514' })
  })

  it('stays the server’s only: a member of the organisation reads none of it', async () => {
    expect(await asUser(db, s.owner, () => attempt(db, `select options, scheduled_for from public.publications`))).toMatchObject({ ok: false, code: '42501' })
  })
})
