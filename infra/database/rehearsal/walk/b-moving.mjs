// B. The pause: the public pages open, everything that could write answers 503, and no table of the old database changes.
import { join } from 'node:path'

import { path, visit } from '../lib/browser.mjs'
import { pause } from '../lib/shell.mjs'
import { health, startSite } from '../lib/site.mjs'
import { hookOnce } from './a-before.mjs'
import { digest } from './compare.mjs'

/** The writes a visitor, an engine, a mail and the clock would try. */
function attempts(world) {
  const { context } = world
  const at = (where) => `${context.siteUrl}${where}`
  const action = world.action
  return {
    dashboard: () => world.first.request.get(at('/overview'), { maxRedirects: 0 }),
    'server action': () => world.first.request.post(action.url, { headers: action.headers, data: action.again('Nile Bakery Paused'), maxRedirects: 0 }),
    'engine hook': () => hookOnce(world, 'during-the-move').then((status) => ({ status })),
    'mail link': () => fetch(at('/auth/verify?token=pkce_x&type=signup'), { redirect: 'manual' }),
    'sign-in callback': () => fetch(at('/auth/callback?code=x'), { redirect: 'manual' }),
    'sign-out': () => world.first.request.post(at('/api/auth/signout'), { maxRedirects: 0 }),
  }
}

const statusOf = (answer) => (typeof answer.status === 'function' ? answer.status() : answer.status)

async function hammer(world, seconds) {
  const seen = {}
  const tries = attempts(world)
  const end = Date.now() + seconds * 1000
  let rounds = 0
  while (Date.now() < end) {
    for (const [name, send] of Object.entries(tries)) (seen[name] ??= new Set()).add(statusOf(await send()))
    await fetch(`${world.context.siteUrl}/cdn-cgi/handler/scheduled`)
    rounds += 1
    await pause(200)
  }
  return { seen, rounds }
}

async function pausePages(world) {
  const { context, report } = world
  for (const [locale, title] of [['en', 'Back in a few minutes'], ['ar', 'نعود بعد دقائق قليلة']]) {
    const visitor = await world.browser.newContext()
    await visitor.addCookies([{ name: 'rf_locale_v2', value: locale, url: context.siteUrl }])
    const page = await visitor.newPage()
    const answer = await page.goto(`${context.siteUrl}/overview`)
    const heading = await page.locator('h1').textContent()
    report.ok(answer.status() === 503 && heading === title, `the pause page answers 503 in ${locale}: "${heading}"`)
    await visitor.close()
  }
}

export async function walkB(world) {
  const { context, stacks, report } = world
  await world.site.stop()
  const before = digest(stacks.old)
  world.site = await startSite(context, { ...world.secrets, DATABASE_PHASE: 'moving' })
  const answer = await health(context)
  report.ok(answer.databasePhase === 'moving' && answer.databaseAnswers === true, `health says moving and that the new home answers (${JSON.stringify(answer)})`)
  for (const where of ['/', '/pricing', '/privacy']) {
    const status = (await fetch(`${context.siteUrl}${where}`, { redirect: 'manual' })).status
    report.ok(status === 200, `the public page ${where} opens (${status})`)
  }
  await pausePages(world)
  const { seen, rounds } = await hammer(world, 30)
  for (const [name, statuses] of Object.entries(seen)) report.ok([...statuses].join() === '503', `${name}: ${[...statuses].join(', ')} over ${rounds} rounds`)
  // the person with a page open presses one action during the pause (walk F)
  await world.open.locator('form:has(input[name=slug]) [name=name]').fill('Pressed while moving')
  await world.open.locator('form:has(input[name=slug]) button[type=submit]').click()
  await pause(4000)
  const shown = world.open.locator('main')
  const words = (await shown.count()) ? await shown.first().innerText() : await world.open.locator('body').innerText()
  const forms = await world.open.locator('form:has(input[name=slug])').count()
  report.note(`open page, pressed in moving: path ${path(world.open)}, the form is ${forms ? 'still there' : 'gone'}; it shows "${words.replace(/\s+/g, ' ').slice(0, 300)}"`)
  await world.open.screenshot({ path: join(context.work, 'pressed-in-moving.png') })
  await visit(context, world.page, '/privacy')
  const after = digest(stacks.old)
  report.ok(after === before, 'every table of the old database is the same after the hammering as before it')
}
