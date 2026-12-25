import { constants, createHash, generateKeyPairSync, privateDecrypt } from 'node:crypto'

import { beforeAll, describe, expect, it } from 'vitest'

import { META_REQUIRED_NAMES } from '@/lib/meta/names'
import { PINTEREST_REQUIRED_NAMES } from '@/lib/pinterest/names'
import { SNAPCHAT_REQUIRED_NAMES } from '@/lib/snapchat/names'
import { TIKTOK_REQUIRED_NAMES } from '@/lib/tiktok/names'
import { VIMEO_REQUIRED_NAMES } from '@/lib/vimeo/names'
import { X_REQUIRED_NAMES } from '@/lib/x/names'
import { YOUTUBE_REQUIRED_NAMES } from '@/lib/youtube/names'

import { HANDED_NAMES, VAULT_KEY_NAME } from './allowlist'
import { openLock, pinnedLock, type Lock } from './lock'
import { sealSettings } from './seal'

/** the fingerprint the project's coordinator gave for the server's public key */
const PINNED = 'e711133691281e50f865254b97dd96b7f1900e0154c2dab51482e0ae825b2098'

const pair = generateKeyPairSync('rsa', { modulusLength: 4096 })
const spki = pair.publicKey.export({ type: 'spki', format: 'der' })
const fingerprint = createHash('sha256').update(spki).digest('hex')
const at = new Date('2026-12-24T20:00:00Z')

let lock: Lock
beforeAll(async () => {
  lock = await openLock(spki.toString('base64'), fingerprint)
})

const open = (sealed: string): string =>
  privateDecrypt({ key: pair.privateKey, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' }, Buffer.from(sealed, 'base64')).toString('utf8')
const seal = (values: Record<string, string>, names: readonly string[] = [VAULT_KEY_NAME, 'DOOR_TRIALS', 'X_CLIENT_ID']) => sealSettings({ lock, names, values, at })

describe('the pinned lock', () => {
  it('is the server’s key, by its fingerprint', async () => {
    expect((await pinnedLock()).fingerprint).toBe(PINNED)
  })

  it('is refused when the key and the fingerprint are not of each other', async () => {
    await expect(openLock(spki.toString('base64'), PINNED)).rejects.toThrow('fingerprint')
  })
})

describe('sealing the settings', () => {
  it('seals each value on its own, exactly, and lists what is not set', async () => {
    const vault = ' a key, with its spaces and a newline\n'
    const sealed = await seal({ [VAULT_KEY_NAME]: vault, DOOR_TRIALS: 'قناة', X_CLIENT_ID: '' })
    if (!sealed.ok) throw new Error(sealed.why)

    const text = JSON.parse(sealed.text) as { v: number; lock: string; at: string; sealed: Record<string, string>; absent: string[] }
    expect(Object.keys(text)).toEqual(['v', 'lock', 'at', 'sealed', 'absent'])
    expect(text).toMatchObject({ v: 1, lock: fingerprint, at: '2026-12-24T20:00:00.000Z', absent: ['X_CLIENT_ID'] })
    expect(open(text.sealed[VAULT_KEY_NAME]!)).toBe(vault)
    expect(open(text.sealed.DOOR_TRIALS!)).toBe('قناة')
    expect(sealed).toMatchObject({ handed: 2, known: 3 })
    expect(sealed.text).not.toContain('with its spaces')
  })

  it('carries nothing that is not named', async () => {
    const sealed = await seal({ [VAULT_KEY_NAME]: 'k', SUPABASE_SERVICE_ROLE_KEY: 'never' })
    if (!sealed.ok) throw new Error(sealed.why)
    expect(sealed.text).not.toContain('SUPABASE')
  })

  it('refuses to hand over anything without the vault key', async () => {
    expect(await seal({ DOOR_TRIALS: 'x' })).toEqual({ ok: false, why: 'no-vault-key' })
    expect(await seal({ [VAULT_KEY_NAME]: '' })).toEqual({ ok: false, why: 'no-vault-key' })
  })

  it('takes 446 bytes and refuses 447, counted in bytes and never cut', async () => {
    expect((await seal({ [VAULT_KEY_NAME]: 'k', DOOR_TRIALS: 'x'.repeat(446) })).ok).toBe(true)
    expect(await seal({ [VAULT_KEY_NAME]: 'k', DOOR_TRIALS: 'x'.repeat(447) })).toEqual({ ok: false, why: 'too-long' })
    expect(await seal({ [VAULT_KEY_NAME]: 'k', DOOR_TRIALS: 'ق'.repeat(224) })).toEqual({ ok: false, why: 'too-long' })
  })
})

describe('the allowlist', () => {
  it('holds every publishing app’s settings that are secrets', () => {
    const apps = [PINTEREST_REQUIRED_NAMES, SNAPCHAT_REQUIRED_NAMES, TIKTOK_REQUIRED_NAMES, VIMEO_REQUIRED_NAMES, X_REQUIRED_NAMES, YOUTUBE_REQUIRED_NAMES].flat()
    for (const name of [...apps, ...META_REQUIRED_NAMES.filter((n) => n !== 'META_APP_ID')]) expect(HANDED_NAMES).toContain(name)
  })

  it('holds no key of the database or of Cloudflare, and no name twice', () => {
    expect(HANDED_NAMES.filter((name) => /SUPABASE|CLOUDFLARE|CONTABO/.test(name))).toEqual([])
    expect(new Set(HANDED_NAMES).size).toBe(HANDED_NAMES.length)
    expect(HANDED_NAMES).toContain(VAULT_KEY_NAME)
  })
})
