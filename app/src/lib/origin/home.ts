/**
 * Where the product's API runs: inside this Worker, or on our own server behind it. One Worker
 * setting says it, `API_HOME`, read on every request, so a change holds as soon as the Worker has
 * it: no deploy and no data moved. Anything but a readable `ovh` with a usable address is the
 * Worker, which can always answer.
 *
 * Framework-free and without zod: the Worker's entry bundles it.
 */

export type ApiHome =
  | { readonly at: 'worker'; readonly trouble: string | null }
  | { readonly at: 'ovh'; readonly address: string }

const BAD_WORD = 'API_HOME is neither "worker" nor "ovh": the API stays on the Worker'
const BAD_ADDRESS = 'API_ORIGIN_URL is missing or is no https origin: the API stays on the Worker'

const LOOPBACK: ReadonlySet<string> = new Set(['127.0.0.1', 'localhost', '[::1]'])

function settingOf(env: object, name: string): string {
  const value: unknown = Reflect.get(env, name)
  return value === undefined ? '' : String(value).trim()
}

/** An origin and nothing more, over TLS, or without it on this machine (a rehearsal). */
function readAddress(text: string): string | null {
  if (!URL.canParse(text)) return null
  const url = new URL(text)
  const isLocal = url.protocol === 'http:' && LOOPBACK.has(url.hostname)
  const isSafe = url.protocol === 'https:' || isLocal
  return isSafe && url.href === `${url.origin}/` ? url.origin : null
}

/** Where our own server is, whatever `API_HOME` says; null without a usable address. */
export const originAddressOf = (env: object): string | null =>
  readAddress(settingOf(env, 'API_ORIGIN_URL'))

/** The API's home as this Worker's settings say it, with what keeps them from being followed. */
export function readApiHome(env: object): ApiHome {
  const word = settingOf(env, 'API_HOME').toLowerCase()
  if (word === '' || word === 'worker') return { at: 'worker', trouble: null }
  if (word !== 'ovh') return { at: 'worker', trouble: BAD_WORD }
  const address = originAddressOf(env)
  return address ? { at: 'ovh', address } : { at: 'worker', trouble: BAD_ADDRESS }
}
