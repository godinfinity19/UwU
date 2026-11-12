import { afterEach, describe, expect, it, vi } from 'vitest'

import { accountLinks, appUrl } from './urls'

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('where the public site sends a visitor to sign up or sign in', () => {
  it('names the dashboard host when the deployment has one', () => {
    vi.stubEnv('APP_URL', 'https://uwumat9.com')
    vi.stubEnv('DASHBOARD_URL', 'https://dashboard.uwumat9.com/')
    expect(accountLinks()).toEqual({
      signup: 'https://dashboard.uwumat9.com/signup',
      login: 'https://dashboard.uwumat9.com/login',
    })
  })

  it('stays on the host that was asked when one host serves both halves', () => {
    vi.stubEnv('APP_URL', '')
    vi.stubEnv('DASHBOARD_URL', '')
    expect(accountLinks()).toEqual({ signup: '/signup', login: '/login' })
  })

  it('follows the site host when only that one is named', () => {
    vi.stubEnv('APP_URL', 'https://example.test')
    vi.stubEnv('DASHBOARD_URL', '')
    expect(accountLinks()).toEqual({ signup: 'https://example.test/signup', login: 'https://example.test/login' })
  })
})

describe('the site origin a sign-in page links back to', () => {
  it('is empty on one host, so a link built on it is a path on the host that was asked', () => {
    vi.stubEnv('APP_URL', '')
    expect(appUrl()).toBe('')
  })

  it('carries no trailing slash, so a path can be joined to it', () => {
    vi.stubEnv('APP_URL', 'https://uwumat9.com/')
    expect(appUrl()).toBe('https://uwumat9.com')
  })
})
