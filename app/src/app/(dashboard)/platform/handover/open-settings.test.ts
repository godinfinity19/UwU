import { spawnSync } from 'node:child_process'
import { createHash, generateKeyPairSync } from 'node:crypto'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { openLock } from './lock'
import { sealSettings } from './seal'

/** The server's opener, run as the server runs it, on a row the product's own function sealed. */

const SCRIPT = fileURLToPath(new URL('../../../../../../infra/api/open-settings.sh', import.meta.url))
const VALUES = { TOKEN_ENCRYPTION_KEY: 'vault+/key=', DOOR_TRIALS: ' two words\nand a line, قناة ' }
const NAMES = [...Object.keys(VALUES), 'X_CLIENT_ID']

const home = mkdtempSync(join(tmpdir(), 'handover-'))
const at = (name: string): string => join(home, name)
const keys = () => generateKeyPairSync('rsa', { modulusLength: 4096 })
let row = ''

beforeAll(async () => {
  const pair = keys()
  const spki = pair.publicKey.export({ type: 'spki', format: 'der' })
  const lock = await openLock(spki.toString('base64'), createHash('sha256').update(spki).digest('hex'))
  const sealed = await sealSettings({ lock, names: NAMES, values: VALUES, at: new Date() })
  if (!sealed.ok) throw new Error(sealed.why)
  row = sealed.text
  writeFileSync(at('private.pem'), pair.privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600 })
  writeFileSync(at('other.pem'), keys().privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600 })
})
afterAll(() => rmSync(home, { recursive: true, force: true }))

function open(folder: string, { text = row, key = 'private.pem' } = {}) {
  writeFileSync(at('row.json'), text)
  return spawnSync('sh', [SCRIPT, at(key), at('row.json'), at(folder)], { encoding: 'utf8' })
}
const changed = (edit: (value: Record<string, unknown>) => void): string => {
  const value = JSON.parse(row) as Record<string, unknown>
  edit(value)
  return JSON.stringify(value)
}
const leftovers = (): string[] => readdirSync(home).filter((name) => name.startsWith('.opening-'))

describe('open-settings.sh', () => {
  it('writes each value exactly, readable by its owner alone, and prints no value', () => {
    const run = open('out')
    expect(run.status, run.stderr).toBe(0)
    expect(statSync(at('out')).mode & 0o777).toBe(0o700)
    expect(readdirSync(at('out')).sort()).toEqual(['DOOR_TRIALS', 'TOKEN_ENCRYPTION_KEY'])
    for (const [name, value] of Object.entries(VALUES)) {
      expect(readFileSync(join(at('out'), name)).equals(Buffer.from(value))).toBe(true)
      expect(statSync(join(at('out'), name)).mode & 0o777).toBe(0o400)
      expect(run.stdout + run.stderr).not.toContain(value)
    }
    expect(run.stdout).toBe('TOKEN_ENCRYPTION_KEY opened\nDOOR_TRIALS opened\nX_CLIENT_ID absent\n')
  })

  it('fills a folder that is there and empty', () => {
    mkdirSync(at('empty'))
    chmodSync(at('empty'), 0o755)
    expect(open('empty').status).toBe(0)
    expect(statSync(at('empty')).mode & 0o777).toBe(0o700)
  })

  it('leaves a folder that holds something as it was', () => {
    mkdirSync(at('full'))
    writeFileSync(join(at('full'), 'DOOR_TRIALS'), 'mine')
    const run = open('full')
    expect(run.status).not.toBe(0)
    expect(run.stderr).toContain('holds something')
    expect(readdirSync(at('full'))).toEqual(['DOOR_TRIALS'])
    expect(readFileSync(join(at('full'), 'DOOR_TRIALS'), 'utf8')).toBe('mine')
  })

  it.each([
    ['another private key', { key: 'other.pem' }, 'another lock'],
    ['another version', { text: () => changed((v) => (v.v = 2)) }, 'version'],
    ['a name that leaves the folder', { text: () => changed((v) => (v.sealed = { '../escape': Object.values(v.sealed as object)[0] })) }, 'name'],
    ['a text that is not the row', { text: () => '{}' }, 'version'],
  ])('refuses %s and writes nothing', (_, options, words) => {
    const text = 'text' in options ? options.text() : undefined
    const run = open('refused', { ...options, text })
    expect(run.status).not.toBe(0)
    expect(run.stderr).toContain(words)
    expect(existsSync(at('refused'))).toBe(false)
    expect(existsSync(at('escape'))).toBe(false)
    expect(leftovers()).toEqual([])
  })

  it('leaves nothing half-opened when one value cannot be opened', () => {
    const run = open('half', { text: changed((v) => ((v.sealed as Record<string, string>).DOOR_TRIALS = 'AAAA')) })
    expect(run.status).not.toBe(0)
    expect(run.stderr).toContain('DOOR_TRIALS')
    expect(existsSync(at('half'))).toBe(false)
    expect(leftovers()).toEqual([])
  })
})
