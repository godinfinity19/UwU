import type { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { asAnon, asServiceRole, asUser, attempt, createUser, freshDatabase, type TestUser } from './harness'

/**
 * One pipeline, two triggers (migration 0029, phase 2 of the owner's critique of 2026-11-29), as Postgres itself
 * decides it. A job is one video through the pipeline: started by an automation's loop (it belongs to the automation
 * and the listed video, as before) or by a person's pasted link (it carries its install, the run already started and
 * its own choices, and is held once per run). A clip draft is one clip's publish request prepared by the pipeline,
 * once per clip of a run, waiting for a person's go. No client role reads or writes either table.
 */

const TOKEN = 'enc:test-token'
const CHANNEL = 'UC' + 'a'.repeat(22)
const UPLOADS = 'UU' + 'a'.repeat(22)

type Scene = { db: PGlite; orgId: string; owner: TestUser; installId: string; runId: string; otherRunId: string; automationId: string; videoId: string }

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
    const run = `insert into public.workflow_runs (org_id, connection_id, engine_run_id, engine_workflow_id, status) values ($1, $2, $3, 'uwuContentRepost', 'running') returning id`
    const runId = await idOf(db, run, [orgId, connectionId, '21'])
    const otherRunId = await idOf(db, run, [orgId, connectionId, '22'])
    const accountId = await idOf(
      db,
      `insert into public.publishing_accounts (org_id, platform, external_id, name, token_ciphertext) values ($1, 'youtube', $2, 'Channel', $3) returning id`,
      [orgId, CHANNEL, TOKEN],
    )
    const sourceId = await idOf(db, `insert into public.source_channels (org_id, account_id, channel_id, uploads_playlist) values ($1, $2, $3, $4) returning id`, [
      orgId,
      accountId,
      CHANNEL,
      UPLOADS,
    ])
    const videoId = await idOf(
      db,
      `insert into public.channel_videos (org_id, source_id, video_id, title, published_at, list_key) values ($1, $2, 'aaaaaaaaaa1', 'A talk', '2026-11-29T10:00:00Z', '2026-11-29T10:00:00.000Z|aaaaaaaaaa1') returning id`,
      [orgId, sourceId],
    )
    const automationId = await idOf(db, `insert into public.automations (org_id, install_id, source_id, format) values ($1, $2, $3, 'clips') returning id`, [
      orgId,
      installId,
      sourceId,
    ])
    return { db, orgId, owner, installId, runId, otherRunId, automationId, videoId }
  })
}

const MANUAL_JOB = `insert into public.automation_jobs (org_id, trigger, install_id, run_id, settings, step) values ($1, 'manual', $2, $3, $4, 'make') returning id`
const DRAFT = `insert into public.clip_drafts (org_id, run_id, clip, request) values ($1, $2, $3, $4) returning id`
const REQUEST = { runId: 'r', clip: 1, accountIds: ['a'], when: { mode: 'now' }, facebook: null }

describe('one pipeline, two triggers (0029)', () => {
  let s: Scene

  beforeAll(async () => {
    s = await scene(await freshDatabase())
  }, 60_000)

  afterAll(async () => {
    await s.db.close()
  })

  it('no client role reads or writes a clip draft, the owner of the organisation included', async () => {
    const asOwner = await asUser(s.db, s.owner, () => attempt(s.db, `select * from public.clip_drafts`))
    const asAnyone = await asAnon(s.db, () => attempt(s.db, `select * from public.clip_drafts`))
    const ownerWrites = await asUser(s.db, s.owner, () => attempt(s.db, DRAFT, [s.orgId, s.runId, 1, REQUEST]))
    expect(asOwner).toMatchObject({ ok: false, code: '42501' })
    expect(asAnyone).toMatchObject({ ok: false, code: '42501' })
    expect(ownerWrites).toMatchObject({ ok: false, code: '42501' })
  })

  it('takes a job started by a pasted link: its install, its run and its own choices, at the step that waits for the run', async () => {
    const done = await asServiceRole(s.db, () => attempt(s.db, MANUAL_JOB, [s.orgId, s.installId, s.runId, { v: 1, destinations: [] }]))
    expect(done).toMatchObject({ ok: true })
  })

  it('holds a job started by a pasted link once per run', async () => {
    const again = await asServiceRole(s.db, () => attempt(s.db, MANUAL_JOB, [s.orgId, s.installId, s.runId, { v: 1, destinations: [] }]))
    expect(again).toMatchObject({ ok: false, code: '23505' })
  })

  it('refuses a job started by hand without its install or its choices, or with choices that are not ours', async () => {
    const noInstall = `insert into public.automation_jobs (org_id, trigger, run_id, settings) values ($1, 'manual', $2, $3)`
    const noChoices = `insert into public.automation_jobs (org_id, trigger, install_id, run_id) values ($1, 'manual', $2, $3)`
    const notOurs = `insert into public.automation_jobs (org_id, trigger, install_id, run_id, settings) values ($1, 'manual', $2, $3, $4)`
    expect(await asServiceRole(s.db, () => attempt(s.db, noInstall, [s.orgId, s.otherRunId, { v: 1 }]))).toMatchObject({ ok: false, code: '23514' })
    expect(await asServiceRole(s.db, () => attempt(s.db, noChoices, [s.orgId, s.installId, s.otherRunId]))).toMatchObject({ ok: false, code: '23514' })
    expect(await asServiceRole(s.db, () => attempt(s.db, notOurs, [s.orgId, s.installId, s.otherRunId, { destinations: [] }]))).toMatchObject({ ok: false, code: '23514' })
  })

  it('takes a job of a video picked from the channel before it has a run, and lets it go of the video once it has', async () => {
    const picked = `insert into public.automation_jobs (id, org_id, trigger, install_id, video_row_id, settings) values ($1, $2, 'manual', $3, $4, $5)`
    const id = '3f2b8c1a-9d4e-8a77-b1c2-0123456789ab'
    const values = [id, s.orgId, s.installId, s.videoId, { v: 1, format: 'clips' }]
    expect(await asServiceRole(s.db, () => attempt(s.db, picked, values))).toMatchObject({ ok: true })
    // the same press delivered twice carries the same id
    expect(await asServiceRole(s.db, () => attempt(s.db, picked, values))).toMatchObject({ ok: false, code: '23505' })
    const started = `update public.automation_jobs set step = 'make', run_id = $2, video_row_id = null where id = $1`
    expect(await asServiceRole(s.db, () => attempt(s.db, started, [id, s.otherRunId]))).toMatchObject({ ok: true })
    await asServiceRole(s.db, () => attempt(s.db, `delete from public.automation_jobs where id = $1`, [id]))
  })

  it('still asks a job of the loop for its automation and its listed video, and refuses a trigger it does not know', async () => {
    const loop = `insert into public.automation_jobs (org_id, automation_id, video_row_id) values ($1, $2, $3)`
    const loopNoVideo = `insert into public.automation_jobs (org_id, automation_id) values ($1, $2)`
    const odd = `insert into public.automation_jobs (org_id, trigger, install_id, run_id, settings) values ($1, 'webhook', $2, $3, $4)`
    expect(await asServiceRole(s.db, () => attempt(s.db, loop, [s.orgId, s.automationId, s.videoId]))).toMatchObject({ ok: true })
    expect(await asServiceRole(s.db, () => attempt(s.db, loopNoVideo, [s.orgId, s.automationId]))).toMatchObject({ ok: false, code: '23514' })
    expect(await asServiceRole(s.db, () => attempt(s.db, odd, [s.orgId, s.installId, s.otherRunId, { v: 1 }]))).toMatchObject({ ok: false, code: '23514' })
  })

  it('keeps one draft per clip of a run, waiting by default', async () => {
    const first = await asServiceRole(s.db, () => attempt(s.db, DRAFT, [s.orgId, s.runId, 1, REQUEST]))
    const again = await asServiceRole(s.db, () => attempt(s.db, DRAFT, [s.orgId, s.runId, 1, REQUEST]))
    const status = await asServiceRole(s.db, () => s.db.query<{ status: string }>(`select status from public.clip_drafts where run_id = $1 and clip = 1`, [s.runId]))
    expect(first).toMatchObject({ ok: true })
    expect(again).toMatchObject({ ok: false, code: '23505' })
    expect(status.rows[0]?.status).toBe('ready')
  })

  it('refuses a draft that is not a request, a clip a run cannot make, and a status it does not know', async () => {
    const notRequest = await asServiceRole(s.db, () => attempt(s.db, DRAFT, [s.orgId, s.runId, 2, ['a list']]))
    const tooMany = await asServiceRole(s.db, () => attempt(s.db, DRAFT, [s.orgId, s.runId, 10, REQUEST]))
    const odd = await asServiceRole(s.db, () =>
      attempt(s.db, `insert into public.clip_drafts (org_id, run_id, clip, request, status) values ($1, $2, 3, $3, 'maybe')`, [s.orgId, s.runId, REQUEST]),
    )
    expect(notRequest).toMatchObject({ ok: false, code: '23514' })
    expect(tooMany).toMatchObject({ ok: false, code: '23514' })
    expect(odd).toMatchObject({ ok: false, code: '23514' })
  })

  it('lets the service role move a draft on, drops a run’s drafts with it, and keeps its job as a record with no run', async () => {
    const sent = await asServiceRole(s.db, () => attempt(s.db, `update public.clip_drafts set status = 'sent', sent_at = now() where run_id = $1 and clip = 1`, [s.runId]))
    expect(sent).toMatchObject({ ok: true })
    const deleted = await asServiceRole(s.db, () => attempt(s.db, `delete from public.workflow_runs where id = $1`, [s.runId]))
    expect(deleted).toMatchObject({ ok: true })
    const left = await asServiceRole(s.db, () => s.db.query<{ n: number }>(`select count(*)::int as n from public.clip_drafts where run_id = $1`, [s.runId]))
    expect(left.rows[0]?.n).toBe(0)
    const job = await asServiceRole(s.db, () =>
      s.db.query<{ run_id: string | null }>(`select run_id from public.automation_jobs where trigger = 'manual' and install_id = $1`, [s.installId]),
    )
    expect(job.rows).toEqual([{ run_id: null }])
  })
})
