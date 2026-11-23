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
const URL_OF_TUNNEL = 'https://dashboard.example.com/api/monitoring'
const report = (body: BodyInit = '{}\n{}\n{}'): Request => new Request(URL_OF_TUNNEL, { method: 'POST', body })
/** The tracker's own ceiling for one event, decompressed ("Size Limits"), which the browser's reports never pass. */
const ONE_MIB = 1024 * 1024

/** A body that streams `bytes` in pieces and never says its length: a `content-length` must not be what decides. */
function streamed(bytes: number): Request {
  const piece = new Uint8Array(64 * 1024).fill(0x7b)
  let left = bytes
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (left <= 0) return controller.close()
      const next = piece.subarray(0, Math.min(piece.byteLength, left))
      left -= next.byteLength
      controller.enqueue(next)
    },
  })
  const init: RequestInit & { duplex: 'half' } = { method: 'POST', body, duplex: 'half' }
  return new Request(URL_OF_TUNNEL, init)
}

describe('the error tunnel', () => {
  beforeEach(() => {
    tunnel.create.mockClear()
    tunnel.post.mockReset()
    tunnel.post.mockResolvedValue(new Response(null, { status: 200 }))
  })

  it('does not exist where the deployment has no DSN, and reads and forwards nothing', async () => {
    settings.dsn = ''
    const request = report()
    const response = await POST(request)
    expect(response.status).toBe(404)
    expect(request.bodyUsed).toBe(false)
    expect(tunnel.post).not.toHaveBeenCalled()
  })

  it('passes on a report as large as one event may be, whole', async () => {
    settings.dsn = DSN
    const response = await POST(report('x'.repeat(ONE_MIB)))
    expect(response.status).toBe(200)
    const [handed] = tunnel.post.mock.calls[0] as [Request]
    expect((await handed.arrayBuffer()).byteLength).toBe(ONE_MIB)
  })

  it('refuses a larger report, declared or streamed, and forwards nothing', async () => {
    settings.dsn = DSN
    for (const request of [report('x'.repeat(ONE_MIB + 1)), streamed(ONE_MIB + 1), streamed(64 * ONE_MIB)]) {
      expect((await POST(request)).status).toBe(413)
    }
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
