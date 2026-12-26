// The product as a person uses it, in a real browser, through both homes: the same words on every page, every press
// answered, a write heard by the page open beside it, and nothing in the browser's own list of troubles.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { test } from 'node:test'

import { makePerson } from './people.mjs'
import { DASHBOARD, ENGINE, HOMES } from './scene.mjs'

const { chromium } = createRequire(`${process.env.REHEARSAL_APP}/package.json`)('playwright-core')
const CHROME = process.env.UI_CHECK_CHROME ?? '/opt/pw-browsers/chromium-1243/chrome-linux64/chrome'
/** Each name in the rail, and the title of its page. */
const RAIL = { Engines: 'Engines', Workflows: 'Workflows', Processing: 'Processing', Servers: 'Servers', Publishing: 'Connect your social accounts', Team: 'Team', Billing: 'Billing', Settings: 'Settings', Help: 'Help', Overview: 'Overview' }

/** What a browser says of either home, and of the live site: the icon it asks for by itself, and React's own flaw on a slow load (ISSUES W-309). */
const KNOWN = [/\/favicon\.ico$/, /React error #418;.*args\[\]=HTML/]

/** A browser for which every name is one home, so no address of the real site can be asked, and what went wrong in it. */
async function openBrowser(home) {
  const browser = await chromium.launch({
    executablePath: CHROME,
    // Chromium keeps a socket under its temporary folder, and a socket's path has a longest length
    env: { ...process.env, TMPDIR: '/tmp' },
    args: [`--host-resolver-rules=MAP * ${HOMES[home].address}`, '--no-proxy-server'],
  })
  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 } })
  const troubles = []
  context.on('page', (page) => {
    const note = (trouble) => KNOWN.some((known) => known.test(trouble)) || troubles.push(`${page.url()}: ${trouble}`)
    page.on('console', (line) => line.type() === 'error' && note(`${line.text()} ${line.location().url}`))
    page.on('pageerror', (error) => note(String(error)))
    page.on('response', (answer) => answer.status() >= 400 && note(`${answer.status()} ${answer.url()}`))
    // a page left before its own preloads came gives them up itself
    page.on('requestfailed', (asked) => asked.failure()?.errorText !== 'net::ERR_ABORTED' && note(`${asked.failure()?.errorText} ${asked.url()}`))
  })
  return { browser, context, troubles }
}

async function signInAs(page, person) {
  const press = () => page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await page.goto(`https://${DASHBOARD}/login`)
  await page.getByLabel('Email address').fill(person.email)
  await page.locator('input[name=password]').fill('not-the-password-1')
  await press()
  await page.getByText('Invalid email or password.').waitFor()
  await page.locator('input[name=password]').fill(person.password)
  await press()
  await page.waitForURL(`https://${DASHBOARD}/overview`)
}

/** A page's words as a screen reader has them, without what names this person. */
async function words(page, person) {
  const said = await page.locator('main').ariaSnapshot()
  return said.replaceAll(person.email.split('@')[0], 'someone').replace(/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/g, 'an id')
}

/** Every page of the rail, moved to by pressing its name. */
async function walkTheRail(page, person) {
  const seen = {}
  for (const [name, title] of Object.entries(RAIL)) {
    await page.locator('aside').first().getByRole('link', { name, exact: true }).click()
    await page.locator('h1', { hasText: title }).first().waitFor()
    await page.waitForLoadState('networkidle')
    seen[name] = await words(page, person)
  }
  return seen
}

/** The person's name changed in the account: the action's own answer, and the rail drawn again with the new name. */
async function rename(page) {
  await page.goto(`https://${DASHBOARD}/account`)
  await page.getByLabel('Full name').fill('Someone Renamed')
  await page.getByRole('button', { name: 'Save' }).click()
  await page.getByText('Profile saved.').waitFor()
  await page.getByRole('button', { name: /^Someone Renamed/ }).waitFor()
}

/** An engine connected in one tab, and the page open in another that draws itself again because the room told it. */
async function connectWhileAnotherLooks(context, page) {
  const beside = await context.newPage()
  const socket = beside.waitForEvent('websocket', (one) => one.url().includes('/api/live/socket'))
  await beside.goto(`https://${DASHBOARD}/overview`)
  const told = (await socket).waitForEvent('framereceived', { predicate: ({ payload }) => String(payload).includes('connections'), timeout: 20_000 })
  await beside.getByText('No engine connected yet.').waitFor()
  await page.goto(`https://${DASHBOARD}/engines`)
  await page.getByRole('button', { name: 'Connect n8n' }).click()
  const form = page.getByRole('dialog')
  await form.locator('input[name=base_url]').fill(ENGINE)
  await form.locator('input[name=api_key]').fill('a key made up for a rehearsal')
  await form.getByRole('button', { name: /^Connect/ }).click()
  await told
  await beside.getByText('No engine connected yet.').waitFor({ state: 'detached' })
  await beside.close()
}

async function signOut(page) {
  await page.goto(`https://${DASHBOARD}/account`)
  await page.getByRole('button', { name: 'Sign out' }).click()
  await page.waitForURL(/\/login/)
  await page.goto(`https://${DASHBOARD}/overview`)
  assert.match(page.url(), /\/login$/)
}

const walked = {}
for (const home of ['worker', 'ovh']) {
  test(`through the home ${home}`, async (t) => {
    const { browser, context, troubles } = await openBrowser(home)
    try {
      const person = await makePerson()
      const page = await context.newPage()
      await t.test('a sign-in refused, then taken', () => signInAs(page, person))
      await t.test('every page of the rail', async () => { walked[home] = await walkTheRail(page, person) })
      await t.test('a name changed', () => rename(page))
      await t.test('a write heard by the page beside it', () => connectWhileAnotherLooks(context, page))
      await t.test('out again', () => signOut(page))
    } finally {
      await browser.close()
    }
    assert.deepEqual(troubles, [])
  })
}

test('both homes said the same on every page', () => {
  for (const name of Object.keys(RAIL)) assert.equal(walked.ovh[name], walked.worker[name], name)
})
