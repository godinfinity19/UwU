// A. Today's state: two people sign up by mail, one renames things, and a publication waits with its cover.
import { randomUUID } from 'node:crypto'

import { openBrowser, path, renameOrg, renameProfile, sessionOf, signIn, signUp, visit } from '../lib/browser.mjs'
import { headerOf } from '../lib/keys.mjs'
import { health } from '../lib/site.mjs'
import { docker, pause, until } from '../lib/shell.mjs'
import { psql } from '../lib/stacks.mjs'
import { digest } from './compare.mjs'

export const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, ...Array.from({ length: 2000 }, (_, i) => i % 251), 0xff, 0xd9])

export async function hookOnce({ context, app }, runId) {
  const { connection, hookSecret } = context.stored
  const body = JSON.stringify({ runId, workflowId: 'wf', status: 'succeeded', startedAt: new Date().toISOString() })
  const timestamp = Math.floor(Date.now() / 1000)
  const headers = { 'x-uwu-timestamp': String(timestamp), 'x-uwu-signature': await app.signRunEvent(hookSecret, timestamp, body) }
  return (await fetch(`${context.siteUrl}/api/hooks/runs/${connection}`, { method: 'POST', body, headers })).status
}

const orgOf = (stack, email) =>
  psql(stack, `select m.org_id from public.memberships m join auth.users u on u.id = m.user_id where u.email = '${email}'`)

async function upload(stack, path, bytes) {
  const answer = await fetch(`http://localhost:${stack.port}/storage/v1/object/covers/${path}`, {
    method: 'POST',
    headers: { apikey: stack.secrets.SERVICE_ROLE_KEY, authorization: `Bearer ${stack.secrets.SERVICE_ROLE_KEY}`, 'content-type': 'image/jpeg' },
    body: bytes,
  })
  return answer.status
}

/** A publication waiting far ahead, on an engine whose secrets the site can open. */
async function scheduled(world, orgId) {
  const { context, stacks, app } = world
  const [connection, account, run, publication] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()]
  const hookSecret = 'rehearsal-hook-secret'
  psql(
    stacks.old,
    `insert into public.engine_connections (id, org_id, engine, label, base_url, api_key_ciphertext, webhook_secret_ciphertext, status)
       values ('${connection}', '${orgId}', 'n8n', 'rehearsal', 'https://engine.invalid', '${app.encryptSecret('key')}', '${app.encryptSecret(hookSecret)}', 'connected');
     insert into public.workflow_runs (id, org_id, connection_id, engine_run_id, engine_workflow_id, status)
       values ('${run}', '${orgId}', '${connection}', 'run-a', 'wf', 'succeeded');
     insert into public.publishing_accounts (id, org_id, platform, external_id, name, token_ciphertext)
       values ('${account}', '${orgId}', 'facebook', '1234567890', 'Rehearsal page', '${app.encryptSecret('token')}');
     insert into public.publications (id, org_id, account_id, run_id, clip_number, status, caption, scheduled_for)
       values ('${publication}', '${orgId}', '${account}', '${run}', 1, 'scheduled', 'later', now() + interval '1 day')`,
  )
  context.stored = { connection, hookSecret, publication, orgId }
}

export async function walkA(world) {
  const { context, stacks, report } = world
  world.browser = await openBrowser(context)
  const stamp = Date.now().toString(36)
  world.one = { name: 'Person One', email: `one-${stamp}@example.test`, password: 'a-long-enough-one' }
  world.two = { name: 'Person Two', email: `two-${stamp}@example.test`, password: 'a-long-enough-two' }
  world.first = await world.browser.newContext()
  const page = await world.first.newPage()
  world.page = page
  report.ok((await signUp(context, page, world.one)) === 'true', 'person 1 signed up by mail and landed in the dashboard')
  // the very request a server action is, kept to be sent again during the pause
  page.on('request', (request) => {
    if (!request.headers()['next-action'] || !request.url().endsWith('/settings')) return
    const { cookie: _cookie, 'content-length': _length, ...headers } = request.headers()
    world.action = { url: request.url(), headers, body: request.postDataBuffer() }
    world.action.again = (name) => Buffer.from(world.action.body.toString('latin1').replace('Nile Bakery', name), 'latin1')
  })
  report.ok((await renameOrg(context, page, 'Nile Bakery')) === 'true', 'person 1 renamed the organisation')
  report.ok((await renameProfile(context, page, 'Mona of the Nile')) === 'true', 'person 1 renamed their profile')
  const second = await world.browser.newContext()
  report.ok((await signUp(context, await second.newPage(), world.two)) === 'true', 'person 2 signed up in an organisation of their own')
  world.one.orgId = orgOf(stacks.old, world.one.email)
  world.two.orgId = orgOf(stacks.old, world.two.email)
  report.ok(world.one.orgId !== world.two.orgId, 'the two are in different organisations')
  await scheduled(world, world.one.orgId)
  report.ok((await upload(stacks.old, `${world.one.orgId}/${context.stored.publication}.jpg`, JPEG)) === 200, 'a kept cover stands in the bucket beside its scheduled publication')
  const session = await sessionOf(world.first)
  report.ok(headerOf(session.access_token).alg === 'ES256', 'person 1 holds a ticket signed ES256 by the old service')
  world.one.id = session.user.id
  // two more browsers of person 2: one renewed in settling, one left alone until the way back
  for (const name of ['renewer', 'quiet']) {
    world[name] = await world.browser.newContext()
    await signIn(context, await world[name].newPage(), world.two)
  }
  // the page a person keeps open through the move (walk F)
  world.open = await world.first.newPage()
  await visit(context, world.open, '/settings')
  await controls(world)
  await ownIsReached(world)
}

/** Before anyone is paused: the site in use says it reaches our own database, and says so truthfully. */
async function ownIsReached(world) {
  const { context, stacks, report } = world
  const both = async () => {
    const { databaseAnswers, ownDatabaseAnswers } = await health(context)
    return `${databaseAnswers}/${ownDatabaseAnswers}`
  }
  report.ok((await both()) === 'true/true', 'supabase: health says both the database in use and our own answer')
  docker(['stop', `${stacks.new.project}-gateway-1`])
  await pause(16_000)
  report.ok((await both()) === 'true/false', 'with our gateway stopped, only our own database does not answer')
  await visit(context, world.page, '/overview')
  report.ok(path(world.page) === '/overview', 'and people go on using the site')
  docker(['start', `${stacks.new.project}-gateway-1`])
  const began = Date.now()
  await until('our database to answer again', async () => (await both()) === 'true/true', { ms: 40_000, every: 1000 })
  report.ok(true, `it answers again ${Math.round((Date.now() - began) / 1000)} s after the gateway is back`)
}

/** What the pause will be asked to stop does write now, so that its silence then means something. */
async function controls(world) {
  const { context, stacks, report } = world
  let before = digest(stacks.old)
  await world.first.request.post(world.action.url, { headers: world.action.headers, data: world.action.again('Nile Bakery Two') })
  report.ok(digest(stacks.old) !== before, 'the kept server action, sent again now, writes')
  before = digest(stacks.old)
  const status = await hookOnce(world, 'before-the-move')
  report.ok(status === 204 && digest(stacks.old) !== before, `a signed event from the engine is stored now (${status})`)
  before = digest(stacks.old)
  await fetch(`${context.siteUrl}/cdn-cgi/handler/scheduled`)
  await until('the minute to write', () => digest(stacks.old) !== before, { ms: 40_000, every: 2000 })
  report.ok(true, 'the minute and its queue write now')
}
