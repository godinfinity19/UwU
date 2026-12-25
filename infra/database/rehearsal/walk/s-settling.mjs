// Settling: our database serves pages and sign-in; the clock and the machine doors are held. The visitor's checks, then
// what the site itself lets a person do there, after which the way back must still be open.
import { join } from 'node:path'

import { path, runOut, signIn, visit } from '../lib/browser.mjs'
import { copy } from '../lib/server.mjs'
import { ask } from '../lib/shell.mjs'
import { startSite } from '../lib/site.mjs'
import { psql } from '../lib/stacks.mjs'
import { digest } from './compare.mjs'
import { authRows, writtenBetween } from './rows.mjs'

async function visitorChecks(world) {
  const { context, stacks, report } = world
  const before = digest(stacks.new)
  const said = ask('node', [join(context.repo, 'infra/database/rehearsal/visitor.mjs'), context.siteUrl, context.siteUrl])
  for (const line of said.said.split('\n')) report.note(line)
  report.ok(said.code === 0, `visitor.mjs ends with ${said.code}`)
  report.ok(digest(stacks.new) === before, 'the visitor checks wrote nothing in the new database')
}

/** The comparison `switch.sh back` makes before `open`, without turning anything. */
function stillOpen(world, after) {
  const said = copy(world, 'settled')
  world.report.ok(said.code === 0, `the way back is still open after ${after}`)
  if (said.code !== 0) for (const line of said.said.split('\n')) world.report.note(line)
}

/** One act through the site, and what it wrote in the sign-in tables. */
async function act(world, name, work) {
  const before = authRows(world.stacks.new)
  await work()
  world.report.note(`one ${name} wrote: ${writtenBetween(before, authRows(world.stacks.new)).join(' | ') || 'nothing'}`)
}

async function passwordSignIn(world) {
  const { context, report } = world
  world.signedInSettling = await world.browser.newContext()
  const page = await world.signedInSettling.newPage()
  await signIn(context, page, world.two)
  report.ok(path(page) === '/overview', 'a password sign-in works in settling')
}

async function renewal(world) {
  const { context, report } = world
  await runOut(world.renewer)
  const page = await world.renewer.newPage()
  await visit(context, page, '/overview')
  report.ok(path(page) === '/overview', 'a session made on the old service is renewed in settling')
  await page.close()
}

async function askForLink(world) {
  const { context, stacks, report } = world
  const visitor = await world.browser.newContext()
  const page = await visitor.newPage()
  await visit(context, page, '/login')
  await page.getByRole('tab').nth(1).click()
  await page.locator('input[name=password]').waitFor({ state: 'detached' })
  await page.locator('input[name=email]').fill(world.one.email)
  await page.locator('form:has(input[name=email]) button[type=submit]').click()
  const link = await context.mail.linkTo(world.one.email)
  report.ok(link.startsWith(`${context.siteUrl}/auth/verify?`), 'a sign-in link is asked for and its mail leads to our own door')
  report.ok(psql(stacks.new, 'select count(*) from auth.users') !== '0', 'and the database that answered is ours')
  return { visitor, page, link }
}

export async function walkSettling(world) {
  const { context, report } = world
  await world.site.stop()
  world.site = await startSite(context, { ...world.secrets, DATABASE_PHASE: 'settling' })
  await visitorChecks(world)
  stillOpen(world, 'the visitor checks')
  await visit(context, world.page, '/overview')
  report.ok(path(world.page) === '/overview', 'person 1’s page opens in settling without signing in again')
  const held = await world.first.request.post(world.action.url, { headers: world.action.headers, data: world.action.again('Nile Bakery Settling') })
  report.ok(held.status() === 503, `a server action is held in settling (${held.status()})`)
  await act(world, 'password sign-in', () => passwordSignIn(world))
  await act(world, 'session renewal', () => renewal(world))
  let linked
  await act(world, 'link asked for', async () => (linked = await askForLink(world)))
  stillOpen(world, 'a password sign-in, a renewal and a link asked for')
  await act(world, 'link opened', async () => {
    await linked.page.goto(linked.link, { waitUntil: 'domcontentloaded' })
    await linked.page.waitForURL(`${context.siteUrl}/overview`)
  })
  await linked.visitor.close()
  stillOpen(world, 'the link was opened too')
}
