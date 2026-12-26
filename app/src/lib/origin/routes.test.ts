import { readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

import { APEX_ALLOWED, CRAWLER_FILES, ERROR_TUNNEL_PATH, SITE_PAGES } from '../site-paths'

import { belongsToOrigin } from './routes'

const DASHBOARD = 'dashboard.example.com'
const APEX = 'example.com'
const WWW = 'www.example.com'

describe('what our own server is asked', () => {
  it('is everything on the dashboard host', () => {
    for (const path of [
      '/',
      '/overview',
      '/login',
      '/api/health',
      '/api/clips/r1/clip-1.mp4',
      '/auth/youtube/callback',
      '/robots.txt',
      '/privacy',
    ]) {
      expect(belongsToOrigin(DASHBOARD, path)).toBe(true)
    }
    expect(belongsToOrigin('Dashboard.example.com', '/overview')).toBe(true)
  })

  it('is a static file the Worker does not hold, asked by a page of another release', () => {
    // the invitation page on the apex is our server's, so its scripts may be of its release
    for (const host of [DASHBOARD, APEX])
      expect(belongsToOrigin(host, '/_next/static/chunks/main-1234.js')).toBe(true)
    expect(belongsToOrigin(WWW, '/_next/static/chunks/main-1234.js')).toBe(false)
  })

  it('is on the apex only what belongs to the API', () => {
    const doors = [
      '/auth/callback',
      '/auth/google/callback',
      '/api/auth/signout',
      '/api/clip-fetch/clip.mp4',
      '/invite/abc',
    ]
    for (const path of doors) expect(belongsToOrigin(APEX, path)).toBe(true)
  })

  it('is never the public site, its crawler files, its health or what it sends to the dashboard', () => {
    for (const path of [
      '/',
      ...SITE_PAGES,
      ...CRAWLER_FILES,
      '/api/health',
      '/overview',
      '/login',
      '/no-such-page',
    ]) {
      expect(belongsToOrigin(APEX, path)).toBe(false)
    }
  })

  it('is never what only the Worker can answer, on either host', () => {
    for (const path of [
      ERROR_TUNNEL_PATH,
      '/api/live/socket',
      '/api/edge',
      '/_next/image',
      '/api/internal/health',
    ]) {
      expect(belongsToOrigin(DASHBOARD, path)).toBe(false)
      expect(belongsToOrigin(APEX, path)).toBe(false)
    }
  })

  it('is never asked of www, which only sends on to the bare host', () => {
    for (const path of ['/', '/auth/callback', '/api/clip-fetch/clip.mp4'])
      expect(belongsToOrigin(WWW, path)).toBe(false)
  })

  it('takes a name that only begins like a door for what it is', () => {
    for (const path of ['/authors', '/api/auth/signout-all', '/api/clip-fetcher', '/invited'])
      expect(belongsToOrigin(APEX, path)).toBe(false)
    for (const path of ['/api/monitoring-room', '/api/edges', '/_next/images'])
      expect(belongsToOrigin(DASHBOARD, path)).toBe(true)
  })
})

describe('the doors of the app', () => {
  const appFolder = fileURLToPath(new URL('../../app', import.meta.url))

  it('every sign-in callback there is goes to one home on the apex', () => {
    const callbacks = readdirSync(`${appFolder}/auth`, { withFileTypes: true }).flatMap((entry) =>
      entry.isDirectory()
        ? [entry.name === 'callback' ? '/auth/callback' : `/auth/${entry.name}/callback`]
        : [],
    )
    expect(callbacks.length).toBeGreaterThan(5)
    for (const path of callbacks) expect(belongsToOrigin(APEX, path)).toBe(true)
  })

  it('every path the apex answers itself is a page, a crawler file, a door of the API or the Worker’s own', () => {
    const moved = [...APEX_ALLOWED].filter((path) => belongsToOrigin(APEX, path))
    expect(moved.sort()).toEqual(['/api/auth/signout', '/auth/callback'])
  })
})
