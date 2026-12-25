// A real browser and the few things a person does in it.
import { createRequire } from 'node:module'
import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

const COOKIE = 'sb-tzdrfyzlnicpwawgdtxv-auth-token'
const CHUNK = 3180

function chromeAt() {
  if (process.env.UWU_CHROME) return process.env.UWU_CHROME
  const root = '/opt/pw-browsers'
  const found = existsSync(root) && readdirSync(root).find((name) => /^chromium-\d+$/.test(name))
  return found ? join(root, found, 'chrome-linux64/chrome') : undefined
}

export async function openBrowser(context) {
  const { chromium } = createRequire(join(context.repo, 'app/package.json'))('playwright-core')
  return chromium.launch({ executablePath: chromeAt() })
}

export const sessionCookies = async (browser) => (await browser.cookies()).filter(({ name }) => name === COOKIE || name.startsWith(`${COOKIE}.`))

/** The session the browser holds, read from its cookie (and its chunks); null when there is none. */
export async function sessionOf(browser) {
  const parts = (await sessionCookies(browser)).sort((a, b) => a.name.localeCompare(b.name))
  if (!parts.length) return null
  const value = parts.map(({ value }) => value).join('')
  return JSON.parse(Buffer.from(value.slice('base64-'.length), 'base64url').toString())
}

/** Makes the browser's session look run out, so the next request renews it with its refresh ticket. */
export async function runOut(browser) {
  const session = await sessionOf(browser)
  const [{ domain, path, httpOnly, secure, sameSite, expires }] = await sessionCookies(browser)
  const value = `base64-${Buffer.from(JSON.stringify({ ...session, expires_at: Math.floor(Date.now() / 1000) - 10 })).toString('base64url')}`
  for (const { name } of await sessionCookies(browser)) await browser.clearCookies({ name })
  const names = value.length <= CHUNK ? [COOKIE] : Array.from({ length: Math.ceil(value.length / CHUNK) }, (_, i) => `${COOKIE}.${i}`)
  await browser.addCookies(names.map((name, i) => ({ name, value: value.slice(i * CHUNK, (i + 1) * CHUNK), domain, path, httpOnly, secure, sameSite, expires })))
}

export const path = (page) => new URL(page.url()).pathname

export async function visit(context, page, where) {
  await page.goto(`${context.siteUrl}${where}`, { waitUntil: 'domcontentloaded' })
  return path(page)
}

/** Waits for the form to say what became of it (`data-done`), and gives that word. */
export async function sent(form) {
  await form.locator('button[type=submit]').click()
  await form.locator('xpath=self::form[@data-done]').waitFor({ timeout: 20_000 })
  return form.getAttribute('data-done')
}

const formWith = (page, field) => page.locator(`form:has(input[name="${field}"])`)

export async function signUp(context, page, { name, email, password }) {
  await visit(context, page, '/signup')
  const form = formWith(page, 'terms')
  await form.locator('[name=name]').fill(name)
  await form.locator('[name=email]').fill(email)
  await form.locator('[name=password]').fill(password)
  await form.locator('[name=terms]').check()
  const done = await sent(form)
  await page.goto(await context.mail.linkTo(email), { waitUntil: 'domcontentloaded' })
  await page.waitForURL(`${context.siteUrl}/overview`, { timeout: 20_000 })
  return done
}

export async function signIn(context, page, { email, password }) {
  await visit(context, page, '/login')
  const form = formWith(page, 'password')
  await form.locator('[name=email]').fill(email)
  await form.locator('[name=password]').fill(password)
  await form.locator('button[type=submit]').click()
  await page.waitForURL(`${context.siteUrl}/overview`, { timeout: 20_000 })
}

export async function signOut(context, page) {
  await page.evaluate(() => fetch('/api/auth/signout', { method: 'POST' }))
  return visit(context, page, '/overview')
}

export async function renameOrg(context, page, name) {
  await visit(context, page, '/settings')
  const form = page.locator('form:has(input[name=slug])')
  await form.locator('[name=name]').fill(name)
  return sent(form)
}

export async function renameProfile(context, page, name) {
  await visit(context, page, '/account')
  const form = formWith(page, 'fullName')
  await form.locator('[name=fullName]').fill(name)
  return sent(form)
}
