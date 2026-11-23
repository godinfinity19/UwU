import { beforeEach, describe, expect, it, vi } from 'vitest'

const settings = vi.hoisted(() => ({ dsn: undefined as string | undefined }))
const tunnel = vi.hoisted(() => ({ create: vi.fn(), post: vi.fn() }))

vi.mock('@/lib/env', () => ({
  errorReportingSettings: () => ({ dsn: settings.dsn, environment: 'production', release: null }),
}))
vi.mock('@sentry/nextjs/tunnel', () => ({
  createSentryTunnelRoute: (options: unknown) => {
    tunnel.create(options)
    return { POST: tunnel.post }
  },
}))

import { POST } from './route'

const DSN = 'https://0123456789abcdef@errors.example.com/7'
const report = (): Request => new Request('https://dashboard.example.com/api/monitoring', { method: 'POST', body: '{}\n{}\n{}' })

describe('the error tunnel', () => {
  beforeEach(() => {
    tunnel.create.mockClear()
    tunnel.post.mockReset()
    tunnel.post.mockResolvedValue(new Response(null, { status: 200 }))
  })

  it('does not exist where the deployment has no DSN, and forwards nothing', async () => {
    settings.dsn = ''
    const response = await POST(report())
    expect(response.status).toBe(404)
    expect(tunnel.post).not.toHaveBeenCalled()
  })

  it('forwards for the deployment DSN alone', async () => {
    settings.dsn = DSN
    const request = report()
    const response = await POST(request)
    expect(response.status).toBe(200)
    expect(tunnel.create).toHaveBeenCalledWith({ allowedDsns: [DSN] })
    expect(tunnel.post).toHaveBeenCalledOnce()
    const [handed] = tunnel.post.mock.calls[0] as [Request]
    expect(handed.url).toBe(request.url)
    expect(await handed.text()).toBe('{}\n{}\n{}')
  })
})
