import { describe, expect, it } from 'vitest'

import { DEFAULT_LANDING, callbackUrl, landingPath } from './landing'

describe('where a sign-in lands (BUG-10)', () => {
  it('returns to an invitation or a dashboard page, query included', () => {
    expect(landingPath('/invite/AbCdEfGhIjKlMnOpQrStUvWxYz012345')).toBe('/invite/AbCdEfGhIjKlMnOpQrStUvWxYz012345')
    expect(landingPath('/account/password')).toBe('/account/password')
    expect(landingPath('/engines?tab=make')).toBe('/engines?tab=make')
  })

  it('never leaves the site, however the address is spelled', () => {
    for (const raw of ['https://evil.example', '//evil.example', '/\\evil.example', '/\t/evil.example', 'javascript:alert(1)', ' /overview']) {
      expect(landingPath(raw), JSON.stringify(raw)).toBe(DEFAULT_LANDING)
    }
  })

  it('lands on the overview for anything that is not one of ours', () => {
    for (const raw of ['/login', '/api/auth/signout', '/overview-evil', '/', '', null, undefined, 42]) {
      expect(landingPath(raw), JSON.stringify(raw)).toBe(DEFAULT_LANDING)
    }
  })

  it('adds ?next= to the callback only when the landing is not the default', () => {
    expect(callbackUrl('https://dashboard.uwumat9.com', DEFAULT_LANDING)).toBe('https://dashboard.uwumat9.com/auth/callback')
    expect(callbackUrl('https://dashboard.uwumat9.com', '/invite/abc')).toBe('https://dashboard.uwumat9.com/auth/callback?next=%2Finvite%2Fabc')
  })
})
