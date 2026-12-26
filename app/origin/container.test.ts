/** What `infra/api/` says about this code, or says once more: its files are read here and held to it. */
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import ts from 'typescript'
import { describe, expect, it } from 'vitest'
// not a dependency of ours: OpenNext, which builds the Worker, brings it, and the lockfile holds its version
import { parse } from 'yaml'

import * as env from '../src/lib/env'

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

/**
 * Every setting `lib/env.ts` asks for. Each of its readers is run with nothing set and again with everything set, since a
 * reader may stop at the first setting it misses, or go on to another only once one is on.
 */
function settingsAsked(): string[] {
  const asked = new Set<string>()
  const ours = process.env
  try {
    for (const value of [undefined, '1']) {
      process.env = new Proxy({} as NodeJS.ProcessEnv, {
        get: (_, name) => {
          asked.add(String(name))
          return value
        },
      })
      for (const reader of Object.values(env)) {
        try {
          ;(reader as () => unknown)()
        } catch {
          // a reader refuses a value that is not one, after it has asked for it
        }
      }
    }
  } finally {
    process.env = ours
  }
  return [...asked]
}

/**
 * Never this server's: Supabase's door, what the build writes into itself, what no customer's home turns on, and where
 * requests are sent, which the Worker's gate decides and the public site, served there, tells its readers.
 */
const NOT_SET_HERE = [
  'API_HOME',
  'NEXT_PUBLIC_SUPABASE_URL',
  'NEXT_PUBLIC_SUPABASE_ANON_KEY',
  'SUPABASE_SERVICE_ROLE_KEY',
  'NEXT_PUBLIC_BUILD_SHA',
  'AGENT_PROGRAM',
  'UWU_DESIGN_PREVIEW',
  'ALLOW_TEST_GRANTS',
]

/** What reaches the app without being sealed here, each read from the file that gives it. */
function settingsGivenOtherwise(): string[] {
  const file = path.join(folder, '../../app/wrangler.production.jsonc')
  const production = ts.parseConfigFileTextToJson(file, readFileSync(file, 'utf8')).config as {
    readonly vars: object
  }
  const composed = [...text('hand-settings.sh').matchAll(/^put ([A-Z_]+) /gm)]
  const written = [...text('settings.env.example').matchAll(/^([A-Z_]+)=/gm)]
  const imaged = [...text('Dockerfile').matchAll(/^ENV (.+)$/gm)].flatMap(([, line]) => [
    ...String(line).matchAll(/([A-Z_]+)=/g),
  ])
  return [
    ...Object.keys(production.vars),
    ...[...composed, ...written, ...imaged].map(([, name]) => String(name)),
  ]
}

describe('the container of the app on our own server', () => {
  it('is handed, sealed, every setting the code reads that nothing else gives it, and no other', () => {
    const elsewhere = new Set([...NOT_SET_HERE, ...settingsGivenOtherwise()])
    const sealed = text('settings.names').match(/^[A-Z][A-Z0-9_]*$/gm) ?? []
    expect([...sealed].sort()).toEqual(
      settingsAsked()
        .filter((name) => !elsewhere.has(name))
        .sort(),
    )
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
