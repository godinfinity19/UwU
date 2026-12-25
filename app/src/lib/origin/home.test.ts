import { describe, expect, it } from 'vitest'

import { readApiHome } from './home'

const ADDRESS = 'https://origin.example.com'
const WORKER = { at: 'worker', trouble: null }

describe('where the API runs', () => {
  it('is the Worker while nothing says otherwise', () => {
    expect(readApiHome({})).toEqual(WORKER)
    expect(readApiHome({ API_HOME: '', API_ORIGIN_URL: ADDRESS })).toEqual(WORKER)
    expect(readApiHome({ API_HOME: 'worker', API_ORIGIN_URL: ADDRESS })).toEqual(WORKER)
  })

  it('is our own server when the word is ovh, typed with a line end or in capitals', () => {
    for (const word of ['ovh', 'ovh\n', ' OVH ']) {
      expect(readApiHome({ API_HOME: word, API_ORIGIN_URL: ADDRESS })).toEqual({
        at: 'ovh',
        address: ADDRESS,
      })
    }
  })

  it('stays on the Worker and says so for a word it cannot read, without repeating what was typed', () => {
    for (const word of ['server', 'ovh!', 7, null]) {
      const home = readApiHome({ API_HOME: word, API_ORIGIN_URL: ADDRESS })
      expect(home).toEqual({ at: 'worker', trouble: expect.stringMatching(/^API_HOME /) })
      expect(JSON.stringify(home)).not.toContain('server"')
    }
  })

  it.each([
    ['no address', undefined],
    ['an address that is none', 'origin.example.com'],
    ['an address in the open', 'http://origin.example.com'],
    ['an address with a sign-in in it', 'https://name:word@origin.example.com'],
    ['an address with a path', 'https://origin.example.com/api'],
    ['an address with a query', 'https://origin.example.com/?to=api'],
  ])('stays on the Worker and says so with %s', (_what, address) => {
    expect(readApiHome({ API_HOME: 'ovh', API_ORIGIN_URL: address })).toEqual({
      at: 'worker',
      trouble: expect.stringMatching(/^API_ORIGIN_URL /),
    })
  })

  it('takes this machine without TLS, for a rehearsal', () => {
    for (const address of [
      'http://127.0.0.1:8080',
      'http://localhost:8080/',
      'http://[::1]:8080',
    ]) {
      expect(readApiHome({ API_HOME: 'ovh', API_ORIGIN_URL: address })).toEqual({
        at: 'ovh',
        address: address.replace(/\/$/, ''),
      })
    }
  })
})
