import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import type { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { freshDatabase, readMigration } from './harness'

/**
 * A new person gets a workspace in the insert of the person (`handle_new_user`, replaced by 0058), so whatever the
 * table would refuse of that workspace would refuse the sign-up itself. Two sign-ups at one moment need two
 * connections, which this one-connection Postgres has not: here the second is played by a trigger.
 */

const MIGRATION = '0058_signup_never_refused.sql'
const THE_ONE_BEFORE = '0057_ops_server_picture.sql'

type Person = { readonly id?: string; readonly email: string | null; readonly meta?: Record<string, unknown> }
type Workspace = { name: string; slug: string; role: string; display_name: string | null; full_name: string | null }

/** What the sign-in service writes, and the workspace the person then owns. */
async function signUp(db: PGlite, { id, email, meta = {} }: Person): Promise<Workspace> {
  const { rows } = await db.query<{ id: string }>(
    'insert into auth.users (id, email, raw_user_meta_data) values (coalesce($1::uuid, gen_random_uuid()), $2, $3) returning id',
    [id ?? null, email, meta],
  )
  const made = await db.query<Workspace>(
    `select o.name, o.slug, m.role, p.display_name, p.full_name
       from public.organizations o
       join public.memberships m on m.org_id = o.id and m.user_id = $1
       join public.profiles p on p.user_id = $1 and p.org_id = o.id
      where o.created_by = $1`,
    [rows[0]?.id],
  )
  expect(made.rows).toHaveLength(1)
  return made.rows[0] as Workspace
}

describe('a new person’s workspace (0058)', () => {
  let db: PGlite
  beforeAll(async () => {
    db = await freshDatabase()
  }, 120_000)
  afterAll(() => db.close())

  it.each<[string, Person, Partial<Workspace>]>([
    ['a separator as the 30th letter', { email: 'marketing-department-of-cairo-office@example.com', meta: { display_name: 'Mona' } }, { name: 'Mona', slug: 'marketing-department-of-cairo' }],
    ['a one-letter address with no name', { id: 'abcdef12-0000-4000-8000-000000000001', email: 'm@example.com' }, { name: 'team-abcdef', slug: 'team-abcdef', display_name: 'm' }],
    ['a one-letter Arabic name from Google', { email: 'mona@example.com', meta: { name: 'م' } }, { name: 'mona', full_name: 'م' }],
    ['a two-letter Arabic name', { email: 'ali@example.com', meta: { name: 'مي' } }, { name: 'مي', slug: 'ali' }],
    ['an Arabic name of more than 80 letters', { email: 'long@example.com', meta: { name: 'م'.repeat(81) } }, { name: 'م'.repeat(80) }],
    ['a name whose 80th letter is a space', { email: 'spaced@example.com', meta: { name: `${'a'.repeat(79)} b` } }, { name: 'a'.repeat(79) }],
    ['a name of one letter once it is cut', { email: 'gap@example.com', meta: { name: `a${' '.repeat(90)}b` } }, { name: 'gap' }],
    ['a one-letter organization name beside a good one', { email: 'noor@example.com', meta: { org_name: 'n', name: 'Noor' } }, { name: 'Noor' }],
    ['an address of only separators', { id: 'bcdefa12-0000-4000-8000-000000000002', email: '._-+@example.com' }, { name: '._-+', slug: 'team-bcdefa' }],
    ['an address of 254 letters', { email: `${'q'.repeat(242)}@example.com` }, { name: 'q'.repeat(80), slug: 'q'.repeat(30) }],
    ['no address at all', { id: 'cdefab12-0000-4000-8000-000000000003', email: null }, { name: 'team', slug: 'team', display_name: 'owner' }],
  ])('%s', async (_what, person, expected) => {
    expect(await signUp(db, person)).toMatchObject({ role: 'owner', ...expected })
  })

  /** Someone else takes the very slug about to be written, `while` it matches. */
  async function takenMeanwhile(pattern: string): Promise<void> {
    await db.exec(`
      create function public.take_the_slug() returns trigger language plpgsql as $f$
      begin
        -- the function's own insert runs one trigger deep; this one's runs deeper and is left alone
        if pg_trigger_depth() = 2 and new.slug ~ '${pattern}' then
          insert into public.organizations (name, slug) values ('Someone else', new.slug);
        end if;
        return new;
      end $f$;
      create trigger take_the_slug before insert on public.organizations for each row execute function public.take_the_slug();`)
  }
  const letGo = () => db.exec('drop trigger take_the_slug on public.organizations; drop function public.take_the_slug()')

  it('passes over a slug taken between the look and the write', async () => {
    await takenMeanwhile('^sales$')
    expect((await signUp(db, { email: 'sales@example.com' })).slug).toBe('sales-1')
    await letGo()
  })

  it('ends on a random tail when every numbered try is taken meanwhile', async () => {
    await takenMeanwhile('^hello(-[0-9]{1,2})?$')
    expect((await signUp(db, { email: 'hello@example.com' })).slug).toMatch(/^hello-[0-9a-f]{9}$/)
    const taken = await db.query<{ n: number }>("select count(*)::int as n from public.organizations where name = 'Someone else' and slug like 'hello%'")
    expect(taken.rows[0]?.n).toBe(5)
    await letGo()
  })

  it('keeps the longest random tail within a slug’s 40 letters', async () => {
    await takenMeanwhile('^r{30}(-[0-9]{1,2})?$')
    expect((await signUp(db, { email: `${'r'.repeat(30)}@example.com` })).slug).toHaveLength(40)
    await letGo()
  })
})

describe('an ordinary sign-up', () => {
  const ORDINARY: readonly Person[] = [
    { email: 'someone@example.com' },
    { email: 'someone@example.org' },
    { email: 'someone@example.net' },
    { email: 'Mona.Adel+shop@example.com', meta: { display_name: '  منى عادل  ' } },
    { email: 'ali@example.com', meta: { name: 'Ali', org_name: 'Corner Shop' } },
    { id: 'abcdef12-0000-4000-8000-000000000009', email: 'ab@example.com', meta: { name: 'Ab' } },
    { email: 'a-very-long-first-part-of-an-address-indeed@example.com' },
  ]

  it('gets what it got before 0058, letter for letter', async () => {
    const [before, after] = await Promise.all([freshDatabase({ through: THE_ONE_BEFORE }), freshDatabase()])
    for (const person of ORDINARY) expect(await signUp(after, person)).toEqual(await signUp(before, person))
    await Promise.all([before.close(), after.close()])
  }, 120_000)
})

/** The function as Postgres holds it: its body, how it runs, who may run it. */
async function shapeOf(db: PGlite): Promise<unknown> {
  const { rows } = await db.query(`select pg_get_functiondef(oid) as definition, proacl::text as acl, proowner::regrole::text as owner
    from pg_proc where oid = 'public.handle_new_user()'::regprocedure`)
  return rows[0]
}

describe('0058 itself', () => {
  const check = (): string => readFileSync(fileURLToPath(new URL('../../../../supabase/checks/after-0058.sql', import.meta.url)), 'utf8')
  const verdict = async (db: PGlite): Promise<unknown[]> => Object.values((await db.query<Record<string, unknown>>(check())).rows[0] ?? {})

  it('changes the function’s body and nothing of who owns or may run it', async () => {
    const [before, after] = await Promise.all([freshDatabase({ through: THE_ONE_BEFORE }), freshDatabase()])
    const [was, is] = [(await shapeOf(before)) as Record<string, string>, (await shapeOf(after)) as Record<string, string>]
    expect([is.acl, is.owner]).toEqual([was.acl, was.owner])
    expect(is.definition).not.toBe(was.definition)
    await Promise.all([before.close(), after.close()])
  }, 60_000)

  it('is undone by the statements the header names, and may be made again', async () => {
    const before = await freshDatabase({ through: THE_ONE_BEFORE })
    const db = await freshDatabase()
    const made = await shapeOf(db)
    await db.exec(readMigration(MIGRATION))
    expect(await shapeOf(db)).toEqual(made)

    const undo = readMigration(MIGRATION).match(/^-- Undo:\n((?:--   .*\n)+)/m)?.[1]?.replace(/^--   /gm, '') ?? ''
    expect(undo).toMatch(/^begin;\n[\s\S]*\ncommit;\n$/)
    await db.exec(undo)
    expect(await shapeOf(db)).toEqual(await shapeOf(before))
    await db.exec(readMigration(MIGRATION))
    expect(await shapeOf(db)).toEqual(made)
    await Promise.all([before.close(), db.close()])
  }, 60_000)

  it('has a check that reads true once it has run, and names what is missing before', async () => {
    const [before, after] = await Promise.all([freshDatabase({ through: THE_ONE_BEFORE }), freshDatabase()])
    expect(await verdict(after)).toEqual([true, true, true, true, true, true])
    expect(await verdict(before)).toEqual([false, false, false, true, true, true])
    await Promise.all([before.close(), after.close()])
  }, 60_000)
})
