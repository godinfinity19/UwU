/** What `infra/api/` says about this code, or says once more: its files are read here and held to it. */
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'
// not a dependency of ours: OpenNext, which builds the Worker, brings it, and the lockfile holds its version
import { parse } from 'yaml'

import { HANDED_NAMES } from '../src/app/(dashboard)/platform/handover/allowlist'
import { CONTABO_SECRET_NAMES } from '../src/lib/contabo/secrets'

import { LAST_WORD_MS, STOP_WITHIN_MS } from './limits'
import { AT_DOOR, COPIES, IN_APP, type Heavy } from './rooms'

const folder = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../infra/api')
const text = (file: string): string => readFileSync(path.join(folder, file), 'utf8')

interface Compose {
  readonly services: { readonly 'uwu-app': Record<string, unknown> }
  readonly networks: Record<string, Record<string, unknown>>
}
/** What the process is at rest without its heap, in MiB: its program, its threads' stacks, its sockets. */
const BESIDE_THE_HEAP = 70

const { services, networks } = parse(text('compose.yaml')) as Compose
const app = services['uwu-app']

describe('the container of the app on our own server', () => {
  it('is handed every setting the Worker hands over and the four sealed there from the start, no other', () => {
    const names = text('settings.names').match(/^[A-Z][A-Z0-9_]*$/gm)
    expect(names).toEqual([...HANDED_NAMES, ...CONTABO_SECRET_NAMES])
  })

  it('has longer to stop than the front lets what runs go on', () => {
    const grace = /^(\d+)s$/.exec(String(app.stop_grace_period))?.[1]
    expect(Number(grace) * 1_000).toBeGreaterThan(STOP_WITHIN_MS + LAST_WORD_MS)
  })

  it('has room for its heap at the fullest and for every body the front lets in, all at once', () => {
    const heap = Number(/--max-old-space-size=(\d+)/.exec(String(app.command))?.[1])
    const limit = Number(/^(\d+)m$/.exec(String(app.mem_limit))?.[1])
    const kinds = Object.keys(COPIES) as Heavy[]
    const bytes = kinds.reduce(
      (sum, kind) => sum + AT_DOOR[kind].all.places + IN_APP[kind].all.places * COPIES[kind],
      0,
    )
    expect(heap + BESIDE_THE_HEAP + bytes / 1024 / 1024).toBeLessThanOrEqual(limit)
    expect(app.memswap_limit).toBe(app.mem_limit)
  })

  it('opens no port on the machine, and stands at no door before install.sh has heard it answer', () => {
    expect(app.ports).toBeUndefined()
    expect(app.networks).toEqual(['data', 'out'])
    expect(networks.data).toMatchObject({ external: true })
    expect(Object.keys(networks)).toEqual(['data', 'out'])
  })

  it('has no name of its own for what the scripts name: two installs would share it', () => {
    expect(text('compose.yaml')).not.toMatch(/\$\{\w+:?-/)
  })

  it('has a first process of its own, so that an app that hangs can be ended and one that dies says why', () => {
    expect(app.command).toEqual(['uwu-run', 'node', expect.stringMatching(/^--max/), 'front.cjs'])
    expect(app.init).toBeUndefined()
    for (const [script, name] of [
      ['run.sh', 'uwu-run'],
      ['health.sh', 'uwu-health'],
    ]) {
      expect(text('Dockerfile')).toContain(`COPY --chmod=0755 ${script} /usr/local/bin/${name}\n`)
    }
  })

  it('has its own answer to its health check before Docker gives up on it', () => {
    const { timeout } = app.healthcheck as { readonly timeout: string }
    const within = /UWU_ANSWER_WITHIN:-(\d+)/.exec(text('health.sh'))?.[1]
    expect(Number(within)).toBeLessThan(Number(/^(\d+)s$/.exec(timeout)?.[1]))
  })

  it('runs as the user its settings are opened for', () => {
    const user = /^USER (\d+):\1$/m.exec(text('Dockerfile'))?.[1]
    expect(user).toBeDefined()
    expect(text('lib.sh')).toMatch(new RegExp(`^APP_USER=${user}\\b`, 'm'))
  })
})
