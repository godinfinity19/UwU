// The Worker's half of the signature, for whoever stands at our server's door without having come through the site. It is
// the app's own code, bundled here.
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { basename } from 'node:path'

const { REHEARSAL_APP: APP, REHEARSAL_DIR: WORK } = process.env
const { bundle } = await import(`${APP}/origin/bundle.ts`)

async function fromApp(file) {
  const bundled = `${WORK}/${basename(file, '.ts')}.cjs`
  await bundle(`${APP}/src/lib/origin/${file}`, bundled)
  return createRequire(import.meta.url)(bundled)
}
const { noteKey } = await fromApp('note.ts')
const { writePassage } = await fromApp('passage.ts')

const SECRET = Buffer.from(readFileSync(`${WORK}/vault-key`, 'utf8'), 'base64')
const VISITOR = { scheme: 'https', address: '203.0.113.14', country: 'EG', unwraps: false }

/**
 * The passage of one request, as the Worker writes it. `now`, `secret` and `door` are for one it would not write: an old
 * one, one under another key, or one made for the other door.
 */
export async function passageFor({ host, method = 'GET', path }, { now = Date.now(), secret = SECRET, door = 'forward', ...claims } = {}) {
  return writePassage(await noteKey(secret, door), { host, ...VISITOR, ...claims }, { method, target: path, now })
}
