// Every kind of answer, asked of both homes: what a person gets through our own server is what the Worker gives.
import assert from 'node:assert/strict'
import { before, test } from 'node:test'

import { makePerson, sendSignIn, signIn } from './people.mjs'
import { DASHBOARD, HOMES, SITE, ask } from './scene.mjs'

/** What changes from one answer to the next in either home: the connection's own, and as much of the head as React had by then. */
const LOOSE = new Set(['date', 'connection', 'keep-alive', 'transfer-encoding', 'via', 'link'])

/**
 * What Next's own server says and OpenNext's does not: a length, and on a redirect the middleware gives, a line of
 * text and the headers of next.config.mjs. Nothing of the Worker's may be missing or read otherwise.
 */
const ADDED = new Set(['content-length', 'content-type', 'permissions-policy', 'referrer-policy', 'strict-transport-security', 'x-content-type-options', 'x-frame-options'])

const FLIGHT = /self\.__next_f\.push\(\[1,"((?:[^"\\]|\\.)*)"\]\)/g

/** What React numbers, times or names anew in every answer, each written as one word. */
const steadyRow = (row) =>
  row
    .replace(/^[0-9a-f]+:/, '')
    .replace(/\$L?[0-9a-f]+(?=")/g, '$')
    .replace(/"loadedAt":"[^"]+"/g, '"loadedAt":"now"')
    .replace(/"[\w-]{21}[hmv]"/g, '"this request"')

/** What a page is built from, joined first: the two homes cut the stream at other places. */
const flightOf = (text) => [...text.matchAll(FLIGHT)].map(([, piece]) => JSON.parse(`"${piece}"`)).join('')

function comparable({ status, headers, text }) {
  const nonce = /'nonce-([^']+)'/.exec(headers['content-security-policy'] ?? '')?.[1]
  const steady = (words) => (nonce ? String(words).replaceAll(nonce, 'NONCE') : String(words))
  const kept = Object.entries(headers).filter(([name]) => !LOOSE.has(name))
  return {
    status,
    headers: Object.fromEntries(kept.map(([name, value]) => [name, steady(value)])),
    rows: steady(flightOf(text) || text).split('\n').map(steadyRow).sort(),
  }
}

/** Both homes asked the same, and nothing found different but what `ADDED` names. Gives back both answers. */
async function sameInBoth(request, { body = true } = {}) {
  const answers = { ovh: await ask(HOMES.ovh, request), worker: await ask(HOMES.worker, request) }
  const [ours, theirs] = [comparable(answers.ovh), comparable(answers.worker)]
  assert.equal(ours.status, theirs.status)
  for (const [name, value] of Object.entries(ours.headers)) {
    if (!(name in theirs.headers) && ADDED.has(name)) delete ours.headers[name]
    else assert.equal(value, theirs.headers[name], `the header ${name}`)
  }
  assert.deepEqual(Object.keys(ours.headers).sort(), Object.keys(theirs.headers).sort())
  if (body) assert.deepEqual(ours.rows, theirs.rows)
  return answers
}

let person, cookie
before(async () => {
  person = await makePerson()
  cookie = await signIn('ovh', person)
})

test('each home says which one it is, and that the same database answers', async () => {
  for (const home of ['ovh', 'worker']) {
    const health = JSON.parse((await ask(HOMES[home], { path: '/api/health' })).text)
    assert.deepEqual([health.status, health.servedBy, health.databasePhase, health.databaseAnswers], ['ok', home, 'own', true])
  }
})

test('the site itself is the Worker\'s in both homes', async () => {
  for (const home of Object.values(HOMES)) {
    assert.equal(JSON.parse((await ask(home, { host: SITE, path: '/api/health' })).text).servedBy, 'worker')
  }
  await sameInBoth({ host: SITE, path: '/' })
})

test('pages of someone signed in, whichever home the session was made in', async (t) => {
  const pages = ['/overview', '/engines', '/workflows', '/workflows/long-to-shorts', '/runs', '/servers', '/publishing', '/team', '/billing', '/settings', '/account', '/help']
  for (const path of pages) {
    await t.test(path, async () => {
      const { ovh } = await sameInBoth({ path, headers: { cookie } })
      assert.equal(ovh.status, 200)
      assert.match(ovh.text, new RegExp(person.email))
    })
  }
  const other = await signIn('worker', person)
  assert.equal((await ask(HOMES.ovh, { path: '/overview', headers: { cookie: other } })).status, 200)
})

test('what the browser asks as it moves from page to page', async () => {
  for (const extra of [{}, { 'next-router-prefetch': '1' }]) {
    const { ovh } = await sameInBoth({ path: '/runs', headers: { cookie, rsc: '1', ...extra } })
    assert.match(ovh.headers['content-type'], /^text\/x-component/)
  }
})

test('a sign-in refused and a sign-in taken, by the form itself', async () => {
  for (const home of ['ovh', 'worker']) {
    const no = await sendSignIn(home, { ...person, password: 'not-the-password-1' })
    assert.equal(no.status, 200)
    assert.match(no.text, /Incorrect email or password|email or password/i)
    assert.equal(no.headers['set-cookie'], undefined)
    const yes = await sendSignIn(home, person)
    assert.equal(yes.status, 303)
    assert.match(yes.headers.location, /^https:\/\/dashboard\.uwumat9\.com\/overview$/)
    assert.match(yes.headers['set-cookie'].join(), /^__Host-uwu_session=base64-[^;]+; Path=\/; Expires=[^;]+; Max-Age=\d+; Secure; HttpOnly; SameSite=lax$/)
  }
})

test('a way out of the session: every cookie of it is taken back', async () => {
  const { ovh } = await sameInBoth({ path: '/api/auth/signout', method: 'POST', headers: { cookie: '__Host-uwu_session.0=a; __Host-uwu_session.1=b' } })
  assert.equal(ovh.status, 200)
})

test('redirects: to the sign-in, to the site, to the dashboard, to the bare name', async (t) => {
  const asked = [
    [{ path: '/' }, 302, '/overview'],
    [{ path: '/overview' }, 307, '/login'],
    [{ path: '/sitemap.xml' }, 302, `https://${SITE}/sitemap.xml`],
    [{ host: SITE, path: '/overview?tab=a%20b' }, 302, `https://${DASHBOARD}/overview?tab=a+b`],
    [{ path: '/auth/callback?code=abc' }, 307, `https://${DASHBOARD}/login?error=auth_callback`],
    [{ host: SITE, path: '/auth/callback?code=abc' }, 302, `https://${DASHBOARD}/auth/callback?code=abc`],
    [{ host: `www.${SITE}`, path: '/engines' }, 301, `https://${SITE}/engines`],
  ]
  for (const [request, status, location] of asked) {
    await t.test(`${request.host ?? DASHBOARD}${request.path}`, async () => {
      const { ovh } = await sameInBoth(request, { body: false })
      assert.equal(ovh.status, status)
      assert.equal(ovh.headers.location, location)
    })
  }
})

test('errors: a page and a door that are not there, an action from another release, one from another site', async () => {
  assert.equal((await sameInBoth({ path: '/nothing-here' })).ovh.status, 404)
  const run = await sameInBoth({ path: '/api/clips/11111111-1111-4111-8111-111111111111', headers: { cookie } })
  assert.equal(JSON.parse(run.ovh.text).ok, false)
  assert.equal((await sameInBoth({ path: '/api/internal/health', method: 'POST' })).ovh.status, 404)
  const action = { path: '/login', method: 'POST', body: '[]' }
  const headers = { 'content-type': 'text/plain;charset=UTF-8', 'next-action': '0'.repeat(42) }
  for (const home of ['ovh', 'worker']) {
    const old = await ask(HOMES[home], { ...action, headers: { ...headers, origin: `https://${DASHBOARD}` } })
    assert.deepEqual([old.status, old.headers['x-nextjs-action-not-found']], [404, '1'])
    assert.equal((await ask(HOMES[home], { ...action, headers: { ...headers, origin: 'https://elsewhere.example' } })).status, 500)
  }
})

test('a file of the site: whole, asked about, and not there', async () => {
  const { ovh } = await sameInBoth({ path: '/brand/logo-96.png' })
  assert.equal(ovh.headers['content-type'], 'image/png')
  assert.equal((await sameInBoth({ path: '/login', method: 'HEAD' })).ovh.body.length, 0)
  const again = await sameInBoth({ path: '/brand/logo-96.png', headers: { 'if-none-match': ovh.headers.etag } })
  assert.equal(again.ovh.status, 304)
  // a file of another release: our server says so in a line, the Worker with the page of the 404
  assert.equal((await ask(HOMES.ovh, { path: '/_next/static/chunks/of-another-release.js' })).status, 404)
})

test('addresses written badly, and what a visitor writes in our own words', async (t) => {
  for (const path of ['/%zz', '/overview/../login', '//evil.example/x', '/login?a=1&a=2&b=%20x+y']) {
    await t.test(path, () => sameInBoth({ path }))
  }
  await t.test('headers that would speak for the visitor', async () => {
    const headers = { 'x-forwarded-host': 'evil.example', 'x-forwarded-proto': 'http', forwarded: 'host=evil.example', 'x-uwu-passage': 'mine', 'x-uwu-origin': 'mine', 'cf-connecting-ip': '192.0.2.9' }
    const { ovh } = await sameInBoth({ path: '/overview', headers })
    assert.equal(ovh.headers.location, '/login')
    assert.doesNotMatch(JSON.stringify(ovh.headers) + ovh.text, /evil\.example/)
  })
})
