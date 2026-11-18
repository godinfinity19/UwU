import type { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { asAnon, asServiceRole, asUser, attempt, createUser, freshDatabase, type TestUser } from './harness'

/**
 * Where a clip is published, and what was (migration 0020, ADR-108), as Postgres itself decides it.
 *
 * A destination's row holds a platform token, so no client role may read it, let alone write it: a signed-in
 * member holds a session JWT and the public anon key and can talk to PostgREST directly. The server reads and
 * writes both tables after its own capability check, scoped by organisation.
 */

type Scene = {
  db: PGlite
  orgId: string
  owner: TestUser
  runId: string
}

const TOKEN = 'v2.k.iv.tag.data'

async function sceneWithOneRun(db: PGlite): Promise<Scene> {
  const owner = await createUser(db, 'owner@example.com')
  const org = await db.query<{ org_id: string }>(`select org_id from public.memberships where user_id = $1`, [owner.id])
  const orgId = org.rows[0]?.org_id
  if (!orgId) throw new Error('handle_new_user did not provision an organization')
  const connection = await db.query<{ id: string }>(
    `insert into public.engine_connections (org_id, engine, label, base_url, api_key_ciphertext) values ($1, 'n8n', 'n8n', 'https://n8n.example.com', $2) returning id`,
    [orgId, TOKEN],
  )
  const run = await db.query<{ id: string }>(
    `insert into public.workflow_runs (org_id, connection_id, engine_run_id, engine_workflow_id, status) values ($1, $2, '16', 'uwuContentRepost', 'succeeded') returning id`,
    [orgId, connection.rows[0]?.id],
  )
  const runId = run.rows[0]?.id
  if (!runId) throw new Error('no run')
  return { db, orgId, owner, runId }
}

const PAGE = `insert into public.publishing_accounts (org_id, platform, external_id, name, token_ciphertext) values ($1, 'facebook', $2, 'Page', $3) returning id`
const INSTAGRAM = `insert into public.publishing_accounts (org_id, platform, external_id, name, handle, parent_id, token_ciphertext) values ($1, 'instagram', $2, 'Account', 'handle', $3, $4) returning id`
const PUBLISH = `insert into public.publications (org_id, account_id, run_id, clip_number, caption) values ($1, $2, $3, $4, $5)`

async function idOf(db: PGlite, sql: string, params: unknown[]): Promise<string> {
  const res = await db.query<{ id: string }>(sql, params)
  const id = res.rows[0]?.id
  if (!id) throw new Error('insert returned no id')
  return id
}

describe('publishing accounts and publications (0020)', () => {
  let s: Scene
  let pageId: string
  let instagramId: string

  beforeAll(async () => {
    s = await sceneWithOneRun(await freshDatabase())
    pageId = await asServiceRole(s.db, () => idOf(s.db, PAGE, [s.orgId, '1234567890', TOKEN]))
    instagramId = await asServiceRole(s.db, () => idOf(s.db, INSTAGRAM, [s.orgId, '17841400000000000', pageId, TOKEN]))
  }, 60_000)

  afterAll(async () => {
    await s.db.close()
  })

  it('no client role reads either table, the owner of the organisation included', async () => {
    for (const table of ['publishing_accounts', 'publications']) {
      const asOwner = await asUser(s.db, s.owner, () => attempt(s.db, `select * from public.${table}`))
      const asAnyone = await asAnon(s.db, () => attempt(s.db, `select * from public.${table}`))
      expect(asOwner).toMatchObject({ ok: false, code: '42501' })
      expect(asAnyone).toMatchObject({ ok: false, code: '42501' })
    }
  })

  it('no client role writes either table', async () => {
    const page = await asUser(s.db, s.owner, () => attempt(s.db, PAGE, [s.orgId, '999', TOKEN]))
    const publication = await asUser(s.db, s.owner, () => attempt(s.db, PUBLISH, [s.orgId, pageId, s.runId, 2, 'x']))
    expect(page).toMatchObject({ ok: false, code: '42501' })
    expect(publication).toMatchObject({ ok: false, code: '42501' })
  })

  it('an Instagram account is kept only under the Page whose token it publishes with', async () => {
    const orphan = await asServiceRole(s.db, () =>
      attempt(s.db, `insert into public.publishing_accounts (org_id, platform, external_id, token_ciphertext) values ($1, 'instagram', '42', $2)`, [s.orgId, TOKEN]),
    )
    expect(orphan).toMatchObject({ ok: false, code: '23514' })
  })

  it('a destination is kept once per organisation', async () => {
    const again = await asServiceRole(s.db, () => attempt(s.db, PAGE, [s.orgId, '1234567890', TOKEN]))
    expect(again).toMatchObject({ ok: false, code: '23505' })
  })

  it('an id that is not one is refused', async () => {
    const slash = await asServiceRole(s.db, () => attempt(s.db, PAGE, [s.orgId, '12/34', TOKEN]))
    expect(slash).toMatchObject({ ok: false, code: '23514' })
  })

  it('a clip is published once to one account, and may go to another', async () => {
    const first = await asServiceRole(s.db, () => attempt(s.db, PUBLISH, [s.orgId, pageId, s.runId, 1, 'first']))
    const again = await asServiceRole(s.db, () => attempt(s.db, PUBLISH, [s.orgId, pageId, s.runId, 1, 'again']))
    const elsewhere = await asServiceRole(s.db, () => attempt(s.db, PUBLISH, [s.orgId, instagramId, s.runId, 1, 'first']))
    expect(first).toMatchObject({ ok: true })
    expect(again).toMatchObject({ ok: false, code: '23505' })
    expect(elsewhere).toMatchObject({ ok: true })
  })

  // the table holds the longest words any platform takes, a YouTube description (0024); each platform's own limit
  // is the server's to keep (`lib/publishing/options/schema.ts`)
  it('a link must be https, and the words fit the longest platform', async () => {
    const insecure = await asServiceRole(s.db, () =>
      attempt(s.db, `update public.publications set permalink = 'http://www.facebook.com/reel/1' where account_id = $1`, [pageId]),
    )
    const long = await asServiceRole(s.db, () => attempt(s.db, PUBLISH, [s.orgId, pageId, s.runId, 3, 'x'.repeat(5001)]))
    expect(insecure).toMatchObject({ ok: false, code: '23514' })
    expect(long).toMatchObject({ ok: false, code: '23514' })
  })

  it('removing the Page removes its Instagram account and every publication of both', async () => {
    await asServiceRole(s.db, () => s.db.query(`delete from public.publishing_accounts where id = $1`, [pageId]))
    const left = await s.db.query<{ n: number }>(
      `select (select count(*) from public.publishing_accounts)::int + (select count(*) from public.publications)::int as n`,
    )
    expect(left.rows[0]?.n).toBe(0)
  })
})
