import type { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { asServiceRole, asUser, attempt, createUser, freshDatabase, type TestUser } from './harness'

/**
 * Vimeo on the publishing tables (migration 0027, ADR-136), as Postgres itself decides it: a Vimeo account is kept
 * with its one token and nothing else (no end, no refresh token), a video's id and a description of Vimeo's 5,000
 * characters fit the shapes 0024 set, a platform that is not built (Medium) is still refused, and the tables stay the
 * server's only.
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

const ACCOUNT = `insert into public.publishing_accounts (org_id, platform, external_id, name, token_ciphertext, token_expires_at, refresh_ciphertext, refresh_expires_at) values ($1, $2, $3, $4, $5, null, null, null) returning id`
const PUBLICATION = `insert into public.publications (org_id, account_id, run_id, clip_number, status, external_id, caption) values ($1, $2, $3, $4, 'processing', $5, $6)`

describe('Vimeo on the publishing tables (0027)', () => {
  let db: PGlite
  let s: Awaited<ReturnType<typeof scene>>
  let accountId = ''

  beforeAll(async () => {
    db = await freshDatabase()
    s = await scene(db)
  }, 60_000)

  afterAll(async () => {
    await db.close()
  })

  const account = (platform: string, externalId: string) =>
    asServiceRole(db, () => attempt(db, ACCOUNT, [s.orgId, platform, externalId, 'Corner Shop', KEY]))

  it('takes a Vimeo account with its one token: no end, and no refresh token', async () => {
    expect(await account('vimeo', '217823409')).toMatchObject({ ok: true })
    const found = await asServiceRole(db, () =>
      db.query<{ id: string; token_expires_at: string | null; refresh_ciphertext: string | null }>(
        `select id, token_expires_at, refresh_ciphertext from public.publishing_accounts where platform = 'vimeo'`,
      ),
    )
    expect(found.rows[0]).toMatchObject({ token_expires_at: null, refresh_ciphertext: null })
    accountId = found.rows[0]?.id ?? ''
    expect(accountId).not.toBe('')
  })

  it('still refuses a platform that is not built', async () => {
    expect(await account('medium', 'a1b2c3')).toMatchObject({ ok: false, code: '23514' })
  })

  it("keeps a video's id and a description as long as Vimeo takes", async () => {
    const kept = await asServiceRole(db, () => attempt(db, PUBLICATION, [s.orgId, accountId, s.runId, 1, '1025734821', 'a'.repeat(5000)]))
    expect(kept).toMatchObject({ ok: true })
  })

  it('stays the server’s only: a member of the organisation reads no Vimeo account', async () => {
    expect(await asUser(db, s.owner, () => attempt(db, `select external_id from public.publishing_accounts`))).toMatchObject({ ok: false, code: '42501' })
  })
})
