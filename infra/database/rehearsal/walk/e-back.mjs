// E. The way back from settling: paused, `switch.sh back` (which copies nothing and must accept), the site on the old
// home again, and what each kind of person then sees.
import { path, renameOrg, sessionOf, signIn, visit } from '../lib/browser.mjs'
import { headerOf } from '../lib/keys.mjs'
import { turn } from '../lib/server.mjs'
import { startSite } from '../lib/site.mjs'
import { psql } from '../lib/stacks.mjs'

async function seenBy(world, browser, who, expected) {
  const page = await browser.newPage()
  const now = await visit(world.context, page, '/overview')
  const session = await sessionOf(browser)
  const held = session ? (headerOf(session.access_token).kid ?? headerOf(session.access_token).alg) : 'none'
  world.report.ok(now === expected, `${who}: /overview ends at ${now} (ticket held: ${held})`)
  await page.close()
}

export async function walkBack(world) {
  const { context, stacks, report } = world
  await world.site.stop()
  world.site = await startSite(context, { ...world.secrets, DATABASE_PHASE: 'moving' })
  const back = turn(world, 'back')
  report.ok(back.code === 0, `switch.sh back is accepted from settling: ${back.said.split('\n').join('; ')}`)
  await world.site.stop()
  world.site = await startSite(context, { ...world.secrets, DATABASE_PHASE: 'supabase' })
  await seenBy(world, world.quiet, 'a person nothing renewed', '/overview')
  await seenBy(world, world.first, 'person 1, whose ticket the old service made', '/overview')
  await seenBy(world, world.renewer, 'a person whose session was renewed in settling', '/login')
  await seenBy(world, world.signedInSettling, 'a person who signed in during settling', '/login')
  const page = await world.signedInSettling.newPage()
  await signIn(context, page, world.two)
  report.ok(path(page) === '/overview', 'who was signed out signs in once more on the old one, with the same password')
  report.ok((await renameOrg(context, world.page, 'Nile Bakery Back')) === 'true', 'the site works on the old one again: a write')
  const name = psql(stacks.old, `select name from public.organizations where id = '${world.one.orgId}'`, { user: 'supabase_admin' })
  report.ok(name === 'Nile Bakery Back', 'and it landed in the old database')
}
