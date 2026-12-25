import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { readSettings } from './settings'

let folder: string
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'uwu-settings-'))
})
afterEach(() => rmSync(folder, { recursive: true, force: true }))

const put = (name: string, value: string): void => writeFileSync(join(folder, name), value)

describe('the settings of the app on our own server', () => {
  it('are one file each, its bytes the value', () => {
    put('TOKEN_ENCRYPTION_KEY', 'abc=')
    put('OWN_DATABASE', '{"url":"http://gateway:8000"}')
    expect(readSettings(folder)).toEqual({
      TOKEN_ENCRYPTION_KEY: 'abc=',
      OWN_DATABASE: '{"url":"http://gateway:8000"}',
    })
  })

  it('stop the start when one of them cannot be a value, naming it and never what is in it', () => {
    for (const value of ['', 'secret-one\n', 'secret\r\none', 'secret\0one', 'x'.repeat(65_537)]) {
      put('META_APP_SECRET', value)
      expect(() => readSettings(folder)).toThrow(/^the setting META_APP_SECRET /)
      if (value.includes('secret'))
        expect(() => readSettings(folder)).not.toThrow(/secret-one|one$/)
    }
  })

  it('stop the start for a name that is none, so a mistyped one is seen', () => {
    put('META_APP_SECRET.txt', 'x')
    expect(() => readSettings(folder)).toThrow('META_APP_SECRET.txt is no setting’s name')
  })

  it('leave out what a mount keeps for itself', () => {
    mkdirSync(join(folder, '..data'))
    put('.hidden', 'x')
    put('SENTRY_DSN', 'https://x')
    expect(Object.keys(readSettings(folder))).toEqual(['SENTRY_DSN'])
  })

  it('stop the start when the folder is not there', () => {
    expect(() => readSettings(join(folder, 'none'))).toThrow('ENOENT')
    chmodSync(folder, 0o700)
  })
})
