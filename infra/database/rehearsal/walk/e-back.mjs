// E. The way back, which copies nothing: paused again, `back` names what would be lost, `back --lose` turns, and what
// each kind of person then sees on the old home.
import { path, runOut, sessionOf, signIn, visit } from '../lib/browser.mjs'
import { headerOf } from '../lib/keys.mjs'
import { turn } from '../lib/server.mjs'
import { startSite } from '../lib/site.mjs'
import { psql } from '../lib/stacks.mjs'
import { namedBy } from './rows.mjs'

async function seenBy(world, browser, who) {
  const page = await browser.newPage()
  const now = await visit(world.context, page, '/overview')
  const session = await sessionOf(browser)
  const after = session ? headerOf(session.access_token).kid ?? headerOf(session.access_token).alg : 'none'
  world.report.note(`${who}: /overview ends at ${now}; ticket held: ${after}`)
  await page.close()
  return now
}

export async function walkE(world) {
  const { context, stacks, report } = world
  await world.site.stop()
  world.site = await startSite(context, { ...world.secrets, DATABASE_PHASE: 'moving' })
  const back = turn(world, 'back')
  report.ok(back.code !== 0, `back after people worked refuses, naming ${namedBy(back.said).join(', ')}`)
  report.ok(turn(world, 'back', '--lose').code === 0, 'back --lose turns')
  await world.site.stop()
  world.site = await startSite(context, { ...world.secrets, DATABASE_PHASE: 'supabase' })
  const has = (sql) => psql(stacks.old, sql, { user: 'supabase_admin' })
  report.ok(has(`select name from public.organizations where id = '${world.one.orgId}'`) !== 'Nile Bakery Ours', 'what was written in ours is not in the old database: nothing is copied back')
  report.ok(has(`select count(*) from auth.users where email = '${world.three.email}'`) === '0', 'person 3, who signed up on ours, does not exist there')
  const untouched = await seenBy(world, world.quiet, 'a person whose ticket the old service made and nothing renewed')
  report.ok(untouched === '/overview', 'they stay signed in')
  const made = await seenBy(world, world.first, 'person 1, whose ticket ours made')
  report.ok(made === '/login', 'they are signed out at once, not when the ticket ends')
  await runOut(world.first).catch(() => report.note('person 1 holds no ticket any more'))
  await seenBy(world, world.first, 'person 1 an hour later')
  await seenBy(world, world.newcomer, 'person 3, who exists only on ours')
  const page = await world.first.newPage()
  await signIn(context, page, world.one)
  report.ok(path(page) === '/overview', 'person 1 signs in again with the password they had before the move')
}
