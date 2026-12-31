#!/usr/bin/env node
// Makes the gateway's two users at the hosting provider, each with a role that holds its own calls and nothing else.
//   node provider-users.mjs
// The provider's panel gives an extra user only a ready-made role, and none of those both orders and does nothing more, so the
// roles are made through its API. Only the account's owner may do that: they run this once, on their own computer. What they
// type goes to the provider's sign-in, is kept in memory alone and is never shown; no file is written.
import { randomUUID } from 'node:crypto'
import { createInterface } from 'node:readline/promises'
import { Writable } from 'node:stream'
import { fileURLToPath } from 'node:url'

const SIGN_IN = 'https://auth.contabo.com/auth/realms/contabo/protocol/openid-connect/token'
const API = 'https://api.contabo.com'
const INSTANCES = '/v1/compute/instances'
const [PAGE, MOST_PAGES, PATIENCE_MS] = [100, 50, 30_000]

/** Whom the gateway signs in as, and every call it makes as each (src/contabo.rs). */
export const USERS = {
  reader: {
    role: 'uwu-reader',
    calls: [
      ['READ', INSTANCES],
      ['READ', `${INSTANCES}/audits`],
      ['READ', '/v1/compute/images'],
    ],
  },
  orderer: {
    role: 'uwu-orderer',
    calls: [
      ['CREATE', INSTANCES],
      ['CREATE', `${INSTANCES}/{instanceId}/cancel`],
    ],
  },
}

class Refused extends Error {}

const sameAddress = (one, other) => one.toLowerCase() === other.toLowerCase()

function checkMailboxes(owner, { reader, orderer }) {
  for (const mailbox of [reader, orderer]) {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mailbox)) throw new Refused(`"${mailbox}" is not an e-mail address.`)
    if (sameAddress(mailbox, owner.user)) throw new Refused("The owner's own address cannot be one of the two users.")
  }
  if (sameAddress(reader, orderer)) throw new Refused('The two users need two different addresses.')
}

/** One request to the provider. A refusal is said by its number alone: its words may repeat what was sent. */
async function ask(fetch, what, address, request) {
  const signal = AbortSignal.timeout(PATIENCE_MS)
  const answer = await fetch(address, { ...request, redirect: 'error', signal }).catch((error) => {
    throw new Refused(`${what}: no answer from the provider (${error.name}).`)
  })
  if (!answer.ok) throw new Refused(`${what}: the provider did not accept it (${answer.status}).`)
  return answer.json().catch(() => {
    throw new Refused(`${what}: the provider's answer cannot be read.`)
  })
}

/** The provider's API as the owner, for the few minutes one sign-in lasts. */
async function signIn(fetch, { clientId, clientSecret, user, password }) {
  const form = { grant_type: 'password', client_id: clientId, client_secret: clientSecret, username: user, password }
  const { access_token: token } = await ask(fetch, 'Signing in as the owner', SIGN_IN, {
    method: 'POST',
    body: new URLSearchParams(form),
  })
  const headers = () => ({
    authorization: `Bearer ${token}`,
    'content-type': 'application/json',
    'x-request-id': randomUUID(),
  })
  return {
    async list(path) {
      const all = []
      for (let page = 1; page <= MOST_PAGES; page++) {
        const address = `${API}${path}?page=${page}&size=${PAGE}`
        const { data, _pagination: whole } = await ask(fetch, `Reading ${path}`, address, { headers: headers() })
        all.push(...data)
        // a page may hold fewer than were asked for, so its own count says when the list ends
        if (all.length >= whole.totalElements) return all
        if (data.length === 0) break
      }
      throw new Refused(`Reading ${path}: the list does not add up to its own count.`)
    },
    async make(path, body) {
      const request = { method: 'POST', headers: headers(), body: JSON.stringify(body) }
      const { data } = await ask(fetch, `Making "${body.name ?? body.email}"`, `${API}${path}`, request)
      return data[0]
    },
  }
}

/** A path with every placeholder written the same way, since the provider names them as it likes. */
const plain = (path) => path.replaceAll(/\{[^}]*\}/g, '{}')

/** "/v1/compute/instances": the kind of thing a path is about, which no name asked for here may be wider than. */
const kindOf = (path) => path.split('/').slice(0, 4).join('/')

/** The provider's name a call is asked under: its own, or else the nearest one above it that is about the same kind. */
function nameFor([action, path], offered) {
  const isAbove = (name) => `${plain(path)}/`.startsWith(`${plain(name)}/`) && kindOf(name) === kindOf(path)
  const covers = ({ apiName, actions }) => actions.includes(action) && isAbove(apiName)
  const [nearest] = offered.filter(covers).sort((one, other) => other.apiName.length - one.apiName.length)
  if (!nearest) throw new Refused(`The provider lists nothing that allows ${action} on ${path}. Nothing was made.`)
  return nearest.apiName
}

function roleFor({ role, calls }, offered, say) {
  const permissions = new Map()
  for (const call of calls) {
    const [action, path] = call
    const name = nameFor(call, offered)
    if (plain(name) !== plain(path)) say(`${action} on ${path} has no name of its own at the provider: it goes with ${name}.`)
    permissions.set(name, new Set([...(permissions.get(name) ?? []), action]))
  }
  return {
    name: role,
    admin: false,
    accessAllResources: true,
    permissions: [...permissions].map(([apiName, actions]) => ({ apiName, actions: [...actions] })),
  }
}

/** What a role allows, written so that two of them can be compared. */
const allowed = ({ admin, accessAllResources, permissions }) =>
  JSON.stringify([admin, accessAllResources, permissions.map(({ apiName, actions }) => `${apiName} ${[...actions].sort()}`).sort()])

/** The user as the provider has them already, or none. One who is there with another role is somebody else's. */
function standingUser(users, mailbox, role) {
  const user = users.find(({ email }) => sameAddress(email, mailbox))
  if (user && !(role && user.roles.length === 1 && user.roles[0].roleId === role.roleId)) {
    throw new Refused(`${mailbox} is a user at the provider already, with another role. Nothing was made.`)
  }
  return user
}

/** Everything that is to be made, settled before the first thing is. */
function plan(mailboxes, { offered, roles, users }, say) {
  return Object.entries(USERS).map(([who, user]) => {
    const role = roleFor(user, offered, say)
    const standing = roles.find(({ name }) => name === role.name)
    if (standing && allowed(standing) !== allowed(role)) {
      throw new Refused(`A role named ${role.name} is there already and allows something else. Nothing was made.`)
    }
    return { who, mailbox: mailboxes[who], role, standing, isThere: Boolean(standingUser(users, mailboxes[who], standing)) }
  })
}

export async function makeUsers({ owner, mailboxes, fetch, say }) {
  checkMailboxes(owner, mailboxes)
  const provider = await signIn(fetch, owner)
  const there = {
    offered: await provider.list('/v1/roles/api-permissions'),
    roles: await provider.list('/v1/roles'),
    users: await provider.list('/v1/users'),
  }
  for (const { who, mailbox, role, standing, isThere } of plan(mailboxes, there, say)) {
    const { roleId } = standing ?? (await provider.make('/v1/roles', role))
    for (const { apiName, actions } of role.permissions) say(`${role.name} may ${actions.join(' and ')} on ${apiName}.`)
    if (isThere) {
      say(`${mailbox} stands there already.`)
      continue
    }
    await provider.make('/v1/users', {
      firstName: 'uwu',
      lastName: who,
      email: mailbox,
      enabled: true,
      // a program signs in with a password alone; what it may do is the role's
      totp: false,
      locale: 'en',
      roles: [roleId],
    })
    say(`${mailbox} was made. The provider mails it a link to choose its password.`)
  }
}

/** Asks the owner for each value. A secret is not shown while it is typed or pasted. */
async function typed() {
  let hides = false
  const shown = new Writable({
    write(letters, _, done) {
      if (!hides) process.stdout.write(letters)
      done()
    },
  })
  const line = createInterface({ input: process.stdin, output: shown, terminal: true })
  const value = async (question, { secret = false } = {}) => {
    const answering = line.question(question)
    hides = secret
    const answer = (await answering).trim()
    hides = false
    if (secret) process.stdout.write('\n')
    if (!answer) throw new Refused('Nothing was typed. Nothing was made.')
    return answer
  }
  try {
    const owner = {
      clientId: await value('Client ID: '),
      clientSecret: await value('Client Secret (not shown): ', { secret: true }),
      user: await value('API User (the owner): '),
      password: await value('API Password (not shown): ', { secret: true }),
    }
    const mailboxes = {
      reader: await value('E-mail for the user that only reads: '),
      orderer: await value('E-mail for the user that orders: '),
    }
    return { owner, mailboxes }
  } finally {
    line.close()
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    await makeUsers({ ...(await typed()), fetch, say: console.log })
  } catch (error) {
    if (!(error instanceof Refused)) throw error
    console.error(error.message)
    process.exitCode = 1
  }
}
