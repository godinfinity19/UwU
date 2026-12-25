// What does block the way back, each on its own from a fresh settling: a session closed through the server, a password
// changed in the new database, one row written to a site table. `back` must refuse and name it. Each ends with
// `back --lose`, only to lay these throwaway stacks afresh for the next one.
import { sessionOf } from '../lib/browser.mjs'
import { copyAndGoLive, turn } from '../lib/server.mjs'
import { startSite } from '../lib/site.mjs'
import { psql } from '../lib/stacks.mjs'

const SUPER = { user: 'supabase_admin' }

/** Sign out at the service itself: the site's own sign-out waits in settling. */
async function closeSession(world) {
  const { stacks, report } = world
  const { access_token: token } = await sessionOf(world.quiet)
  const { secrets, port } = stacks.new
  const answer = await fetch(`http://localhost:${port}/auth/v1/logout?scope=local`, {
    method: 'POST',
    headers: { apikey: secrets.ANON_KEY, authorization: `Bearer ${token}`, 'x-uwu-door': secrets.DOOR_KEY },
  })
  report.ok(answer.ok, `a session open on both sides is closed through the server (${answer.status})`)
}

const changes = {
  'a session closed through the server': [closeSession, /auth\.sessions: one that is open there was closed here/],
  'a changed password': [
    async (world) => psql(world.stacks.new, `update auth.users set encrypted_password = 'changed' where email = '${world.one.email}'`, SUPER),
    /auth\.users: an account is new, gone or changed/,
  ],
  'one row written to a site table': [
    async (world) => psql(world.stacks.new, `update public.organizations set name = 'Written Here' where id = '${world.one.orgId}'`, SUPER),
    /public\.organizations/,
  ],
}

export async function walkBlocks(world) {
  const { context, report } = world
  await world.site.stop()
  world.site = await startSite(context, { ...world.secrets, DATABASE_PHASE: 'moving' })
  const after = turn(world, 'back', '--lose')
  report.ok(after.code === 0, 'reset: back --lose on these throwaway stacks')
  for (const [name, [change, named]] of Object.entries(changes)) {
    const laid = copyAndGoLive(world)
    report.ok(laid.code === 0, `fresh settling for "${name}"`)
    await change(world)
    const back = turn(world, 'back')
    report.ok(back.code !== 0 && named.test(back.said), `after ${name}, back refuses: ${back.said.split('\n').filter((line) => line.startsWith('  ')).map((line) => line.trim()).join('; ')}`)
    turn(world, 'back', '--lose')
  }
}
