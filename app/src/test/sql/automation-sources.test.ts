import type { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { asAnon, asServiceRole, asUser, attempt, createUser, freshDatabase, type TestUser } from './harness'

/**
 * Full automation's source (migration 0028, ISSUES PRD-31, ADR-139 amendment #3), as Postgres itself decides it:
 * the channel watched, each of its videos kept once, and the automation set on it. No client role reads or writes
 * any of the three; a video is listed once per channel whatever asks; an automation is on only with a source and
 * the person's statement that the videos are theirs to reuse.
 */

const TOKEN = 'v2.k1.iv.tag.data'
const CHANNEL = 'UC' + 'a'.repeat(22)
const UPLOADS = 'UU' + 'a'.repeat(22)

type Scene = { db: PGlite; orgId: string; owner: TestUser; accountId: string; installId: string; runId: string }

async function idOf(db: PGlite, sql: string, params: unknown[]): Promise<string> {
  const res = await db.query<{ id: string }>(sql, params)
  const id = res.rows[0]?.id
  if (!id) throw new Error('insert returned no id')
  return id
}

async function scene(db: PGlite): Promise<Scene> {
  const owner = await createUser(db, 'owner@example.com')
  const org = await db.query<{ org_id: string }>(`select org_id from public.memberships where user_id = $1`, [owner.id])
  const orgId = org.rows[0]?.org_id
  if (!orgId) throw new Error('handle_new_user did not provision an organization')
  return asServiceRole(db, async () => {
    const connectionId = await idOf(
      db,
      `insert into public.engine_connections (org_id, engine, label, base_url, api_key_ciphertext) values ($1, 'n8n', 'n8n', 'https://n8n.example.com', $2) returning id`,
      [orgId, TOKEN],
    )
    const installId = await idOf(
      db,
      `insert into public.workflow_installs (org_id, connection_id, template_id, template_version, status) values ($1, $2, 'content-repost', 1, 'active') returning id`,
      [orgId, connectionId],
    )
    const runId = await idOf(
      db,
      `insert into public.workflow_runs (org_id, connection_id, engine_run_id, engine_workflow_id, status) values ($1, $2, '16', 'uwuContentRepost', 'succeeded') returning id`,
      [orgId, connectionId],
    )
    const accountId = await idOf(
      db,
      `insert into public.publishing_accounts (org_id, platform, external_id, name, token_ciphertext) values ($1, 'youtube', $2, 'Channel', $3) returning id`,
      [orgId, CHANNEL, TOKEN],
    )
    return { db, orgId, owner, accountId, installId, runId }
  })
}

const SOURCE = `insert into public.source_channels (org_id, account_id, channel_id, uploads_playlist) values ($1, $2, $3, $4) returning id`
/** The list's key, written in SQL here as the server writes it (`toISOString` and the id). */
const KEY = `to_char($5::timestamptz at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') || '|' || $3`
const VIDEO = `insert into public.channel_videos (org_id, source_id, video_id, title, published_at, list_key) values ($1, $2, $3, $4, $5, ${KEY}) returning id`
const AUTOMATION = `insert into public.automations (org_id, install_id, source_id, format) values ($1, $2, $3, $4) returning id`

describe('full automation’s source (0028)', () => {
  let s: Scene
  let sourceId: string

  beforeAll(async () => {
    s = await scene(await freshDatabase())
    sourceId = await asServiceRole(s.db, () => idOf(s.db, SOURCE, [s.orgId, s.accountId, CHANNEL, UPLOADS]))
  }, 60_000)

  afterAll(async () => {
    await s.db.close()
  })

  it('no client role reads any of the four tables, the owner of the organisation included', async () => {
    for (const table of ['source_channels', 'channel_videos', 'automations', 'automation_jobs']) {
      const asOwner = await asUser(s.db, s.owner, () => attempt(s.db, `select * from public.${table}`))
      const asAnyone = await asAnon(s.db, () => attempt(s.db, `select * from public.${table}`))
      expect(asOwner).toMatchObject({ ok: false, code: '42501' })
      expect(asAnyone).toMatchObject({ ok: false, code: '42501' })
    }
  })

  it('no client role writes any of them', async () => {
    const source = await asUser(s.db, s.owner, () => attempt(s.db, SOURCE, [s.orgId, s.accountId, CHANNEL, UPLOADS]))
    const video = await asUser(s.db, s.owner, () => attempt(s.db, VIDEO, [s.orgId, sourceId, 'v0aaaaaaaaa', 'x', '2026-11-27T10:00:00Z']))
    const automation = await asUser(s.db, s.owner, () => attempt(s.db, AUTOMATION, [s.orgId, s.installId, sourceId, 'stories']))
    for (const result of [source, video, automation]) expect(result).toMatchObject({ ok: false, code: '42501' })
  })

  it('a channel is a source once per account, and only with a channel id and a list id of their shape', async () => {
    const twice = await asServiceRole(s.db, () => attempt(s.db, SOURCE, [s.orgId, s.accountId, CHANNEL, UPLOADS]))
    expect(twice).toMatchObject({ ok: false, code: '23505' })
    const badChannel = await asServiceRole(s.db, () => attempt(s.db, SOURCE, [s.orgId, s.accountId, 'not a channel', UPLOADS]))
    expect(badChannel).toMatchObject({ ok: false, code: '23514' })
    const badList = await asServiceRole(s.db, () =>
      attempt(s.db, `update public.source_channels set next_page_token = 'a&b=c' where id = $1`, [sourceId]),
    )
    expect(badList).toMatchObject({ ok: false, code: '23514' })
  })

  it('a video is kept once per channel, and an upsert of the same video updates its one row', async () => {
    await asServiceRole(s.db, () => idOf(s.db, VIDEO, [s.orgId, sourceId, 'v1aaaaaaaaa', 'First', '2026-11-27T10:00:00Z']))
    const twice = await asServiceRole(s.db, () => attempt(s.db, VIDEO, [s.orgId, sourceId, 'v1aaaaaaaaa', 'First', '2026-11-27T10:00:00Z']))
    expect(twice).toMatchObject({ ok: false, code: '23505' })
    await asServiceRole(s.db, () =>
      s.db.query(
        `insert into public.channel_videos (org_id, source_id, video_id, title, published_at, list_key) values ($1, $2, $3, $4, $5, ${KEY})
           on conflict (source_id, video_id) do update set title = excluded.title`,
        [s.orgId, sourceId, 'v1aaaaaaaaa', 'Renamed', '2026-11-27T10:00:00Z'],
      ),
    )
    const rows = await asServiceRole(s.db, () => s.db.query<{ title: string }>(`select title from public.channel_videos where video_id = 'v1aaaaaaaaa'`))
    expect(rows.rows).toEqual([{ title: 'Renamed' }])
  })

  it('a video keeps only the words YouTube writes, and its id’s shape', async () => {
    const badId = await asServiceRole(s.db, () => attempt(s.db, VIDEO, [s.orgId, sourceId, 'short', 'x', '2026-11-27T10:00:00Z']))
    expect(badId).toMatchObject({ ok: false, code: '23514' })
    const otherKey = await asServiceRole(s.db, () =>
      attempt(s.db, `update public.channel_videos set list_key = '2026-11-27T10:00:00.000Z|v9aaaaaaaaa' where video_id = 'v1aaaaaaaaa'`),
    )
    expect(otherKey).toMatchObject({ ok: false, code: '23514' })
    const looseKey = await asServiceRole(s.db, () =>
      attempt(s.db, `update public.channel_videos set list_key = '2026-11-27 10:00|v1aaaaaaaaa' where video_id = 'v1aaaaaaaaa'`),
    )
    expect(looseKey).toMatchObject({ ok: false, code: '23514' })
    for (const [column, word] of [
      ['privacy', 'members'],
      ['upload_status', 'archived'],
      ['live', 'premiere'],
      ['eligibility', 'maybe'],
      ['state', 'gone'],
    ] as const) {
      const refused = await asServiceRole(s.db, () => attempt(s.db, `update public.channel_videos set ${column} = $1 where video_id = 'v1aaaaaaaaa'`, [word]))
      expect(refused, column).toMatchObject({ ok: false, code: '23514' })
    }
  })

  it('a video keeps the run made of it, and keeps its row when that run is deleted', async () => {
    await asServiceRole(s.db, () =>
      s.db.query(`update public.channel_videos set run_id = $1, worked_at = now() where video_id = 'v1aaaaaaaaa'`, [s.runId]),
    )
    await asServiceRole(s.db, () => s.db.query(`delete from public.workflow_runs where id = $1`, [s.runId]))
    const rows = await asServiceRole(s.db, () =>
      s.db.query<{ run_id: string | null }>(`select run_id from public.channel_videos where video_id = 'v1aaaaaaaaa'`),
    )
    expect(rows.rows).toEqual([{ run_id: null }])
  })

  it('an automation is on only with a source and the statement that the videos are the organisation’s to reuse', async () => {
    const id = await asServiceRole(s.db, () => idOf(s.db, AUTOMATION, [s.orgId, s.installId, sourceId, 'stories']))
    const withoutStatement = await asServiceRole(s.db, () => attempt(s.db, `update public.automations set enabled = true where id = $1`, [id]))
    expect(withoutStatement).toMatchObject({ ok: false, code: '23514' })
    const withStatement = await asServiceRole(s.db, () =>
      attempt(s.db, `update public.automations set enabled = true, rights_by = $2, rights_at = now(), rights_version = '2026-11-28' where id = $1`, [id, s.owner.id]),
    )
    expect(withStatement).toMatchObject({ ok: true })
  })

  it('an automation is set once per install and kind of run, and takes only clips or stories', async () => {
    const twice = await asServiceRole(s.db, () => attempt(s.db, AUTOMATION, [s.orgId, s.installId, sourceId, 'stories']))
    expect(twice).toMatchObject({ ok: false, code: '23505' })
    const clips = await asServiceRole(s.db, () => attempt(s.db, AUTOMATION, [s.orgId, s.installId, sourceId, 'clips']))
    expect(clips).toMatchObject({ ok: true })
    const other = await asServiceRole(s.db, () => attempt(s.db, AUTOMATION, [s.orgId, s.installId, sourceId, 'reels']))
    expect(other).toMatchObject({ ok: false, code: '23514' })
  })

  it('an automation’s settings are an object with a version, and never larger than 8 KB', async () => {
    const noVersion = await asServiceRole(s.db, () =>
      attempt(s.db, `update public.automations set settings = '{"count": 8}'::jsonb where format = 'clips'`),
    )
    expect(noVersion).toMatchObject({ ok: false, code: '23514' })
    const huge = await asServiceRole(s.db, () =>
      attempt(s.db, `update public.automations set settings = jsonb_build_object('v', 1, 'pad', repeat(md5(random()::text), 400)) where format = 'clips'`),
    )
    expect(huge).toMatchObject({ ok: false, code: '23514' })
  })

  it('works a video once per automation, at one of its steps, and no client role writes a job', async () => {
    const automationId = await asServiceRole(s.db, async () => (await s.db.query<{ id: string }>(`select id from public.automations where format = 'stories'`)).rows[0]?.id)
    const videoRowId = await asServiceRole(s.db, async () => (await s.db.query<{ id: string }>(`select id from public.channel_videos where video_id = 'v1aaaaaaaaa'`)).rows[0]?.id)
    const JOB = `insert into public.automation_jobs (org_id, automation_id, video_row_id) values ($1, $2, $3) returning id`
    const byOwner = await asUser(s.db, s.owner, () => attempt(s.db, JOB, [s.orgId, automationId, videoRowId]))
    expect(byOwner).toMatchObject({ ok: false, code: '42501' })
    const first = await asServiceRole(s.db, () => attempt(s.db, JOB, [s.orgId, automationId, videoRowId]))
    expect(first).toMatchObject({ ok: true })
    const twice = await asServiceRole(s.db, () => attempt(s.db, JOB, [s.orgId, automationId, videoRowId]))
    expect(twice).toMatchObject({ ok: false, code: '23505' })
    const otherStep = await asServiceRole(s.db, () => attempt(s.db, `update public.automation_jobs set step = 'publish' where automation_id = $1`, [automationId]))
    expect(otherStep).toMatchObject({ ok: false, code: '23514' })
  })

  it('removing the YouTube account removes its source, its videos, the automations set on it and their jobs', async () => {
    await asServiceRole(s.db, () => s.db.query(`delete from public.publishing_accounts where id = $1`, [s.accountId]))
    const left = await asServiceRole(s.db, () =>
      s.db.query<{ n: number }>(
        `select (select count(*) from public.source_channels) + (select count(*) from public.channel_videos)
              + (select count(*) from public.automations) + (select count(*) from public.automation_jobs) as n`,
      ),
    )
    expect(Number(left.rows[0]?.n)).toBe(0)
  })
})
