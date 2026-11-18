import type { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { asServiceRole, asUser, attempt, createUser, freshDatabase, type TestUser } from './harness'

/**
 * YouTube and TikTok on the publishing tables (migration 0024, ADR-118), as Postgres itself decides it: the two
 * platforms join, an account keeps a refresh token beside its access token, a TikTok publish id (it holds `~` and
 * `.`) and a YouTube video id fit, a YouTube description up to 5000 characters fits, and nothing else loosens.
 * The tables stay the server's only.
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
      `insert into public.workflow_runs (org_id, connection_id, engine_run_id, engine_workflow_id, status) values ($1, $2, '16', 'uwuContentRepost', 'succeeded') returning id`,
      [orgId, connection.rows[0]?.id],
    )
    const runId = run.rows[0]?.id
    if (!runId) throw new Error('no run')
    return { owner, orgId, runId }
  })
}

const ACCOUNT = `insert into public.publishing_accounts (org_id, platform, external_id, name, token_ciphertext, token_expires_at, refresh_ciphertext, refresh_expires_at) values ($1, $2, $3, $4, $5, $6, $7, $8)`
const PUBLICATION = `insert into public.publications (org_id, account_id, run_id, clip_number, status, external_id, container_id, caption) values ($1, $2, $3, $4, $5, $6, $7, $8)`

describe('YouTube and TikTok on the publishing tables (0024)', () => {
  let db: PGlite
  let s: Awaited<ReturnType<typeof scene>>
  let channelId = ''

  beforeAll(async () => {
    db = await freshDatabase()
    s = await scene(db)
  }, 60_000)

  afterAll(async () => {
    await db.close()
  })

  const account = (platform: string, externalId: string, refresh: string | null, refreshEnds: string | null) =>
    asServiceRole(db, () => attempt(db, ACCOUNT, [s.orgId, platform, externalId, 'Corner Shop', KEY, '2026-11-18T10:00:00Z', refresh, refreshEnds]))

  const publication = (clip: number, externalId: string | null, containerId: string | null, caption = '') =>
    asServiceRole(db, () => attempt(db, PUBLICATION, [s.orgId, channelId, s.runId, clip, 'processing', externalId, containerId, caption]))

  it('takes a YouTube channel and a TikTok account, each with its refresh token', async () => {
    expect(await account('youtube', 'UCa1b2c3d4e5f6g7h8i9j0kL', KEY, null)).toMatchObject({ ok: true })
    const found = await asServiceRole(db, () => db.query<{ id: string }>(`select id from public.publishing_accounts where platform = 'youtube'`))
    channelId = found.rows[0]?.id ?? ''
    expect(await account('tiktok', '723f24d7-e717-40f8-a2b6-cb8464cd23b4', KEY, '2027-05-17T10:00:00Z')).toMatchObject({ ok: true })
  })

  it('still refuses a platform it does not know', async () => {
    expect(await account('myspace', 'abc', null, null)).toMatchObject({ ok: false, code: '23514' })
  })

  it('refuses a refresh token’s end without the refresh token', async () => {
    expect(await account('tiktok', 'another-open-id', null, '2027-05-17T10:00:00Z')).toMatchObject({ ok: false, code: '23514' })
  })

  it('keeps a TikTok publish id and a YouTube video id', async () => {
    expect(channelId).not.toBe('')
    expect(await publication(1, null, 'v_pub_file~v2-1.7253011234567890')).toMatchObject({ ok: true })
    expect(await publication(2, 'dQw4w9WgXcQ', null)).toMatchObject({ ok: true })
  })

  it('refuses an id with characters no platform uses', async () => {
    expect(await publication(3, 'a b', null)).toMatchObject({ ok: false, code: '23514' })
    expect(await publication(3, null, 'x;drop')).toMatchObject({ ok: false, code: '23514' })
  })

  it('takes words up to 5000 characters and refuses longer ones', async () => {
    expect(await publication(4, null, null, 'ك'.repeat(5000))).toMatchObject({ ok: true })
    expect(await publication(5, null, null, 'ك'.repeat(5001))).toMatchObject({ ok: false, code: '23514' })
  })

  it('stays the server’s only: a member of the organisation reads no refresh token', async () => {
    expect(await asUser(db, s.owner, () => attempt(db, `select refresh_ciphertext from public.publishing_accounts`))).toMatchObject({ ok: false, code: '42501' })
  })
})
