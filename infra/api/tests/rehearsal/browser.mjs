// A real browser in the rehearsal, for which every name is one home, and the product's own way in and out of it.
import { createRequire } from 'node:module'

import { DASHBOARD, HOMES } from './scene.mjs'

const { chromium } = createRequire(`${process.env.REHEARSAL_APP}/package.json`)('playwright-core')
const CHROME = process.env.UI_CHECK_CHROME ?? '/opt/pw-browsers/chromium-1243/chrome-linux64/chrome'

/** What a browser says of either home, and of the live site: the icon it asks for by itself, and React's own flaw on a slow load (ISSUES W-309). */
const KNOWN = [/\/favicon\.ico$/, /React error #418;.*args\[\]=HTML/]

/** A browser for which every name is one home, so no address of the real site can be asked, and what went wrong in it. */
export async function openBrowser(home) {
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

export async function signInAs(page, person) {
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
