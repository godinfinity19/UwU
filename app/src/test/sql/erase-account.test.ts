import type { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { asAnon, asServiceRole, asUser, attempt, createUser, freshDatabase, type TestUser } from './harness'

/**
 * An account erased as the data-deletion page promises (0038, PRD-61). One plan says what becomes of each organization
 * the account belongs to: erased when it is theirs alone, held while one of theirs alone keeps records kept for good,
 * left when another owner stays or they own nothing there, refused while they are the last owner of one others use.
 * `erase_account` acts on that plan only when nothing in it is held or refused, when the plan still erases exactly the
 * organizations its caller was shown, and only once what reaches outside the database has been disconnected by the
 * product's own paths. The account itself is the server's next step, through Supabase's API.
 */

const PERMISSION_DENIED = '42501'
const NULL_NOT_ALLOWED = '22004'
const NOT_AS_ASKED = '22023'
const IN_USE = '55006'
const NOT_YET = '55000'
const KEPT = '23001'

/**
 * A row in each table that refuses an organization's deletion while it holds the organization's rows (0013 §6), in an
 * order that lets each find what it hangs from. Every organization has its settings and content profile from its
 * first day, so those two only make sure.
 */
const REFUSING: readonly (readonly [table: string, insert: string])[] = [
  ['settings', `insert into public.settings (org_id) values ($1) on conflict (org_id) do nothing`],
  ['content_profile', `insert into public.content_profile (org_id) values ($1) on conflict (org_id) do nothing`],
  ['n8n_connections', `insert into public.n8n_connections (org_id) values ($1) on conflict (org_id) do nothing`],
  ['org_secrets', `insert into public.org_secrets (org_id, key, value_ciphertext) values ($1, 'youtube_access_token', 'v2.k1.iv.tag.data')`],
  ['ideas', `insert into public.ideas (org_id, title) values ($1, 'A long video cut into shorts')`],
  ['idea_platforms', `insert into public.idea_platforms (org_id, idea_id, platform) select org_id, id, 'youtube' from public.ideas where org_id = $1`],
  ['sources', `insert into public.sources (org_id, url) values ($1, 'https://www.youtube.com/@shop')`],
  ['source_videos', `insert into public.source_videos (org_id) values ($1)`],
  ['clips', `insert into public.clips (org_id) values ($1)`],
  ['platform_accounts', `insert into public.platform_accounts (org_id, platform) values ($1, 'youtube')`],
  ['posts', `insert into public.posts (org_id, platform) values ($1, 'youtube')`],
  ['metrics', `insert into public.metrics (org_id) values ($1)`],
  ['jobs', `insert into public.jobs (org_id, type) values ($1, 'clip')`],
  ['agent_chats', `insert into public.agent_chats (org_id, role) values ($1, 'user')`],
  ['agent_actions', `insert into public.agent_actions (org_id, action) values ($1, 'drafted a caption')`],
  ['reports', `insert into public.reports (org_id) values ($1)`],
  ['goals', `insert into public.goals (org_id, period, target, starts_at, ends_at) values ($1, 'month', 30, now(), now() + interval '30 days')`],
  ['plans', `insert into public.plans (org_id, title) values ($1, 'December')`],
  ['tools', `insert into public.tools (org_id, name) values ($1, 'ffmpeg')`],
  ['cost_scenarios', `insert into public.cost_scenarios (org_id, name) values ($1, 'Starter')`],
  ['usage_lines', `insert into public.usage_lines (org_id, label) values ($1, 'Model calls')`],
]

type Fate = 'erase' | 'held' | 'leave' | 'refuse'
type Erased = { readonly erased: readonly string[]; readonly left: readonly string[] }

let db: PGlite

const count = async (from: string, params: unknown[]): Promise<number> =>
  Number((await db.query<{ n: number }>(`select count(*)::int as n from ${from}`, params)).rows[0]?.n)

/** The organization `handle_new_user` made when the person signed up, which their profile names. */
async function signUpOrganizationOf(user: TestUser): Promise<string> {
  const { rows } = await db.query<{ org_id: string }>('select org_id from public.profiles where user_id = $1', [user.id])
  if (!rows[0]) throw new Error(`no profile for ${user.email}`)
  return rows[0].org_id
}

const join = (org: string, user: TestUser, role: string): Promise<unknown> =>
  db.query('insert into public.memberships (org_id, user_id, role) values ($1, $2, $3)', [org, user.id, role])

const seedRefusing = async (org: string): Promise<void> => {
  for (const [, insert] of REFUSING) await db.query(insert, [org])
}

const rowsOf = async (org: string): Promise<Record<string, number>> =>
  Object.fromEntries(await Promise.all(REFUSING.map(async ([table]) => [table, await count(`public.${table} where org_id = $1`, [org])])))

const planOf = (user: TestUser): Promise<Map<string, Fate>> =>
  asServiceRole(db, async () => {
    const { rows } = await db.query<{ org_id: string; fate: Fate }>('select org_id, fate from public.erasure_plan($1)', [user.id])
    return new Map(rows.map((row) => [row.org_id, row.fate]))
  })

const erase = (user: TestUser, orgs: readonly string[]): Promise<Erased> =>
  asServiceRole(db, async () => {
    const { rows } = await db.query<{ answer: Erased }>('select public.erase_account($1, $2::uuid[]) as answer', [user.id, orgs])
    if (!rows[0]) throw new Error('erase_account answered no row')
    return rows[0].answer
  })

const tryErase = (user: TestUser | null, orgs: readonly string[] | null) =>
  asServiceRole(db, () => attempt(db, 'select public.erase_account($1, $2::uuid[])', [user?.id ?? null, orgs]))

const sorted = (ids: readonly string[]): string[] => [...ids].sort()

/** A server of the organization that Rust Ops has allocated (0033), retired, so that only the record holds the organization. */
async function allocate(org: string): Promise<string> {
  const { rows } = await db.query<{ id: string }>(
    `insert into public.managed_servers (org_id, provider, status) values ($1, 'contabo', 'retired') returning id`,
    [org],
  )
  const server = rows[0]?.id ?? ''
  await db.query('insert into public.ops_allocations (server_id, org_id) values ($1, $2)', [server, org])
  return server
}

/**
 * Records an organization's deletion is refused for on purpose, and one of each made for an organization: rights granted
 * and Rust Ops' journal (ADR-180, ADR-189, ADR-190). A dispatch is made under another organization's allocation, so the
 * plan is seen to read the dispatches themselves: a row the keys refuse since 0056, written with them asleep.
 */
/** A person's consent to export one channel's videos from Google, kept in an organization (0049). */
const consentTo = (org: string, person: TestUser, channel: string): Promise<unknown> =>
  db.query(
    `insert into public.portability_grants (org_id, channel_id, granted_by, token_ciphertext, token_expires_at, refresh_ciphertext)
     values ($1, $2, $3, 'v2.k1.iv.tag.data', now(), 'v2.k1.iv.tag.data')`,
    [org, `UC${channel.padEnd(22, '0')}`, person.id],
  )

const KEPT_FOR_GOOD: Readonly<Record<'grant_events' | 'ops_allocations' | 'ops_dispatches', (org: string) => Promise<unknown>>> = {
  grant_events: (org) =>
    db.query(`insert into public.grant_events (org_id, key, grant_id, kind, body) values ($1, $2, $2, 'granted', '{"source": "test"}')`, [
      org,
      `grant-${org}`,
    ]),
  ops_allocations: allocate,
  ops_dispatches: async (org) => {
    const { rows: made } = await db.query<{ id: string }>(`insert into public.organizations (name, slug) values ('Elsewhere', $1) returning id`, [
      `elsewhere-${org.slice(0, 8)}`,
    ])
    const elsewhere = made[0]?.id ?? ''
    const server = await allocate(elsewhere)
    const { rows } = await db.query<{ id: string }>(
      `insert into public.ops_intents (org_id, server_id, generation, kind, attempt, holder, leased_until)
       values ($1, $2, 1, 'create', 1, 'test', now()) returning id`,
      [elsewhere, server],
    )
    await db.exec('set session_replication_role = replica')
    await db.query(`insert into public.ops_dispatches (intent_id, org_id, kind) values ($1, $2, 'cancel')`, [rows[0]?.id, org])
    return db.exec('set session_replication_role = origin')
  },
}

describe('an account erased (0038, PRD-61)', () => {
  beforeAll(async () => {
    db = await freshDatabase()
  }, 60_000)
  afterAll(async () => db.close())

  it('plans each of its organizations: erased when theirs alone, held while one of theirs alone keeps a record kept for good, left when another owner stays or they own nothing there, refused while they are the last owner of one others use', async () => {
    const alice = await createUser(db, 'alice@plan.example.com', 'Alice')
    const bob = await createUser(db, 'bob@plan.example.com', 'Bob')
    const carol = await createUser(db, 'carol@plan.example.com', 'Carol')
    const dave = await createUser(db, 'dave@plan.example.com', 'Dave')
    const alone = await signUpOrganizationOf(alice)
    const kept = await asServiceRole(db, async () => {
      const { rows } = await db.query<{ id: string }>(`select public.provision_org('Kept', 'kept-plan', $1) as id`, [alice.id])
      return rows[0]?.id ?? ''
    })
    await KEPT_FOR_GOOD.grant_events(kept)
    const asMember = await signUpOrganizationOf(bob)
    const withOwner = await signUpOrganizationOf(carol)
    const shared = await signUpOrganizationOf(dave)
    await join(asMember, alice, 'member')
    await join(withOwner, alice, 'owner')
    await join(shared, alice, 'owner')
    await asServiceRole(db, () => db.query(`update public.memberships set role = 'admin' where org_id = $1 and user_id = $2`, [shared, dave.id]))
    // An organization with no owner: the guard keeps one since 0013, rows older than it need not have one. Alice owns
    // nothing there, so she is not its last owner.
    const { rows } = await db.query<{ id: string }>(`insert into public.organizations (name, slug) values ('Ownerless', 'ownerless') returning id`)
    const ownerless = rows[0]?.id ?? ''
    await join(ownerless, alice, 'member')
    await join(ownerless, bob, 'admin')

    expect(await planOf(alice)).toEqual(
      new Map<string, Fate>([
        [alone, 'erase'],
        [kept, 'held'],
        [asMember, 'leave'],
        [withOwner, 'leave'],
        [shared, 'refuse'],
        [ownerless, 'leave'],
      ]),
    )
  })

  it('says with each organization its name, and what one it erases still holds outside the database, in the same answer', async () => {
    const lena = await createUser(db, 'lena@counts.example.com', 'Lena')
    const omar = await createUser(db, 'omar@counts.example.com', 'Omar')
    const hers = await signUpOrganizationOf(lena)
    const shared = await signUpOrganizationOf(omar)
    const empty = await asServiceRole(db, async () => {
      const { rows } = await db.query<{ id: string }>(`select public.provision_org('Empty', 'empty-counts', $1) as id`, [lena.id])
      return rows[0]?.id ?? ''
    })
    await join(shared, lena, 'member')
    await db.query(`update public.organizations set name = 'Lena Shop' where id = $1`, [hers])
    await db.query(`update public.organizations set name = 'Omar Shop' where id = $1`, [shared])
    for (const org of [hers, shared]) {
      const { rows: page } = await db.query<{ id: string }>(
        `insert into public.publishing_accounts (org_id, platform, external_id, token_ciphertext) values ($1, 'facebook', $2, 'v2.k1.iv.tag.data') returning id`,
        [org, `page-${org}`],
      )
      await db.query(
        `insert into public.publishing_accounts (org_id, platform, external_id, parent_id, token_ciphertext) values ($1, 'instagram', $2, $3, 'v2.k1.iv.tag.data')`,
        [org, `ig-${org}`, page[0]?.id],
      )
      await db.query(
        `insert into public.engine_connections (org_id, engine, base_url, api_key_ciphertext)
         values ($1, 'n8n', 'https://one.example.com', 'v2.k1.iv.tag.data'), ($1, 'n8n', 'https://two.example.com', 'v2.k1.iv.tag.data')`,
        [org],
      )
      await db.query(
        `insert into public.clips (org_id, storage_path, thumb_storage_path)
         values ($1, 'clips/1.mp4', 'clips/1.jpg'), ($1, 'clips/2.mp4', null), ($1, null, null)`,
        [org],
      )
      await db.query(`insert into public.managed_servers (org_id, provider, status) values ($1, 'contabo', 'ready'), ($1, 'contabo', 'retired')`, [org])
      await consentTo(org, lena, 'lena')
      await consentTo(org, omar, 'omar')
    }

    const { rows } = await asServiceRole(db, () => db.query<{ org_id: string }>('select * from public.erasure_plan($1)', [lena.id]))

    const unheld = { publishing: null, engines: null, clip_files: null, servers: null }
    // Of an organization the account leaves, only its own consent goes with it: Omar's stays.
    expect(new Map(rows.map((row) => [row.org_id, row]))).toEqual(
      new Map<string, unknown>([
        [hers, { org_id: hers, name: 'Lena Shop', fate: 'erase', publishing: 1, engines: 2, clip_files: 3, servers: 1, export_grants: 2 }],
        [empty, { org_id: empty, name: 'Empty', fate: 'erase', publishing: 0, engines: 0, clip_files: 0, servers: 0, export_grants: 0 }],
        [shared, { org_id: shared, name: 'Omar Shop', fate: 'leave', ...unheld, export_grants: 1 }],
      ]),
    )
  })

  it('erases each organization of theirs alone with a row in every table that refused its deletion, and leaves another organization’s same rows', async () => {
    const erin = await createUser(db, 'erin@erase.example.com', 'Erin')
    const frank = await createUser(db, 'frank@erase.example.com', 'Frank')
    const hers = await signUpOrganizationOf(erin)
    const his = await signUpOrganizationOf(frank)
    await seedRefusing(hers)
    await seedRefusing(his)
    const before = await rowsOf(his)
    expect(Object.values(before).every((n) => n === 1)).toBe(true)

    expect(await erase(erin, [hers])).toEqual({ erased: [hers], left: [] })

    expect(await count('public.organizations where id = $1', [hers])).toBe(0)
    expect(Object.values(await rowsOf(hers)).every((n) => n === 0)).toBe(true)
    expect(await count('public.memberships where org_id = $1', [hers])).toBe(0)
    expect(await rowsOf(his)).toEqual(before)
    expect(await count('auth.users where id = $1', [erin.id])).toBe(1)
  })

  it('keeps the account’s profile, without the organization, until the account itself goes; what it left elsewhere stays without its name', async () => {
    const nora = await createUser(db, 'nora@account.example.com', 'Nora')
    const omar = await createUser(db, 'omar@account.example.com', 'Omar')
    const hers = await signUpOrganizationOf(nora)
    const his = await signUpOrganizationOf(omar)
    await join(his, nora, 'admin')
    await db.query(`insert into public.invitations (org_id, email, token, invited_by) values ($1, 'pat@account.example.com', 'nora-invites-pat', $2)`, [his, nora.id])

    await erase(nora, [hers])

    // The profile is how the server finds the account again by its address, if the erasure is run once more before the
    // account goes; it leaves with the account.
    const profile = await db.query<{ org_id: string | null }>('select org_id from public.profiles where user_id = $1', [nora.id])
    expect(profile.rows).toEqual([{ org_id: null }])
    expect(await attempt(db, 'delete from auth.users where id = $1', [nora.id])).toMatchObject({ ok: true, rows: 1 })
    expect(await count('public.profiles where user_id = $1', [nora.id])).toBe(0)
    const { rows } = await db.query<{ invited_by: string | null }>(`select invited_by from public.invitations where token = 'nora-invites-pat'`)
    expect(rows).toEqual([{ invited_by: null }])
  })

  it('takes them out of an organization others keep, which stays with its owner and its rows', async () => {
    const gina = await createUser(db, 'gina@leave.example.com', 'Gina')
    const hank = await createUser(db, 'hank@leave.example.com', 'Hank')
    const hers = await signUpOrganizationOf(gina)
    const his = await signUpOrganizationOf(hank)
    await join(his, gina, 'owner')
    await seedRefusing(his)
    const before = await rowsOf(his)

    expect(await erase(gina, [hers])).toEqual({ erased: [hers], left: [his] })

    expect(await count('public.memberships where user_id = $1', [gina.id])).toBe(0)
    expect(await count(`public.memberships where org_id = $1 and user_id = $2 and role = 'owner'`, [his, hank.id])).toBe(1)
    expect(await count('public.organizations where id = $1', [his])).toBe(1)
    expect(await rowsOf(his)).toEqual(before)
  })

  it('forgets an erased organization in the profile of a person who left it, and keeps that profile', async () => {
    const ivy = await createUser(db, 'ivy@profile.example.com', 'Ivy')
    const jack = await createUser(db, 'jack@profile.example.com', 'Jack')
    const hers = await signUpOrganizationOf(ivy)
    // Jack signed up into Ivy's organization and left it; his profile still names it (0001 pinned a profile to one).
    await db.query('update public.profiles set org_id = $1 where user_id = $2', [hers, jack.id])

    expect(await erase(ivy, [hers])).toEqual({ erased: [hers], left: [] })

    const { rows } = await db.query<{ org_id: string | null }>('select org_id from public.profiles where user_id = $1', [jack.id])
    expect(rows).toEqual([{ org_id: null }])
  })

  it('answers again with nothing left once the account is erased', async () => {
    const kim = await createUser(db, 'kim@again.example.com', 'Kim')
    const hers = await signUpOrganizationOf(kim)
    await erase(kim, [hers])

    expect(await planOf(kim)).toEqual(new Map())
    expect(await erase(kim, [])).toEqual({ erased: [], left: [] })
  })

  it('refuses while the account is the last owner of an organization others use, and changes nothing', async () => {
    const leo = await createUser(db, 'leo@refuse.example.com', 'Leo')
    const mia = await createUser(db, 'mia@refuse.example.com', 'Mia')
    const alone = await signUpOrganizationOf(leo)
    const shared = await asServiceRole(db, async () => {
      const { rows } = await db.query<{ id: string }>(`select public.provision_org('Leo and Mia', 'leo-and-mia', $1) as id`, [leo.id])
      return rows[0]?.id ?? ''
    })
    await join(shared, mia, 'member')

    expect(await tryErase(leo, [alone])).toMatchObject({ ok: false, code: IN_USE })

    expect(await count('public.organizations where id in ($1, $2)', [alone, shared])).toBe(2)
    expect(await count('public.memberships where user_id = $1', [leo.id])).toBe(2)
    expect(await count('public.profiles where user_id = $1', [leo.id])).toBe(1)
  })

  it('refuses organizations other than the ones its plan erases now: one left out, another person’s, one somebody has since joined', async () => {
    const nora = await createUser(db, 'nora@asked.example.com', 'Nora')
    const owen = await createUser(db, 'owen@asked.example.com', 'Owen')
    const hers = await signUpOrganizationOf(nora)
    const his = await signUpOrganizationOf(owen)

    expect(await tryErase(nora, [])).toMatchObject({ ok: false, code: NOT_AS_ASKED })
    expect(await tryErase(nora, [hers, his])).toMatchObject({ ok: false, code: NOT_AS_ASKED })
    await join(hers, owen, 'owner')
    expect(await tryErase(nora, [hers])).toMatchObject({ ok: false, code: NOT_AS_ASKED })

    expect(await count('public.organizations where id in ($1, $2)', [hers, his])).toBe(2)
    expect(await count('public.memberships where user_id = $1', [nora.id])).toBe(1)
  })

  it('refuses while an organization to erase holds a publishing account, an engine, a server not retired or a clip’s file, and erases a retired server with it', async () => {
    const pia = await createUser(db, 'pia@connected.example.com', 'Pia')
    const hers = await signUpOrganizationOf(pia)
    const connected: readonly (readonly [string, string])[] = [
      [
        'publishing_accounts',
        `insert into public.publishing_accounts (org_id, platform, external_id, token_ciphertext) values ($1, 'youtube', 'UCchannel', 'v2.k1.iv.tag.data')`,
      ],
      [
        'engine_connections',
        `insert into public.engine_connections (org_id, engine, base_url, api_key_ciphertext) values ($1, 'n8n', 'https://n8n.example.com', 'v2.k1.iv.tag.data')`,
      ],
      ['managed_servers', `insert into public.managed_servers (org_id, provider, status) values ($1, 'contabo', 'ready')`],
      ['clips', `insert into public.clips (org_id, storage_path) values ($1, 'clips/first.mp4')`],
      ['clips', `insert into public.clips (org_id, thumb_storage_path) values ($1, 'clips/first.jpg')`],
    ]
    for (const [table, insert] of connected) {
      await db.query(insert, [hers])
      expect(await tryErase(pia, [hers]), table).toMatchObject({ ok: false, code: NOT_YET })
      await db.query(`delete from public.${table} where org_id = $1`, [hers])
    }

    await db.query(`insert into public.managed_servers (org_id, provider, status) values ($1, 'contabo', 'retired')`, [hers])
    expect(await erase(pia, [hers])).toEqual({ erased: [hers], left: [] })
    expect(await count('public.managed_servers where org_id = $1', [hers])).toBe(0)
  })

  it('refuses while a consent to export from Google is kept in an organization to erase, whoever gave it, and while one the account gave is kept anywhere', async () => {
    const rita = await createUser(db, 'rita@consents.example.com', 'Rita')
    const saul = await createUser(db, 'saul@consents.example.com', 'Saul')
    const tara = await createUser(db, 'tara@consents.example.com', 'Tara')
    const hers = await signUpOrganizationOf(rita)
    const joined = await signUpOrganizationOf(saul)
    const elsewhere = await signUpOrganizationOf(tara)
    await join(joined, rita, 'member')
    // The row leaves with the person or the organization; the consent itself is Google's to end, and only its token can.
    const kept: readonly (readonly [string, string, TestUser])[] = [
      ['somebody’s, in hers', hers, saul],
      ['her own, in one she leaves', joined, rita],
      ['her own, in one she is no longer in', elsewhere, rita],
    ]
    for (const [which, org, person] of kept) {
      await consentTo(org, person, 'rita')
      expect(await tryErase(rita, [hers]), which).toMatchObject({ ok: false, code: NOT_YET })
      await db.query('delete from public.portability_grants where org_id = $1', [org])
    }
    await consentTo(joined, saul, 'saul')

    expect(await erase(rita, [hers])).toEqual({ erased: [hers], left: [joined] })
    expect(await count('public.portability_grants where org_id = $1', [joined])).toBe(1)
  })

  it('holds an organization of theirs alone that keeps a record kept for good in any such table, refuses it named or not, and changes nothing', async () => {
    // Held before anything else is let go of: a disconnect outside the database for an erasure that will refuse cannot
    // be taken back.
    for (const [table, keep] of Object.entries(KEPT_FOR_GOOD)) {
      const quinn = await createUser(db, `quinn@${table.replaceAll('_', '-')}.example.com`, 'Quinn')
      const hers = await signUpOrganizationOf(quinn)
      await keep(hers)

      expect(await planOf(quinn), table).toEqual(new Map<string, Fate>([[hers, 'held']]))
      expect(await tryErase(quinn, [hers]), table).toMatchObject({ ok: false, code: KEPT })
      expect(await tryErase(quinn, []), table).toMatchObject({ ok: false, code: KEPT })

      expect(await count('public.organizations where id = $1', [hers]), table).toBe(1)
      expect(await count('public.memberships where user_id = $1', [quinn.id]), table).toBe(1)
    }
  })

  it('asks for an account, and for the organizations to erase', async () => {
    const rae = await createUser(db, 'rae@null.example.com', 'Rae')
    const hers = await signUpOrganizationOf(rae)

    expect(await tryErase(null, [hers])).toMatchObject({ ok: false, code: NULL_NOT_ALLOWED })
    expect(await tryErase(rae, null)).toMatchObject({ ok: false, code: NULL_NOT_ALLOWED })
    expect(await asServiceRole(db, () => attempt(db, 'select * from public.erasure_plan(null)'))).toMatchObject({
      ok: false,
      code: NULL_NOT_ALLOWED,
    })
    expect(await count('public.organizations where id = $1', [hers])).toBe(1)
  })

  it('answers the server alone', async () => {
    const sam = await createUser(db, 'sam@doors.example.com', 'Sam')
    const hers = await signUpOrganizationOf(sam)
    const doors = [
      ['select * from public.erasure_plan($1)', [sam.id]],
      ['select public.erase_account($1, $2::uuid[])', [sam.id, [hers]]],
    ] as const
    for (const [sql, params] of doors) {
      expect(await asAnon(db, () => attempt(db, sql, [...params])), sql).toMatchObject({ ok: false, code: PERMISSION_DENIED })
      expect(await asUser(db, sam, () => attempt(db, sql, [...params])), sql).toMatchObject({ ok: false, code: PERMISSION_DENIED })
    }
    expect(await count('public.organizations where id = $1', [hers])).toBe(1)
  })
})

describe('an account erased before the records kept for good and the consents to export are there (0038 needs none of 0033 to 0037, nor 0049)', () => {
  beforeAll(async () => {
    db = await freshDatabase()
    await db.query('drop table public.grant_events, public.ops_dispatches, public.ops_allocations, public.portability_grants cascade')
  }, 60_000)
  afterAll(async () => db.close())

  it('plans and erases with none of their tables', async () => {
    const tess = await createUser(db, 'tess@early.example.com', 'Tess')
    const hers = await signUpOrganizationOf(tess)

    expect(await planOf(tess)).toEqual(new Map<string, Fate>([[hers, 'erase']]))
    expect(await erase(tess, [hers])).toEqual({ erased: [hers], left: [] })
  })
})

describe('what refuses an organization’s deletion', () => {
  beforeAll(async () => {
    db = await freshDatabase()
  }, 60_000)
  afterAll(async () => db.close())

  it('is erased by name, or kept for good', async () => {
    const { rows } = await db.query<{ table: string }>(
      `select distinct c.conrelid::regclass::text as table from pg_constraint c
        where c.contype = 'f' and c.confrelid = 'public.organizations'::regclass and c.confdeltype in ('a', 'r')`,
    )
    expect(sorted(rows.map((row) => row.table))).toEqual(sorted([...REFUSING.map(([table]) => table), ...Object.keys(KEPT_FOR_GOOD)]))
  })

  it('is let go of by every key into a table erased by name', async () => {
    const { rows } = await db.query<{ key: string }>(
      `select c.conname as key from pg_constraint c
        where c.contype = 'f' and c.confrelid::regclass::text = any($1::text[]) and c.confdeltype not in ('c', 'n')`,
      [REFUSING.map(([table]) => table)],
    )
    expect(rows).toEqual([])
  })
})

describe('what refuses an account’s own deletion once it is erased', () => {
  beforeAll(async () => {
    db = await freshDatabase()
  }, 60_000)
  afterAll(async () => db.close())

  // The server deletes the account through Supabase's API after `erase_account`: a key into it that refuses would stop
  // that step with the organizations already gone.
  it('is nothing: every key into an account deletes with it or forgets it', async () => {
    const { rows } = await db.query<{ key: string }>(
      `select c.conrelid::regclass::text || '.' || c.conname as key from pg_constraint c
        where c.contype = 'f' and c.confrelid = 'auth.users'::regclass and c.confdeltype not in ('c', 'n')`,
    )
    expect(rows).toEqual([])
  })
})
