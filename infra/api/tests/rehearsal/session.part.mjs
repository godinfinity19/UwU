// Whose the session is, asked of a real browser through both homes: the dashboard's host keeps it and no other host of
// the zone is ever sent it, every way in and out of it works, and one of the older kind opens nothing.
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { test } from 'node:test'

import { openBrowser, signInAs } from './browser.mjs'
import { database, makePerson } from './people.mjs'
import { DASHBOARD, HOMES, SITE, docker } from './scene.mjs'

const SESSION = /^__Host-uwu_session(\.\d+)?$/
const ORG = '__Host-uwu_org'
/** The names both cookies had, when they were the whole zone's. */
const BEFORE = { session: 'sb-tzdrfyzlnicpwawgdtxv-auth-token', org: 'rf_org' }
/** Any other host of the zone. */
const NEIGHBOUR = `another-host.${SITE}`

const onDashboard = (path) => `https://${DASHBOARD}${path}`
const onSite = (path) => `https://${SITE}${path}`

/** The names of the cookies the browser sends with an address, from the request it really makes. */
async function sentTo(context, address) {
  const page = await context.newPage()
  const [asked] = await Promise.all([page.waitForRequest((one) => one.isNavigationRequest()), page.goto(address)])
  const { cookie = '' } = await asked.allHeaders()
  await page.close()
  return cookie.split('; ').filter(Boolean).map((pair) => pair.split('=')[0]).sort()
}

const heldBy = async (context, name) => (await context.cookies()).filter((one) => (typeof name === 'string' ? one.name === name : name.test(one.name)))

/** Each is the dashboard's host's alone (no leading dot), sent over TLS only, and out of a page's reach. */
function assertTheDashboards(cookies) {
  assert.ok(cookies.length > 0)
  for (const { name, domain, path, secure, httpOnly, sameSite } of cookies)
    assert.deepEqual({ name, domain, path, secure, httpOnly, sameSite }, { name, domain: DASHBOARD, path: '/', secure: true, httpOnly: true, sameSite: 'Lax' })
}

/** An invitation to one person's organisation, as the team page writes it. */
async function invite(host, guest) {
  const token = randomBytes(24).toString('base64url')
  await database('/rest/v1/invitations', { method: 'POST', body: { org_id: host.org, email: guest.email, role: 'member', token, invited_by: host.id } })
  return token
}

/** One line asked of the database as its owner: what the sign-in service keeps is behind none of its doors. */
const askOwner = (sql) =>
  docker('exec', 'uwu-database-db-1', 'psql', '-qAtX', '-U', 'postgres', '-h', '/var/run/postgresql', '-d', 'postgres', '-c', sql)

/** The link of the sign-in mail that was asked for: the stack sends no mail, so its code is read where it is kept. */
function mailedLink(person) {
  const token = askOwner(`select recovery_token from auth.users where id = '${person.id}'`)
  assert.match(token, /^pkce_/)
  return onDashboard(`/auth/verify?${new URLSearchParams({ token, type: 'magiclink', redirect_to: onDashboard('/auth/callback') })}`)
}

for (const home of Object.keys(HOMES)) {
  test(`through the home ${home}`, async (t) => {
    const person = await makePerson()
    const { browser, context } = await openBrowser(home)
    const page = await context.newPage()
    let session
    try {
      await t.test('a sign-in leaves a session that is the dashboard’s alone', async () => {
        await signInAs(page, person)
        session = await heldBy(context, SESSION)
        assertTheDashboards(session)
        assert.doesNotMatch(await page.evaluate(() => document.cookie), /uwu_session/)
      })

      await t.test('it goes with a request to the dashboard, and with none to another host of the zone', async () => {
        await context.addCookies([{ name: 'of-the-zone', value: '1', domain: `.${SITE}`, path: '/', secure: true }])
        const ours = session.map(({ name }) => name).sort()
        assert.deepEqual((await sentTo(context, onDashboard('/overview'))).filter((name) => SESSION.test(name)), ours)
        for (const address of [`https://${NEIGHBOUR}/`, onSite('/'), onSite('/pricing')]) {
          const sent = await sentTo(context, address)
          // the zone's own cookie went, so the browser did send this host what it may
          assert.ok(sent.includes('of-the-zone'), address)
          assert.deepEqual(sent.filter((name) => name.startsWith('__Host-')), [], address)
        }
        assert.deepEqual(await heldBy(context, SESSION), session)
      })

      await t.test('an invitation opened on the site is taken on the dashboard, and the organisation it opens is kept there', async () => {
        const other = await makePerson()
        const token = await invite(other, person)
        await page.goto(onSite(`/invite/${token}`))
        assert.equal(page.url(), onDashboard(`/invite/${token}`))
        await page.getByRole('button', { name: 'Accept and join' }).click()
        await page.waitForURL(onDashboard('/overview'))
        const kept = await heldBy(context, ORG)
        assertTheDashboards(kept)
        assert.equal(kept[0].value, other.org)
      })

      await t.test('the way out takes both back', async () => {
        await page.goto(onDashboard('/account'))
        await page.getByRole('button', { name: 'Sign out' }).click()
        await page.waitForURL(/\/login/)
        assert.deepEqual(await heldBy(context, /^__Host-/), [])
      })

      await t.test('the link of a sign-in mail opens a session of the same kind', async () => {
        await page.getByRole('tab').nth(1).click()
        await page.locator('input[name=password]').waitFor({ state: 'detached' })
        await page.getByLabel('Email address').fill(person.email)
        await page.locator('form:has(input[name=email]) button[type=submit]').click()
        await page.locator('form[data-done=true]').waitFor()
        await page.goto(mailedLink(person))
        await page.waitForURL(onDashboard('/overview'))
        const held = await heldBy(context, /^__Host-/)
        assertTheDashboards(held)
        assert.deepEqual(held.filter(({ value }) => !value), [], 'what is spent leaves no empty cookie behind')
      })

      await t.test('a session under the name it had opens nothing, and either host takes it back', async () => {
        session = await heldBy(context, SESSION)
        const zone = { domain: `.${SITE}`, path: '/', secure: true, sameSite: 'Lax' }
        const older = session.map(({ name, value }) => ({ name: name.replace('__Host-uwu_session', BEFORE.session), value }))
        for (const at of [onDashboard('/overview'), onSite('/')]) {
          await context.clearCookies()
          await context.addCookies([...older, { name: BEFORE.org, value: person.org }].map((one) => ({ ...one, ...zone })))
          await page.goto(at)
          if (at.includes(DASHBOARD)) assert.match(page.url(), /\/login/)
          assert.deepEqual(await context.cookies(), [], at)
        }
      })

      await t.test('one ended in the database opens nothing more, whatever its browser still holds', async () => {
        await context.addCookies(session)
        await page.goto(onDashboard('/overview'))
        assert.equal(page.url(), onDashboard('/overview'))
        askOwner(`delete from auth.sessions where user_id = '${person.id}'`)
        await page.goto(onDashboard('/overview'))
        assert.match(page.url(), /\/login/)
      })
    } finally {
      await browser.close()
    }
  })
}
