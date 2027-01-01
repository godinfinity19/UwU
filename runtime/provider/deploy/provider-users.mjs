#!/usr/bin/env node
// Makes the gateway's two users at the hosting provider, each with a role that holds its own calls and nothing else.
//   node provider-users.mjs
// The provider's panel gives an extra user only a ready-made role, and none of those both orders and does nothing more, so the
// roles are made through its API. Only the account's owner may do that: they run this once, on their own computer, in a terminal.
// What they type goes to the provider's sign-in, is kept in memory alone and is never shown; no file is written. The whole plan is
// said and waits for a yes, and what was made is read back.
import { randomUUID } from 'node:crypto'
import { realpathSync } from 'node:fs'
import { createInterface } from 'node:readline/promises'
import { Writable } from 'node:stream'
import { fileURLToPath } from 'node:url'

/** Where the provider signs a user in, and where it answers one who is signed in. */
const SIGN_IN = 'https://auth.contabo.com/auth/realms/contabo/protocol/openid-connect/token'
const API = 'https://api.contabo.com'
/** Where the provider keeps its servers, which it calls instances. */
const INSTANCES = '/v1/compute/instances'
/** How a list is read: a hundred at a time, fifty pages at the most, half a minute for each answer. */
const [PAGE, MOST_PAGES, PATIENCE_MS] = [100, 50, 30_000]

/** Whom the gateway signs in as, and every call it makes as each (src/contabo.rs). */
export const USERS = {
  reader: {
    role: 'uwu-reader',
    calls: [
      ['READ', INSTANCES],
      ['READ', `${INSTANCES}/{instanceId}`],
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

/**
 * What can be done to a server at the provider that neither user is for: to go into it, to stop it, to put an older disk back,
 * to move it or to change it. Each is looked for under a name of its own, which is what keeps it apart from the right to order.
 */
const NEVER_OURS = [
  'actions/resetPassword',
  'actions/rescue',
  'actions/stop',
  'actions/shutdown',
  'actions/restart',
  'snapshots',
  'snapshots/{snapshotId}/rollback',
  'regionChange',
  'upgrade',
].map((what) => ['CREATE', `${INSTANCES}/{instanceId}/${what}`])

/** Why it stops, in words; with the provider's number for it, where the provider was the one to refuse. */
class Refused extends Error {
  constructor(message, status) {
    super(message)
    this.status = status
  }
}

/** Two addresses that differ only in capital letters reach one mailbox. */
const sameAddress = (one, other) => one.toLowerCase() === other.toLowerCase()

/** What was typed is never repeated: a paste that slipped by one question may have put a secret there. */
function checkMailboxes(owner, { reader, orderer }) {
  for (const mailbox of [reader, orderer]) {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mailbox)) throw new Refused('One of the two e-mails is not an address.')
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
  if (!answer.ok) throw new Refused(`${what}: the provider did not accept it (${answer.status}).`, answer.status)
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
  // The provider wants a name of its own on every request, so each one is given a new one.
  const headers = () => ({
    authorization: `Bearer ${token}`,
    'content-type': 'application/json',
    'x-request-id': randomUUID(),
  })
  return {
    // Reads a whole list, page after page. One that does not match its own count is not used.
    async list(path) {
      const all = new Map()
      let count
      for (let page = 1; page <= MOST_PAGES; page++) {
        const address = `${API}${path}?page=${page}&size=${PAGE}`
        const answer = ask(fetch, `Reading ${path}`, address, { headers: headers() })
        const { data, _pagination: whole } = await answer.catch((error) => {
          // the provider's number for "no results were found": past the first page, and where nothing was counted, the end
          if (page > 1 && count === undefined && error.status === 404) return { data: [] }
          throw error
        })
        if (!Array.isArray(data)) throw new Refused(`Reading ${path}: the provider's answer is no list.`)
        count = whole?.totalElements ?? count
        const before = all.size
        for (const one of data) all.set(JSON.stringify(one), one)
        // a page may hold fewer than were asked for, and one list has no count: that one ends where a page brings nothing new
        if (all.size === (count ?? before)) return [...all.values()]
        if (all.size === before) break
      }
      throw new Refused(`Reading ${path}: the list does not add up to its own count.`)
    },
    // Makes a role or a user, and gives back what the provider says it made.
    async make(path, body) {
      const request = { method: 'POST', headers: headers(), body: JSON.stringify(body) }
      const { data } = await ask(fetch, `Making "${body.name ?? body.email}"`, `${API}${path}`, request)
      return data?.[0] ?? {}
    },
  }
}

/** A path with every placeholder written the same way, since the provider names them as it likes. */
const plain = (path) => path.replaceAll(/\{[^}]*\}/g, '{}')

/** "/v1/compute/instances": the name of the kind of thing a path is about. */
const kindOf = (path) => path.split('/').slice(0, 4).join('/')

/** Every name the provider offers for an action. */
const namesFor = (action, offered) => offered.filter(({ actions }) => actions.includes(action)).map(({ apiName }) => apiName)

/** The name that is for this call alone, where there is one. */
const ownName = ([action, path], offered) => namesFor(action, offered).find((name) => plain(name) === plain(path))

/**
 * The provider's name a call is asked under. A reading without a name of its own goes with the one for its whole kind. A write
 * never does: on a server, that one may set its password or start its rescue system.
 */
function nameFor(call, offered) {
  const own = ownName(call, offered)
  if (own) return own
  const [action, path] = call
  if (action === 'READ' && namesFor(action, offered).includes(kindOf(path))) return kindOf(path)
  throw new Refused(`The provider lists no name of its own for ${action} on ${path}, and a wider one is not asked for.`)
}

/** The role a user is to have, in the provider's words, and what is to be said of it before it is made. */
function roleFor({ role, calls }, offered) {
  const permissions = new Map()
  const lines = calls.map((call) => {
    const [action, path] = call
    const name = nameFor(call, offered)
    permissions.set(name, new Set([...(permissions.get(name) ?? []), action]))
    if (plain(name) === plain(path)) return `${action} on ${name}`
    return `${action} on ${path} has no name of its own: it goes with ${name}`
  })
  const allows = [...permissions].map(([apiName, actions]) => ({ apiName, actions: [...actions] }))
  return { lines, role: { name: role, admin: false, accessAllResources: true, permissions: allows } }
}

/** What a role allows, written so that two of them can be compared. The provider may leave out what it has nothing to say of. */
function allowed({ admin, accessAllResources, permissions }) {
  const each = (permissions ?? []).map(({ apiName, actions }) => `${apiName} ${[...(actions ?? [])].sort()}`)
  return JSON.stringify([admin, accessAllResources, each.sort()])
}

/**
 * What of one user stands at the provider: the role's number, or null, and whether the user is there. Anything of ours that is
 * not as it was asked for is a refusal: a role that allows something else, a user with other rights, somebody else with our role.
 */
function standing({ mailbox, role }, roles, users) {
  const found = roles.find(({ name }) => name === role.name)
  if (found && allowed(found) !== allowed(role)) throw new Refused(`The role ${role.name} at the provider allows something else.`)
  const roleId = found ? numberOf(found) : null
  const holds = ({ roles: held = [] }) => held.some((one) => one.roleId === roleId)
  const user = users.find(({ email }) => sameAddress(email, mailbox))
  if (user && (user.owner || user.roles?.length !== 1 || !holds(user))) {
    throw new Refused(`${mailbox} is a user at the provider with other rights than ${role.name}.`)
  }
  const stranger = users.find((one) => one !== user && holds(one))
  if (stranger) throw new Refused(`${stranger.email} holds the role ${role.name} too.`)
  return { roleId, isThere: Boolean(user) }
}

/** The provider's number for a role. A user is given its role by that number. */
function numberOf({ name, roleId }) {
  if (!Number.isInteger(roleId)) throw new Refused(`The provider gives no number for the role ${name ?? 'it made'}.`)
  return roleId
}

/** Reads which of the two roles and users stand at the provider already. */
async function lookAt(provider, wanted) {
  const roles = await provider.list('/v1/roles')
  const users = await provider.list('/v1/users')
  return wanted.map((one) => ({ ...one, ...standing(one, roles, users) }))
}

/** Makes what is still missing of one user: first the role, then the user who holds it. */
async function makeOne(provider, { who, mailbox, role, roleId, isThere }, asked) {
  // Written down before it is asked for: if the answer is lost, the message still says what may have been made.
  const make = (path, name, body) => {
    asked.push(name)
    return provider.make(path, body)
  }
  const held = roleId ?? numberOf(await make('/v1/roles', role.name, role))
  if (isThere) return
  await make('/v1/users', mailbox, {
    firstName: 'uwu',
    lastName: who,
    email: mailbox,
    enabled: true,
    // a program signs in with a password alone; what it may do is the role's
    totp: false,
    locale: 'en',
    roles: [held],
  })
}

/** Settles everything that is to be made, says it and has it agreed to, makes it, and reads it back through the same look. */
async function makeAll({ owner, mailboxes, fetch, say, agree }, asked) {
  checkMailboxes(owner, mailboxes)
  const provider = await signIn(fetch, owner)
  const offered = await provider.list('/v1/roles/api-permissions')
  const wanted = Object.entries(USERS).map(([who, user]) => ({ who, mailbox: mailboxes[who], ...roleFor(user, offered) }))
  const before = await lookAt(provider, wanted)
  for (const { mailbox, role, lines, isThere } of before) {
    say([`${mailbox}${isThere ? ', there already' : ''}, may only (${role.name}):`, ...lines].join('\n  '))
  }
  for (const call of NEVER_OURS.filter((one) => !ownName(one, offered))) {
    say(`Careful: the provider lists no name of its own for ${call.join(' on ')}. Ask it which right that takes before a yes.`)
  }
  if (before.every(({ isThere }) => isThere)) return say('Both stand at the provider as they should.')
  if (!(await agree())) throw new Refused('That was no yes.')
  for (const one of before) await makeOne(provider, one, asked)
  const after = await lookAt(provider, wanted)
  if (!after.every(({ isThere }) => isThere)) throw new Refused('The provider does not list what it was asked to make.')
  say('Both were made, and read back as they should be. The provider mails each a link to choose its password: a long one.')
}

/** Makes the two users. What stopped it says what had been asked for by then; a second run goes on from there. */
export async function makeUsers(order) {
  const asked = []
  try {
    await makeAll(order, asked)
  } catch (error) {
    if (!(error instanceof Refused)) throw error
    if (!asked.length) throw new Refused(`${error.message} Nothing was made.`)
    const wayOn = 'Choose no password for them yet. Once this is settled, start again: it goes on from here.'
    throw new Refused(`${error.message} Asked for already: ${asked.join(', ')}. ${wayOn}`)
  }
}

/** The terminal. Nothing typed into it is shown, whatever the question: a paste may hold more than the one answer. */
function openTerminal() {
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    throw new Refused('This is no terminal: what is typed here would show. Start it in PowerShell.')
  }
  const unseen = new Writable({ write: (_letters, _encoding, done) => done() })
  const line = createInterface({ input: process.stdin, output: unseen, terminal: true, historySize: 0 })
  // One typed line. Ctrl+C ends the program with a sentence.
  const answered = () => line.question('').catch(() => {
    throw new Refused('Stopped.')
  })
  return {
    async ask(question) {
      process.stdout.write(`${question}: `)
      const answer = (await answered()).trim()
      process.stdout.write('\n')
      if (!answer) throw new Refused('Nothing was typed. To paste, click the right mouse button.')
      return answer
    },
    close: () => line.close(),
  }
}

/** Asks the account's owner for everything, and makes the two users. */
async function run() {
  if (process.env.NODE_TLS_REJECT_UNAUTHORIZED === '0') {
    throw new Refused('NODE_TLS_REJECT_UNAUTHORIZED is 0 here, so nobody checks who answers. Take it out and start again.')
  }
  const terminal = openTerminal()
  try {
    console.log('Nothing you type or paste is shown.')
    const owner = {
      clientId: await terminal.ask('Client ID'),
      clientSecret: await terminal.ask('Client Secret'),
      user: await terminal.ask('API User (the owner)'),
      password: await terminal.ask('API Password'),
    }
    const mailboxes = {
      reader: await terminal.ask('E-mail for the user that only reads'),
      orderer: await terminal.ask('E-mail for the user that orders'),
    }
    const agree = async () => (await terminal.ask('Are both addresses right? Type yes to make them')).toLowerCase() === 'yes'
    await makeUsers({ owner, mailboxes, fetch, say: console.log, agree })
  } finally {
    terminal.close()
  }
}

/** Whether this file is the program that was started, by whatever link or letter case it was named. */
function isStarted() {
  const [, started] = process.argv
  return Boolean(started) && realpathSync.native(started) === realpathSync.native(fileURLToPath(import.meta.url))
}

if (isStarted()) {
  try {
    await run()
  } catch (error) {
    if (!(error instanceof Refused)) throw error
    console.error(error.message)
    process.exitCode = 1
  }
}
