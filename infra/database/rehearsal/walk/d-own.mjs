// D. Ours: a single write first (what back then names), when the unattended work begins, then the person's day.
import { randomUUID } from 'node:crypto'

import { path, renameOrg, runOut, sessionCookies, sessionOf, signIn, signOut, signUp, visit } from '../lib/browser.mjs'
import { claimsOf, headerOf } from '../lib/keys.mjs'
import { turn } from '../lib/server.mjs'
import { docker, pause, until } from '../lib/shell.mjs'
import { health, startSite } from '../lib/site.mjs'
import { psql } from '../lib/stacks.mjs'
import { JPEG } from './a-before.mjs'
import { tables } from './compare.mjs'

const restart = async (world, secrets = world.secrets) => {
  await world.site.stop()
  world.site = await startSite(world.context, { ...secrets, DATABASE_PHASE: 'own' })
}

/** The Worker's cron as Cloudflare sends it: at each minute of the clock. */
function minuteHand({ siteUrl }) {
  let timer
  const tick = () => {
    timer = setTimeout(async () => {
      await fetch(`${siteUrl}/cdn-cgi/handler/scheduled`).catch(() => {})
      tick()
    }, 60_000 - (Date.now() % 60_000))
  }
  tick()
  return () => clearTimeout(timer)
}

const unattended = (stack) => tables(stack, ['public']).filter((line) => /^public\.(engine_connections|publications|automation_jobs|automations|publishing_accounts) /.test(line))

async function firstWrites(world) {
  const { context, stacks, report } = world
  const began = Date.now()
  await restart(world)
  const opened = turn(world, 'open')
  report.ok(opened.code === 0, `switch.sh open: ${opened.said}`)
  const stop = minuteHand(context)
  const before = unattended(stacks.new)
  report.ok((await renameOrg(context, world.page, 'Nile Bakery Ours')) === 'true', 'a write by person 1 lands in our database')
  const back = turn(world, 'back')
  report.ok(back.code !== 0 && back.said.includes('public.organizations') && back.said.includes('open since'), `after open, back refuses: ${back.said.split('\n').map((line) => line.trim()).join('; ')}`)
  const changed = await until('the first unattended write', () => {
    const now = unattended(stacks.new)
    const differ = now.filter((line) => !before.includes(line)).map((line) => line.split(' ')[0])
    return differ.length ? differ : null
  }, { ms: 200_000, every: 1000 })
  stop()
  report.ok(true, `the first unattended write landed ${((Date.now() - began) / 1000).toFixed(0)} s after the site started as own: ${changed.join(', ')} (the health lane of the minute)`)
}

async function samePerson(world) {
  const { context, stacks, report } = world
  const before = await sessionOf(world.first)
  await visit(context, world.page, '/overview')
  report.ok(path(world.page) === '/overview', 'person 1’s page opens without signing in again')
  report.ok((await sessionCookies(world.first)).length > 0, 'the browser still holds its session')
  await runOut(world.first)
  await visit(context, world.page, '/overview')
  const after = await sessionOf(world.first)
  report.ok(path(world.page) === '/overview' && headerOf(after.access_token).kid === 'ours', `the old ticket is renewed into ours (${headerOf(after.access_token).alg})`)
  const signedAt = (session) => claimsOf(session.access_token).amr[0].timestamp
  report.ok(signedAt(after) === signedAt(before), `the session’s sign-in time survives the renewal (${signedAt(after)})`)
  const nameIn = (stack) => psql(stack, `select name from public.organizations where id = '${world.one.orgId}'`)
  report.ok(nameIn(stacks.new) === 'Pressed while ours' && nameIn(stacks.old) !== 'Pressed while ours', 'a write made in own is in ours and not in the old one')
}

async function separation(world) {
  const { stacks, report } = world
  const { access_token: token } = await sessionOf(world.first)
  for (const table of ['organizations', 'memberships', 'profiles']) {
    const answer = await fetch(`http://localhost:${stacks.new.port}/rest/v1/${table}?select=*`, {
      headers: { apikey: stacks.new.secrets.ANON_KEY, authorization: `Bearer ${token}`, 'x-uwu-door': stacks.new.secrets.DOOR_KEY },
    })
    const rows = JSON.stringify(await answer.json())
    report.ok(answer.status === 200 && rows.includes(world.one.orgId) && !rows.includes(world.two.orgId), `through the data API person 1 reads their own ${table} and none of person 2’s`)
  }
}

async function signInDoors(world) {
  const { context, stacks, report, page } = world
  const email = world.one.email
  report.ok((await signOut(context, page)) === '/login', 'person 1 signs out')
  await signIn(context, page, world.one)
  report.ok(true, 'and signs in by password')
  await signOut(context, page)
  const longAgo = () => psql(stacks.new, `update auth.users set recovery_sent_at = now() - interval '5 minutes' where email = '${email}'`, { user: 'supabase_admin' })
  longAgo()
  await visit(context, page, '/forgot')
  const form = page.locator('form:has(input[name=email])')
  await form.locator('[name=email]').fill(email)
  await form.locator('button[type=submit]').click()
  await page.goto(await context.mail.linkTo(email), { waitUntil: 'domcontentloaded' })
  await page.waitForURL(`${context.siteUrl}/account/password`)
  report.ok(true, 'the recovery link, opened from the mail, lands on the change-password page')
  world.one.newPassword = 'another-long-enough-one'
  await page.locator('[name=password]').fill(world.one.newPassword)
  await page.locator('[name=confirm]').fill(world.one.newPassword)
  await page.locator('form:has(input[name=confirm]) button[type=submit]').click()
  await page.locator('form[data-done=true]').waitFor()
  await signOut(context, page)
  longAgo()
  await visit(context, page, '/login')
  await page.getByRole('tab').nth(1).click()
  await page.locator('input[name=password]').waitFor({ state: 'detached' })
  await page.locator('input[name=email]').fill(email)
  await page.locator('form:has(input[name=email]) button[type=submit]').click()
  await page.goto(await context.mail.linkTo(email), { waitUntil: 'domcontentloaded' })
  await page.waitForURL(`${context.siteUrl}/overview`)
  report.ok(true, 'the sign-in link, opened from the mail, lands in the dashboard')
  world.three = { name: 'Person Three', email: `three-${Date.now().toString(36)}@example.test`, password: 'a-long-enough-three' }
  world.newcomer = await world.browser.newContext()
  report.ok((await signUp(context, await world.newcomer.newPage(), world.three)) === 'true', 'a new person 3 signs up by mail')
}

async function files(world) {
  const { context, stacks, app, report } = world
  const { orgId, publication } = context.stored
  const ticket = await app.mintCoverTicket(new Uint8Array(Buffer.from(process.env.TOKEN_ENCRYPTION_KEY, 'base64')), { orgId, publicationId: publication })
  const url = `${context.siteUrl}/api/clip-fetch/cover.jpg?t=${ticket}`
  const whole = await fetch(url)
  report.ok(whole.status === 200 && Buffer.from(await whole.arrayBuffer()).equals(JPEG), 'the cover is read through the door and handed out whole at our own ticketed address')
  const first = await fetch(url, { headers: { range: 'bytes=0-0' } })
  report.ok(first.status === 206 && first.headers.get('content-range') === `bytes 0-0/${JPEG.length}`, 'and by Range: bytes=0-0 (206)')
  const object = `http://localhost:${stacks.new.port}/storage/v1/object/covers/${orgId}/${randomUUID()}.jpg`
  const headers = { apikey: stacks.new.secrets.SERVICE_ROLE_KEY, authorization: `Bearer ${stacks.new.secrets.SERVICE_ROLE_KEY}`, 'x-uwu-door': stacks.new.secrets.DOOR_KEY }
  const up = await fetch(object, { method: 'POST', headers: { ...headers, 'content-type': 'image/jpeg' }, body: JPEG })
  const down = await fetch(object, { method: 'DELETE', headers })
  const gone = await fetch(object, { headers })
  report.ok(up.ok && down.ok && !gone.ok, `an upload and a delete in the bucket (${up.status}, ${down.status}, then ${gone.status})`)
}

async function truthfulHealth(world) {
  const { context, stacks, secrets, report } = world
  const own = JSON.parse(secrets.OWN_DATABASE)
  await restart(world, { ...secrets, OWN_DATABASE: JSON.stringify({ ...own, doorKey: 'not-the-door-key' }) })
  report.ok((await health(context)).databaseAnswers === false, 'health says no with a wrong door key')
  await restart(world)
  report.ok((await health(context)).databaseAnswers === true, 'and yes with the right one')
  docker(['stop', `${stacks.new.project}-rest-1`])
  await pause(16_000)
  report.ok((await health(context)).databaseAnswers === false, 'health says no with the data API stopped')
  docker(['start', `${stacks.new.project}-rest-1`])
  await until('health to say yes again', async () => (await health(context)).databaseAnswers, { ms: 60_000, every: 2000 })
  report.ok(true, 'and yes again once it runs')
}

export async function walkD(world) {
  await firstWrites(world)
  // the person with a page open since before the move presses again (walk F)
  const form = world.open.locator('form:has(input[name=slug])')
  if ((await form.count()) === 0) {
    world.report.note('the open page lost its form in moving: the person loads it again')
    await visit(world.context, world.open, '/settings')
  }
  await form.locator('[name=name]').fill('Pressed while ours')
  await form.locator('button[type=submit]').click()
  await pause(5000)
  const name = psql(world.stacks.new, `select name from public.organizations where id = '${world.one.orgId}'`)
  world.report.note(`open page, pressed again in own: path ${path(world.open)}; the organisation is now "${name}"; the page shows "${(await world.open.locator('body').innerText()).replace(/\s+/g, ' ').slice(0, 120)}"`)
  await samePerson(world)
  await separation(world)
  await signInDoors(world)
  await files(world)
  await truthfulHealth(world)
}
