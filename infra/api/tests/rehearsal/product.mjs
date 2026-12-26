// The product's own actions, pressed as its pages press them: by the id this build gave each, in a person's session.
import { readFileSync } from 'node:fs'

import { DASHBOARD, HOMES, ask } from './scene.mjs'

const MANIFEST = `${process.env.REHEARSAL_APP}/.next/server/server-reference-manifest.json`

/** The file that names the actions holds a key of this build as well, so nothing else of it is ever kept. */
export function idOf(action) {
  const { node } = JSON.parse(readFileSync(MANIFEST, 'utf8'))
  const id = Object.keys(node).find((one) => node[one].exportedName === action)
  if (!id) throw new Error(`this build has no action named ${action}`)
  return id
}

/** Arguments as this React writes them for the way: a form as parts named after its place, anything else as JSON. */
async function written({ args, form }) {
  if (!form) return { type: 'text/plain;charset=UTF-8', body: Buffer.from(JSON.stringify(args)) }
  const parts = new FormData()
  for (const [name, value] of Object.entries(form)) parts.append(`_1_${name}`, value)
  parts.append('0', '["$K1"]')
  const sent = new Response(parts)
  return { type: sent.headers.get('content-type'), body: Buffer.from(await sent.arrayBuffer()) }
}

/** Presses `action` on a page, with its arguments or with a form alone, and gives back what the action said. */
export async function press(home, { action, page, cookie, args = [], form }) {
  const { type, body } = await written({ args, form })
  const headers = { cookie, origin: `https://${DASHBOARD}`, accept: 'text/x-component', 'content-type': type, 'next-action': idOf(action) }
  const answer = await ask(HOMES[home], { path: page, method: 'POST', headers, body })
  // the first row names the row that holds what the action gave back
  const place = /^0:\{"a":"\$@(\w+)"/m.exec(answer.text)?.[1]
  const said = new RegExp(`^${place}:(.*)$`, 'm').exec(answer.text)?.[1]
  if (answer.status !== 200 || !said) throw new Error(`${action} was answered ${answer.status}: ${answer.text.slice(0, 200)}`)
  return JSON.parse(said)
}
