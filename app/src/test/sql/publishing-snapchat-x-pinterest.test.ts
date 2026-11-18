import type { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { asServiceRole, asUser, attempt, createUser, freshDatabase, type TestUser } from './harness'

/**
 * Snapchat, X and Pinterest on the publishing tables (migration 0025, ADR-119…ADR-121), as Postgres itself decides
 * it: the three platforms join the platform check and keep their refresh tokens in 0024's columns, each platform's
 * post and media ids fit the one shape 0024 set, a platform that is not built (Medium) is still refused, and the
 * tables stay the server's only.
 */

const KEY = 'ciphertext-of-a-key'

async function scene(db: PGlite): Promise<{ owner: TestUser; orgId: string; runId: string }> {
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
      `insert into public.workflow_runs (org_id, connection_id, engine_run_id, engine_workflow_id, status) values ($1, $2, '17', 'uwuContentRepost', 'succeeded') returning id`,
      [orgId, connection.rows[0]?.id],
    )
    const runId = run.rows[0]?.id
    if (!runId) throw new Error('no run')
    return { owner, orgId, runId }
  })
}

const ACCOUNT = `insert into public.publishing_accounts (org_id, platform, external_id, name, token_ciphertext, token_expires_at, refresh_ciphertext, refresh_expires_at) values ($1, $2, $3, $4, $5, $6, $7, $8) returning id`
const PUBLICATION = `insert into public.publications (org_id, account_id, run_id, clip_number, status, external_id, container_id) values ($1, $2, $3, $4, $5, $6, $7)`

describe('Snapchat, X and Pinterest on the publishing tables (0025)', () => {
  let db: PGlite
  let s: Awaited<ReturnType<typeof scene>>
  const ids: Record<string, string> = {}

  beforeAll(async () => {
    db = await freshDatabase()
    s = await scene(db)
  }, 60_000)

  afterAll(async () => {
    await db.close()
  })

  const account = (platform: string, externalId: string, refreshEnds: string | null) =>
    asServiceRole(db, () => attempt(db, ACCOUNT, [s.orgId, platform, externalId, 'Corner Shop', KEY, '2026-11-18T10:00:00Z', KEY, refreshEnds]))

  const publication = (platform: string, clip: number, externalId: string | null, containerId: string | null) =>
    asServiceRole(db, () => attempt(db, PUBLICATION, [s.orgId, ids[platform], s.runId, clip, 'processing', externalId, containerId]))

  const keep = async (platform: string): Promise<void> => {
    const found = await asServiceRole(db, () =>
      db.query<{ id: string }>(`select id from public.publishing_accounts where platform = $1`, [platform]),
    )
    ids[platform] = found.rows[0]?.id ?? ''
  }

  it('takes a Snapchat profile, an X account and a Pinterest account, each with its refresh token', async () => {
    expect(await account('snapchat', '1f8c7a2e-3b4d-4e5f-9a6b-7c8d9e0f1a2b', null)).toMatchObject({ ok: true })
    expect(await account('x', '1478394502345678901', null)).toMatchObject({ ok: true })
    expect(await account('pinterest', '549755813888', '2027-01-17T10:00:00Z')).toMatchObject({ ok: true })
    for (const platform of ['snapchat', 'x', 'pinterest']) await keep(platform)
    expect(Object.values(ids).every(Boolean)).toBe(true)
  })

  it('still refuses a platform that is not built', async () => {
    expect(await account('medium', 'a1b2c3', null)).toMatchObject({ ok: false, code: '23514' })
  })

  it("keeps each platform's post and media ids", async () => {
    expect(await publication('snapchat', 1, '6a1b2c3d-4e5f-6789-abcd-ef0123456789', 'b2c3d4e5-6f70-4182-93a4-b5c6d7e8f901')).toMatchObject({ ok: true })
    expect(await publication('x', 2, '1858993045234567890', '1858993012345678901')).toMatchObject({ ok: true })
    expect(await publication('pinterest', 3, '987654321012345678', '5062954713')).toMatchObject({ ok: true })
  })

  it('stays the server’s only: a member of the organisation reads no account of these platforms', async () => {
    expect(await asUser(db, s.owner, () => attempt(db, `select external_id from public.publishing_accounts`))).toMatchObject({ ok: false, code: '42501' })
  })
})
