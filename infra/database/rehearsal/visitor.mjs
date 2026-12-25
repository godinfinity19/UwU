#!/usr/bin/env node
// What a visitor can check while the moved database serves pages and sign-in (`DATABASE_PHASE=settling`), with no
// account and nothing written. One line a check; the first difference ends it with 1.
//
//   node infra/database/rehearsal/visitor.mjs https://uwumat9.com https://dashboard.uwumat9.com
//
// Needs the app's packages (app/node_modules) and a Chromium (UWU_CHROME).
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { openBrowser } from './lib/browser.mjs'

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')

/** The words the sign-in page says of a wrong password, in both languages, as the app holds them. */
function refusalWords() {
  const messages = readFileSync(join(repo, 'app/src/lib/messages.ts'), 'utf8')
  const [en, ar] = [...messages.matchAll(/'auth\.err\.credentials': '([^']+)'/g)].map(([, words]) => words)
  assert.ok(en && ar, 'the refusal words were not found in lib/messages.ts')
  return { en, ar }
}

async function healthOf(origins) {
  const answers = []
  for (const origin of origins) answers.push(await (await fetch(`${origin}/api/health`)).json())
  const [first] = answers
  for (const answer of answers) {
    assert.equal(answer.databasePhase, 'settling')
    assert.equal(answer.databaseAnswers, true)
    assert.equal(answer.ownDatabaseAnswers, true)
    assert.equal(answer.commit, first.commit, 'the two hosts run different builds')
  }
  return `health on ${origins.length} hosts: settling, the database answers, commit ${first.commit}`
}

async function withPage(browser, locale, origin, work) {
  const context = await browser.newContext()
  await context.addCookies([{ name: 'rf_locale_v2', value: locale, url: origin }])
  try {
    return await work(await context.newPage())
  } finally {
    await context.close()
  }
}

async function publicPage(browser, site, path, words) {
  return withPage(browser, 'en', site, async (page) => {
    const answer = await page.goto(`${site}${path}`, { waitUntil: 'domcontentloaded' })
    assert.equal(answer.status(), 200)
    await page.locator('h1').first().waitFor()
    if (words) assert.ok((await page.locator('body').innerText()).includes(words), `no "${words}" on ${path}`)
    return `${path} opens (200)${words ? ` and names ${words}` : ''}`
  })
}

async function signedOutOverview(browser, dashboard) {
  return withPage(browser, 'en', dashboard, async (page) => {
    await page.goto(`${dashboard}/overview`, { waitUntil: 'domcontentloaded' })
    assert.equal(new URL(page.url()).pathname, '/login')
    return 'a signed-out /overview ends at /login'
  })
}

async function wrongPassword(browser, dashboard, locale, words) {
  return withPage(browser, locale, dashboard, async (page) => {
    await page.goto(`${dashboard}/login`, { waitUntil: 'networkidle' })
    const form = page.locator('form:has(input[name=password])')
    await form.locator('[name=email]').fill(`nobody-${Date.now().toString(36)}@example.test`)
    await form.locator('[name=password]').fill('not-anyones-password')
    await form.locator('button[type=submit]').click()
    await page.getByText(words).waitFor({ timeout: 20_000 })
    return `/login refuses a made-up address and password in ${locale}: "${words}"`
  })
}

async function badMailLink(browser, dashboard) {
  return withPage(browser, 'en', dashboard, async (page) => {
    const answer = await page.goto(`${dashboard}/auth/verify?token=not-a-token&type=signup`, { waitUntil: 'domcontentloaded' })
    assert.equal(answer.status(), 200)
    const url = new URL(page.url())
    assert.equal(`${url.pathname}?${url.searchParams}`, '/login?error=auth_callback')
    return 'a bad mail token ends at the sign-in page, which says the link failed'
  })
}

async function held(dashboard, path) {
  const answer = await fetch(`${dashboard}${path}`, { method: 'POST', body: '{}', redirect: 'manual' })
  assert.equal(answer.status, 503)
  return `POST ${path} is held (503)`
}

async function main(site, dashboard) {
  const words = refusalWords()
  const browser = await openBrowser({ repo })
  const checks = [
    () => healthOf([...new Set([site, dashboard])]),
    () => publicPage(browser, site, '/'),
    () => publicPage(browser, site, '/privacy', 'OVHcloud'),
    () => publicPage(browser, site, '/pricing'),
    () => signedOutOverview(browser, dashboard),
    () => wrongPassword(browser, dashboard, 'en', words.en),
    () => wrongPassword(browser, dashboard, 'ar', words.ar),
    () => badMailLink(browser, dashboard),
    () => held(dashboard, '/api/hooks/runs/x'),
    () => held(dashboard, '/api/ops/agent'),
    () => held(dashboard, '/api/ops/hosting'),
  ]
  try {
    for (const check of checks) console.log(`ok   ${await check()}`)
    return 0
  } catch (error) {
    console.log(`FAIL ${error.message.split('\n')[0]}`)
    return 1
  } finally {
    await browser.close()
  }
}

const [site, dashboard] = process.argv.slice(2).map((address) => address?.replace(/\/+$/, ''))
if (!site || !dashboard) {
  console.error('usage: visitor.mjs <site> <dashboard>')
  process.exit(2)
}
process.exit(await main(site, dashboard))
