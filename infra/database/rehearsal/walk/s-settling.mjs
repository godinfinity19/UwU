// Settling: our database serves pages and sign-in, the clock and the machine doors are held. The visitor's checks, the
// way back while nothing is written, and what one sign-in and one renewal write (and whether the way back then refuses).
import { join } from 'node:path'

import { path, runOut, signIn, visit } from '../lib/browser.mjs'
import { copy, copyAndGoLive, turn } from '../lib/server.mjs'
import { ask } from '../lib/shell.mjs'
import { startSite } from '../lib/site.mjs'
import { digest } from './compare.mjs'
import { authRows, namedBy, writtenBetween } from './rows.mjs'

async function visitorChecks(world) {
  const { context, stacks, report } = world
  const before = digest(stacks.new)
  const said = ask('node', [join(context.repo, 'infra/database/rehearsal/visitor.mjs'), context.siteUrl, context.siteUrl])
  for (const line of said.said.split('\n')) report.note(line)
  report.ok(said.code === 0, `visitor.mjs ends with ${said.code}`)
  report.ok(digest(stacks.new) === before, 'the visitor checks wrote nothing in the new database')
}

/** `back` while nothing is written here must be accepted; then the stack is marked as serving again. */
function backAndAgain(world, when) {
  const back = turn(world, 'back')
  world.report.ok(back.code === 0, `back is accepted ${when} (${back.code === 0 ? 'nothing lost' : namedBy(back.said).join(', ')})`)
  if (back.code !== 0) return
  const again = copy(world, 'compare')
  const live = turn(world, 'live')
  world.report.ok(again.code === 0 && live.code === 0, 'compared and marked as serving again')
}

/** One act by a person, what it wrote in `auth`, what `back` says of it; then the copy is laid afresh. */
async function act(world, name, work) {
  const { stacks, report } = world
  const before = authRows(stacks.new)
  await work()
  const written = writtenBetween(before, authRows(stacks.new))
  report.note(`one ${name} wrote: ${written.join(' | ') || 'nothing'}`)
  const back = turn(world, 'back')
  report.ok(true, `after one ${name}, back ${back.code === 0 ? 'is accepted' : `refuses, naming ${namedBy(back.said).join(', ')}`}`)
  if (back.code !== 0) turn(world, 'back', '--lose')
  const relaid = copyAndGoLive(world)
  report.ok(relaid.code === 0, 'the copy is laid afresh and marked as serving')
}

export async function walkSettling(world) {
  const { context, report } = world
  await world.site.stop()
  world.site = await startSite(context, { ...world.secrets, DATABASE_PHASE: 'settling' })
  await visitorChecks(world)
  backAndAgain(world, 'in settling before any write')
  await visit(context, world.page, '/overview')
  report.ok(path(world.page) === '/overview', 'person 1’s page opens in settling without signing in again')
  const held = await world.first.request.post(world.action.url, { headers: world.action.headers, data: world.action.again('Nile Bakery Settling') })
  report.ok(held.status() === 503, `a server action is held in settling (${held.status()})`)
  backAndAgain(world, 'after a signed-in page was read and an action held')
  await act(world, 'sign-in (password)', async () => {
    const visitor = await world.browser.newContext()
    await signIn(context, await visitor.newPage(), world.two)
    await visitor.close()
  })
  await act(world, 'session renewal', async () => {
    await runOut(world.renewer)
    const page = await world.renewer.newPage()
    await visit(context, page, '/overview')
    report.ok(path(page) === '/overview', 'a session made on the old service is renewed in settling')
    await page.close()
  })
}
