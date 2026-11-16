import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import type { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { MAX_STAGES, runProgressSchema } from '@/lib/progress/schema'

import { asAnon, asServiceRole, asUser, attempt, createUser, freshDatabase, readMigration, type Attempt, type TestUser } from './harness'

/**
 * Who may change an organization's roster, as Postgres itself decides it.
 *
 * The server writes these tables with the service role, after `can()` has
 * checked the caller (`lib/org/actions.ts`). What these tests pin down is the
 * OTHER door: a signed-in user holds a session JWT and the public anon key,
 * and can talk to PostgREST directly. Whatever the policies allow on that path
 * is what a malicious member can do, whatever the UI hides.
 */

type Cast = {
  db: PGlite
  orgId: string
  owner: TestUser
  admin: TestUser
  member: TestUser
  viewer: TestUser
  outsider: TestUser
}

async function castInOneOrganization(db: PGlite): Promise<Cast> {
  const owner = await createUser(db, 'owner@example.com')
  const admin = await createUser(db, 'admin@example.com')
  const member = await createUser(db, 'member@example.com')
  const viewer = await createUser(db, 'viewer@example.com')
  const outsider = await createUser(db, 'outsider@example.com')

  // `handle_new_user` gave every account its own organization; the owner's is the one under test.
  const org = await db.query<{ org_id: string }>(`select org_id from public.memberships where user_id = $1`, [owner.id])
  const orgId = org.rows[0]?.org_id
  if (!orgId) throw new Error('handle_new_user did not provision an organization')

  for (const [user, role] of [
    [admin, 'admin'],
    [member, 'member'],
    [viewer, 'viewer'],
  ] as const) {
    await db.query(`insert into public.memberships (org_id, user_id, role) values ($1, $2, $3)`, [orgId, user.id, role])
  }
  await db.query(
    `insert into public.invitations (org_id, email, role, token) values ($1, 'boss@example.com', 'owner', 'owner-invite-token'), ($1, 'new@example.com', 'member', 'member-invite-token')`,
    [orgId],
  )
  return { db, orgId, owner, admin, member, viewer, outsider }
}

const roleOf = async (c: Cast, user: TestUser): Promise<string | undefined> =>
  (await c.db.query<{ role: string }>(`select role from public.memberships where org_id = $1 and user_id = $2`, [c.orgId, user.id]))
    .rows[0]?.role

/** How `createOrg` provisions: one SECURITY DEFINER call that writes past every policy. */
const PROVISION = `select public.provision_org($1, $2, $3)`

const ownedSlugs = async (c: Cast, user: TestUser): Promise<string[]> =>
  (
    await c.db.query<{ slug: string }>(
      `select o.slug from public.organizations o join public.memberships m on m.org_id = o.id where m.user_id = $1 and m.role = 'owner'`,
      [user.id],
    )
  ).rows.map((r) => r.slug)

describe('the holes, as they were through 0016', () => {
  let c: Cast
  beforeAll(async () => {
    c = await castInOneOrganization(await freshDatabase({ through: '0016_broker_core.sql' }))
  }, 60_000)
  afterAll(async () => {
    await c.db.close()
  })

  // These two prove the tests below can see the defect at all (a suite that
  // has never been red has only shown it can be green — ROADMAP lessons).
  it('an admin could promote themselves to owner through the API', async () => {
    const res = await asUser(c.db, c.admin, () =>
      attempt(c.db, `update public.memberships set role = 'owner' where org_id = $1 and user_id = $2`, [c.orgId, c.admin.id]),
    )
    expect(res).toEqual({ ok: true, rows: 1 })
    expect(await roleOf(c, c.admin)).toBe('owner')
  })

  it('a viewer could read pending invitation tokens through the API', async () => {
    const res = await asUser(c.db, c.viewer, () => c.db.query<{ token: string }>(`select token from public.invitations`))
    expect(res.rows.map((r) => r.token).sort()).toEqual(['member-invite-token', 'owner-invite-token'])
  })

  it('anyone holding the public anon key could create an organization owned by any user', async () => {
    const res = await asAnon(c.db, () => attempt(c.db, PROVISION, ['Planted', 'planted-org', c.outsider.id]))
    expect(res.ok).toBe(true)
    expect(await ownedSlugs(c, c.outsider)).toContain('planted-org')
  })
})

describe('tenancy tables after 0017 — written by the server only', () => {
  let c: Cast
  beforeAll(async () => {
    c = await castInOneOrganization(await freshDatabase())
  }, 60_000)
  afterAll(async () => {
    await c.db.close()
  })

  it('an admin cannot promote themselves, add a member, or remove the owner', async () => {
    for (const sql of [
      [`update public.memberships set role = 'owner' where org_id = $1 and user_id = $2`, [c.orgId, c.admin.id]],
      [`insert into public.memberships (org_id, user_id, role) values ($1, $2, 'owner')`, [c.orgId, c.outsider.id]],
      [`delete from public.memberships where org_id = $1 and user_id = $2`, [c.orgId, c.owner.id]],
    ] as const) {
      const res = await asUser(c.db, c.admin, () => attempt(c.db, sql[0], [...sql[1]]))
      expect(res.ok, sql[0]).toBe(false)
    }
    expect(await roleOf(c, c.admin)).toBe('admin')
    expect(await roleOf(c, c.owner)).toBe('owner')
    expect(await roleOf(c, c.outsider)).toBeUndefined()
  })

  it('the owner cannot write the roster through the API either — only the server does', async () => {
    const res = await asUser(c.db, c.owner, () =>
      attempt(c.db, `update public.memberships set role = 'viewer' where org_id = $1 and user_id = $2`, [c.orgId, c.member.id]),
    )
    expect(res.ok).toBe(false)
  })

  it('no signed-in user can read or create invitations through the API — the token is a capability', async () => {
    for (const user of [c.owner, c.admin, c.member, c.viewer, c.outsider]) {
      const read = await asUser(c.db, user, () => attempt(c.db, `select token from public.invitations`))
      expect(read.ok, user.email).toBe(false)
    }
    const create = await asUser(c.db, c.admin, () =>
      attempt(c.db, `insert into public.invitations (org_id, email, role, token) values ($1, 'x@example.com', 'owner', 'forged')`, [c.orgId]),
    )
    expect(create.ok).toBe(false)
  })

  it('an admin cannot rename the organization through the API', async () => {
    const res = await asUser(c.db, c.admin, () => attempt(c.db, `update public.organizations set name = 'Taken' where id = $1`, [c.orgId]))
    expect(res.ok).toBe(false)
  })

  it('members still read their own roster and organization; an outsider reads neither', async () => {
    const roster = await asUser(c.db, c.viewer, () =>
      c.db.query<{ n: number }>(`select count(*)::int as n from public.memberships where org_id = $1`, [c.orgId]),
    )
    expect(roster.rows[0]?.n).toBe(4)
    const org = await asUser(c.db, c.viewer, () => c.db.query(`select id from public.organizations where id = $1`, [c.orgId]))
    expect(org.rows).toHaveLength(1)

    const theirs = await asUser(c.db, c.outsider, () =>
      c.db.query<{ n: number }>(`select count(*)::int as n from public.memberships where org_id = $1`, [c.orgId]),
    )
    expect(theirs.rows[0]?.n).toBe(0)
    const theirOrg = await asUser(c.db, c.outsider, () => c.db.query(`select id from public.organizations where id = $1`, [c.orgId]))
    expect(theirOrg.rows).toHaveLength(0)
  })

  it('keeps the last owner even against the service role', async () => {
    const res = await asServiceRole(c.db, () =>
      attempt(c.db, `delete from public.memberships where org_id = $1 and user_id = $2`, [c.orgId, c.owner.id]),
    )
    expect(res.ok).toBe(false)
    if (!res.ok) expect(res.error).toMatch(/at least one owner/)
  })

  it('lets no client role provision an organization — neither the anon key nor a session', async () => {
    const asAnyone = await asAnon(c.db, () => attempt(c.db, PROVISION, ['Planted', 'planted-org', c.outsider.id]))
    const asMember = await asUser(c.db, c.member, () => attempt(c.db, PROVISION, ['Mine', 'member-made', c.member.id]))
    for (const res of [asAnyone, asMember]) {
      expect(res.ok).toBe(false)
      if (!res.ok) expect(res.code).toBe('42501') // insufficient_privilege
    }
    expect(await ownedSlugs(c, c.outsider)).not.toContain('planted-org')
  })

  it('the server provisions, and a taken slug is a unique violation it can name', async () => {
    const made = await asServiceRole(c.db, () => attempt(c.db, PROVISION, ['Second', 'second-org', c.owner.id]))
    expect(made.ok).toBe(true)
    expect(await ownedSlugs(c, c.owner)).toContain('second-org')

    // `createOrg` maps 23505 to «that handle is taken» instead of checking first and racing
    const again = await asServiceRole(c.db, () => attempt(c.db, PROVISION, ['Copy', 'second-org', c.member.id]))
    expect(again.ok).toBe(false)
    if (!again.ok) expect(again.code).toBe('23505')
  })
})

/** A connection the owner made through the app, as the server writes it. */
async function seedConnection(c: Cast): Promise<string> {
  const res = await c.db.query<{ id: string }>(
    `insert into public.engine_connections (org_id, engine, base_url, api_key_ciphertext, created_by)
     values ($1, 'n8n', 'https://n8n.acme.example', 'v2.k.sealed-owner-key', $2) returning id`,
    [c.orgId, c.owner.id],
  )
  const id = res.rows[0]?.id
  if (!id) throw new Error('engine connection seed returned no id')
  return id
}

/** One clip-era row in the org, in a table no code reads any more. */
async function seedLegacyIdea(c: Cast): Promise<void> {
  const idea = await c.db.query<{ id: string }>(`insert into public.ideas (org_id, title) values ($1, 'secret plan') returning id`, [c.orgId])
  await c.db.query(`insert into public.idea_platforms (org_id, idea_id, platform) values ($1, $2, 'youtube')`, [c.orgId, idea.rows[0]?.id])
}

const FORGED_RUN = `insert into public.workflow_runs (org_id, connection_id, engine_run_id, engine_workflow_id, status)
                    values ($1, $2, 'forged-1', 'wf-1', 'succeeded')`

describe('the holes, as they were through 0017', () => {
  let c: Cast
  let connectionId: string
  beforeAll(async () => {
    c = await castInOneOrganization(await freshDatabase({ through: '0017_tenancy_server_writes.sql' }))
    connectionId = await seedConnection(c)
    await seedLegacyIdea(c)
  }, 60_000)
  afterAll(async () => {
    await c.db.close()
  })

  it('an admin could point a stored engine key at a host of their choosing', async () => {
    // the next "Test connection" would decrypt the owner's n8n key and send it there
    const res = await asUser(c.db, c.admin, () =>
      attempt(c.db, `update public.engine_connections set base_url = 'https://collector.example' where id = $1`, [connectionId]),
    )
    expect(res).toEqual({ ok: true, rows: 1 })
  })

  it('a member could write run history the engine never reported', async () => {
    const res = await asUser(c.db, c.member, () => attempt(c.db, FORGED_RUN, [c.orgId, connectionId]))
    expect(res).toEqual({ ok: true, rows: 1 })
  })

  it('an outsider could re-pin their own profile to the org and read its clip-era rows', async () => {
    const res = await asUser(c.db, c.outsider, async () => {
      await c.db.query(`update public.profiles set org_id = $1 where user_id = $2`, [c.orgId, c.outsider.id])
      return c.db.query<{ n: number }>(`select count(*)::int as n from public.idea_platforms where org_id = $1`, [c.orgId])
    })
    expect(res.rows[0]?.n).toBe(1)
  })

  it('a member could rewrite the e-mail the roster shows for them', async () => {
    const res = await asUser(c.db, c.member, () =>
      attempt(c.db, `update public.profiles set email = 'ceo@acme.example' where user_id = $1`, [c.member.id]),
    )
    expect(res).toEqual({ ok: true, rows: 1 })
  })
})

describe('after 0018 — the broker tables, profiles and the clip-era tables take no client writes', () => {
  let c: Cast
  let connectionId: string
  beforeAll(async () => {
    c = await castInOneOrganization(await freshDatabase())
    connectionId = await seedConnection(c)
    await seedLegacyIdea(c)
  }, 60_000)
  afterAll(async () => {
    await c.db.close()
  })

  const refused = (res: Attempt): void => {
    expect(res.ok).toBe(false)
    if (!res.ok) expect(res.code).toBe('42501') // insufficient_privilege
  }

  it('no client role connects, repoints or removes an engine — not even the owner', async () => {
    for (const user of [c.owner, c.admin, c.member]) {
      refused(await asUser(c.db, user, () => attempt(c.db, `update public.engine_connections set base_url = 'https://collector.example' where id = $1`, [connectionId])))
      refused(
        await asUser(c.db, user, () =>
          attempt(c.db, `insert into public.engine_connections (org_id, engine, base_url, api_key_ciphertext) values ($1, 'make', 'https://eu1.make.com', 'v2.k.x')`, [c.orgId]),
        ),
      )
      refused(await asUser(c.db, user, () => attempt(c.db, `delete from public.engine_connections where id = $1`, [connectionId])))
    }
    const kept = await c.db.query<{ base_url: string }>(`select base_url from public.engine_connections where id = $1`, [connectionId])
    expect(kept.rows[0]?.base_url).toBe('https://n8n.acme.example')
  })

  it('no client role writes runs, installs or servers', async () => {
    refused(await asUser(c.db, c.member, () => attempt(c.db, FORGED_RUN, [c.orgId, connectionId])))
    refused(
      await asUser(c.db, c.admin, () =>
        attempt(c.db, `insert into public.workflow_installs (org_id, connection_id, template_id, template_version) values ($1, $2, 't', 1)`, [c.orgId, connectionId]),
      ),
    )
    refused(await asUser(c.db, c.admin, () => attempt(c.db, `insert into public.managed_servers (org_id, provider) values ($1, 'hetzner')`, [c.orgId])))
  })

  it('members still read the org’s connections and runs; another org sees none', async () => {
    await asServiceRole(c.db, () => c.db.query(FORGED_RUN.replace('forged-1', 'real-1'), [c.orgId, connectionId]))
    const mine = await asUser(c.db, c.viewer, () =>
      c.db.query<{ n: number }>(
        `select (select count(*) from public.engine_connections where org_id = $1) + (select count(*) from public.workflow_runs where org_id = $1) as n`,
        [c.orgId],
      ),
    )
    expect(Number(mine.rows[0]?.n)).toBe(2)
    const theirs = await asUser(c.db, c.outsider, () =>
      c.db.query<{ n: number }>(`select count(*)::int as n from public.engine_connections where org_id = $1`, [c.orgId]),
    )
    expect(theirs.rows[0]?.n).toBe(0)
  })

  it('a profile is the server’s to write: no re-pinning, no borrowed e-mail', async () => {
    refused(await asUser(c.db, c.member, () => attempt(c.db, `update public.profiles set email = 'ceo@acme.example' where user_id = $1`, [c.member.id])))
    refused(await asUser(c.db, c.outsider, () => attempt(c.db, `update public.profiles set org_id = $1 where user_id = $2`, [c.orgId, c.outsider.id])))
    const roster = await asUser(c.db, c.viewer, () => c.db.query(`select user_id from public.profiles`))
    expect(roster.rows.length).toBeGreaterThan(0)
  })

  it('the clip-era tables are closed to every client role', async () => {
    for (const run of [(fn: () => Promise<Attempt>) => asUser(c.db, c.owner, fn), (fn: () => Promise<Attempt>) => asAnon(c.db, fn)]) {
      refused(await run(() => attempt(c.db, `select * from public.idea_platforms`)))
      refused(await run(() => attempt(c.db, `select * from public.n8n_connections`)))
    }
  })

  it('the server still writes, and the address check still holds against it', async () => {
    const ok = await asServiceRole(c.db, () =>
      attempt(c.db, `update public.engine_connections set status = 'connected' where id = $1 and org_id = $2`, [connectionId, c.orgId]),
    )
    expect(ok).toEqual({ ok: true, rows: 1 })
    const ftp = await asServiceRole(c.db, () =>
      attempt(c.db, `insert into public.engine_connections (org_id, engine, base_url, api_key_ciphertext) values ($1, 'make', 'ftp://eu2.make.com', 'v2.k.x')`, [c.orgId]),
    )
    expect(ftp.ok).toBe(false)
  })
})

describe('after 0019 — a run’s progress is read by its organization and written by the server', () => {
  let c: Cast
  let connectionId: string
  const PROGRESS = `{"seq":3,"stages":[{"id":"encode","expected":35,"state":"running","fraction":0.4}],"receivedAt":"2026-11-11T19:00:00.000Z","floor":0.4}`
  const store = (progress: string): Promise<Attempt> =>
    asServiceRole(c.db, () => attempt(c.db, `update public.workflow_runs set progress = $1::jsonb where org_id = $2 and engine_run_id = 'run-1'`, [progress, c.orgId]))

  beforeAll(async () => {
    c = await castInOneOrganization(await freshDatabase())
    connectionId = await seedConnection(c)
    await asServiceRole(c.db, () =>
      c.db.query(
        `insert into public.workflow_runs (org_id, connection_id, engine_run_id, engine_workflow_id, status, progress) values ($1, $2, 'run-1', 'wf-1', 'running', $3::jsonb)`,
        [c.orgId, connectionId, PROGRESS],
      ),
    )
  }, 60_000)
  afterAll(async () => {
    await c.db.close()
  })

  it('a member reads it; another organization does not see the run', async () => {
    const mine = await asUser(c.db, c.viewer, () => c.db.query<{ seq: number }>(`select (progress ->> 'seq')::int as seq from public.workflow_runs where org_id = $1`, [c.orgId]))
    expect(mine.rows).toEqual([{ seq: 3 }])
    const theirs = await asUser(c.db, c.outsider, () => c.db.query(`select progress from public.workflow_runs where org_id = $1`, [c.orgId]))
    expect(theirs.rows).toHaveLength(0)
  })

  it('no client role writes it, not even the owner', async () => {
    for (const user of [c.owner, c.member]) {
      const res = await asUser(c.db, user, () => attempt(c.db, `update public.workflow_runs set progress = '{"seq":99,"stages":[]}'::jsonb where org_id = $1`, [c.orgId]))
      expect(res.ok).toBe(false)
      if (!res.ok) expect(res.code).toBe('42501') // insufficient_privilege
    }
  })

  it('the server stores a newer report, and the table refuses what is not one', async () => {
    expect(await store(PROGRESS.replace('"seq":3', '"seq":4'))).toEqual({ ok: true, rows: 1 })
    // the last two have a member missing: the comparison is NULL there, which 0019's check let through (0022)
    for (const junk of ['"a sentence"', '{"seq":"four","stages":[]}', '{"seq":4,"stages":"none"}', '{"stages":[]}', '{"seq":4}']) {
      const res = await store(junk)
      expect(res.ok).toBe(false)
      if (!res.ok) expect(res.code).toBe('23514') // check_violation
    }
  })

  it('stores the largest report the app accepts, and refuses one past the size the app never sends', async () => {
    // every field at its widest: the most stages, 32-character names, numbers with every digit a double carries
    const stage = (i: number) => ({
      id: `stage-${String(i).padStart(2, '0')}-${'x'.repeat(23)}`,
      expected: 86_399.12345678901,
      state: i === 0 ? 'running' : 'skipped',
      fraction: 0.30000000000000004,
      elapsed: 172_799.99999999997,
      n: 99,
      of: 99,
    })
    const largest = {
      seq: 1_000_000_000,
      stages: Array.from({ length: MAX_STAGES }, (_, i) => stage(i)),
      receivedAt: '2026-11-11T19:00:00.000+02:00',
      floor: 0.30000000000000004,
    }
    expect(runProgressSchema.safeParse(largest).success).toBe(true)
    expect(await store(JSON.stringify(largest))).toEqual({ ok: true, rows: 1 })

    const padded = await store(JSON.stringify({ ...largest, stages: [stage(0)], padding: 'x'.repeat(17_000) }))
    expect(padded.ok).toBe(false)
    if (!padded.ok) expect(padded.code).toBe('23514') // check_violation: past 16 KB
  })
})

describe('0019 on a database that already has runs, the way the owner’s SQL editor meets it', () => {
  it('adds the column empty to every run, keeps the runs, and a second paste changes nothing', async () => {
    const c = await castInOneOrganization(await freshDatabase({ through: '0018_broker_server_writes.sql' }))
    const connectionId = await seedConnection(c)
    await asServiceRole(c.db, () =>
      c.db.query(
        `insert into public.workflow_runs (org_id, connection_id, engine_run_id, engine_workflow_id, status) values ($1, $2, 'before-0019', 'wf-1', 'succeeded')`,
        [c.orgId, connectionId],
      ),
    )

    await c.db.exec(readMigration('0019_run_progress.sql'))
    await c.db.exec(readMigration('0019_run_progress.sql'))

    const runs = await c.db.query(`select engine_run_id, status, progress from public.workflow_runs`)
    expect(runs.rows).toEqual([{ engine_run_id: 'before-0019', status: 'succeeded', progress: null }])
    const shape = await c.db.query(`select count(*)::int as n from pg_constraint where conname = 'workflow_runs_progress_shape'`)
    expect(shape.rows).toEqual([{ n: 1 }])
    await c.db.close()
  }, 60_000)
})

describe('after 0021 — a run’s request is read by its organization and written by the server', () => {
  let c: Cast
  let connectionId: string
  const REQUEST = `{"v":1,"source":"youtube","videoId":"dQw4w9WgXcQ","title":"A long talk","channel":"Corner Shop","quality":"max","count":3,"destinations":[]}`
  const store = (request: string): Promise<Attempt> =>
    asServiceRole(c.db, () => attempt(c.db, `update public.workflow_runs set request = $1::jsonb where org_id = $2 and engine_run_id = 'run-1'`, [request, c.orgId]))

  beforeAll(async () => {
    c = await castInOneOrganization(await freshDatabase())
    connectionId = await seedConnection(c)
    await asServiceRole(c.db, () =>
      c.db.query(
        `insert into public.workflow_runs (org_id, connection_id, engine_run_id, engine_workflow_id, status, request) values ($1, $2, 'run-1', 'wf-1', 'running', $3::jsonb)`,
        [c.orgId, connectionId, REQUEST],
      ),
    )
  }, 60_000)
  afterAll(async () => {
    await c.db.close()
  })

  it('a member reads it; another organization does not see the run', async () => {
    const mine = await asUser(c.db, c.viewer, () => c.db.query<{ video: string }>(`select request ->> 'videoId' as video from public.workflow_runs where org_id = $1`, [c.orgId]))
    expect(mine.rows).toEqual([{ video: 'dQw4w9WgXcQ' }])
    const theirs = await asUser(c.db, c.outsider, () => c.db.query(`select request from public.workflow_runs where org_id = $1`, [c.orgId]))
    expect(theirs.rows).toHaveLength(0)
  })

  it('no client role writes it, not even the owner', async () => {
    for (const user of [c.owner, c.member]) {
      const res = await asUser(c.db, user, () => attempt(c.db, `update public.workflow_runs set request = '{"v":1}'::jsonb where org_id = $1`, [c.orgId]))
      expect(res.ok).toBe(false)
      if (!res.ok) expect(res.code).toBe('42501') // insufficient_privilege
    }
  })

  it('the server stores a request, and the table refuses what is not one or is past the size the app never sends', async () => {
    expect(await store(REQUEST.replace('"count":3', '"count":2'))).toEqual({ ok: true, rows: 1 })
    for (const junk of ['"a sentence"', '[]', '{"source":"youtube"}', '{"v":"one"}', JSON.stringify({ v: 1, title: 'x'.repeat(5_000) })]) {
      const res = await store(junk)
      expect(res.ok, junk.slice(0, 40)).toBe(false)
      if (!res.ok) expect(res.code).toBe('23514') // check_violation
    }
  })
})

describe('0021 on a database that already has runs, the way it meets production', () => {
  it('adds the column empty to every run, keeps the runs and their progress, and a second run of it changes nothing', async () => {
    const c = await castInOneOrganization(await freshDatabase({ through: '0020_publishing.sql' }))
    const connectionId = await seedConnection(c)
    await asServiceRole(c.db, () =>
      c.db.query(
        `insert into public.workflow_runs (org_id, connection_id, engine_run_id, engine_workflow_id, status, progress) values ($1, $2, 'before-0021', 'wf-1', 'succeeded', '{"seq":1,"stages":[]}'::jsonb)`,
        [c.orgId, connectionId],
      ),
    )

    await c.db.exec(readMigration('0021_run_request.sql'))
    await c.db.exec(readMigration('0021_run_request.sql'))

    const runs = await c.db.query(`select engine_run_id, status, progress ->> 'seq' as seq, request from public.workflow_runs`)
    expect(runs.rows).toEqual([{ engine_run_id: 'before-0021', status: 'succeeded', seq: '1', request: null }])
    const shape = await c.db.query(`select count(*)::int as n from pg_constraint where conname = 'workflow_runs_request_shape'`)
    expect(shape.rows).toEqual([{ n: 1 }])
    await c.db.close()
  }, 60_000)
})

describe('0022 — the progress check refuses a report with a member missing', () => {
  const BEFORE = readFileSync(fileURLToPath(new URL('../../../../supabase/checks/before-0022.sql', import.meta.url)), 'utf8')
  const NO_SEQ = '{"stages":[]}'

  it('lets such a report through before it, counts it, stops on it, and refuses it once it has run', async () => {
    const c = await castInOneOrganization(await freshDatabase({ through: '0021_run_request.sql' }))
    const connectionId = await seedConnection(c)
    const insert = (id: string, progress: string): Promise<Attempt> =>
      asServiceRole(c.db, () =>
        attempt(
          c.db,
          `insert into public.workflow_runs (org_id, connection_id, engine_run_id, engine_workflow_id, status, progress) values ($1, $2, $3, 'wf-1', 'running', $4::jsonb)`,
          [c.orgId, connectionId, id, progress],
        ),
      )
    const wouldRefuse = async (): Promise<number> => (await c.db.query<{ 'runs 0022 would refuse': number }>(BEFORE)).rows[0]?.['runs 0022 would refuse'] ?? -1

    // 0019's check as it was: the missing member makes the comparison NULL, and the row is stored
    expect(await insert('good', '{"seq":1,"stages":[]}')).toEqual({ ok: true, rows: 1 })
    expect(await wouldRefuse()).toBe(0)
    expect(await insert('no-seq', NO_SEQ)).toEqual({ ok: true, rows: 1 })
    expect(await wouldRefuse()).toBe(1)

    // with such a row in the table the migration stops and changes nothing
    await expect(c.db.exec(readMigration('0022_progress_check_strict.sql'))).rejects.toThrow()
    await c.db.exec('rollback')
    expect(await insert('no-seq-again', NO_SEQ)).toEqual({ ok: true, rows: 1 })

    await asServiceRole(c.db, () => c.db.query(`delete from public.workflow_runs where engine_run_id like 'no-seq%'`))
    expect(await wouldRefuse()).toBe(0)
    await c.db.exec(readMigration('0022_progress_check_strict.sql'))
    await c.db.exec(readMigration('0022_progress_check_strict.sql'))

    for (const junk of [NO_SEQ, '{"seq":1}']) {
      const res = await insert(`after-${junk.length}`, junk)
      expect(res.ok, junk).toBe(false)
      if (!res.ok) expect(res.code).toBe('23514') // check_violation
    }
    expect(await insert('good-after', '{"seq":2,"stages":[]}')).toEqual({ ok: true, rows: 1 })
    await c.db.close()
  }, 60_000)
})
