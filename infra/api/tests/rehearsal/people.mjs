// The people of a rehearsal: made in the stack's database by its own door, signed in by the product's own form.
import { randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'

import { DASHBOARD, HOMES, ask } from './scene.mjs'

const secret = (name) => new RegExp(`^${name}=(.*)$`, 'm').exec(readFileSync(process.env.UWU_STACK_SECRETS, 'utf8'))[1]

/** The database's gateway asked with the key that may do everything, and its answer read as JSON. */
export async function database(path, { method = 'GET', body } = {}) {
  const key = secret('SERVICE_ROLE_KEY')
  const answer = await fetch(`http://${process.env.UWU_GATEWAY}:8000${path}`, {
    method,
    headers: { apikey: key, authorization: `Bearer ${key}`, 'content-type': 'application/json', prefer: 'return=representation' },
    body: body && JSON.stringify(body),
  })
  const text = await answer.text()
  if (!answer.ok) throw new Error(`the database refused ${method} ${path.split('?')[0]}: ${answer.status} ${text.slice(0, 200)}`)
  return text && JSON.parse(text)
}

/** Someone who may sign in, with the organisation the sign-up trigger makes. Its name begins with `api-`. */
export async function makePerson() {
  const email = `api-${randomBytes(6).toString('hex')}@example.com`
  const password = randomBytes(18).toString('base64url')
  const { id } = await database('/auth/v1/admin/users', { method: 'POST', body: { email, password, email_confirm: true } })
  const [{ org_id: org }] = await database(`/rest/v1/memberships?user_id=eq.${id}&select=org_id`)
  return { id, email, password, org }
}

/** The cookies an answer sets, as a browser would send them back. */
export const cookiesOf = ({ headers }) =>
  (headers['set-cookie'] ?? []).map((line) => line.split(';')[0]).filter((pair) => !pair.endsWith('=')).join('; ')

/** The sign-in form as the page gives it to a browser without JavaScript, filled in and sent. */
export async function sendSignIn(home, { email, password }, headers = {}) {
  const page = await ask(HOMES[home], { path: '/login' })
  const form = new FormData()
  for (const [, name, value] of page.text.matchAll(/<input type="hidden" name="([^"]+)"(?: value="([^"]*)")?\/>/g)) {
    form.append(name, (value ?? '').replaceAll('&quot;', '"'))
  }
  form.append('email', email)
  form.append('password', password)
  const sent = new Response(form)
  return ask(HOMES[home], {
    path: '/login',
    method: 'POST',
    headers: { origin: `https://${DASHBOARD}`, 'content-type': sent.headers.get('content-type'), ...headers },
    body: Buffer.from(await sent.arrayBuffer()),
  })
}

/** A person's session, as the `cookie` header of whoever holds it. */
export async function signIn(home, person) {
  const answer = await sendSignIn(home, person)
  if (answer.status !== 303) throw new Error(`the sign-in was not taken: ${answer.status}`)
  return cookiesOf(answer)
}
