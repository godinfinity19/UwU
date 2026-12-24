import { beforeEach, describe, expect, it, vi } from 'vitest'

const told = vi.hoisted(() => ({ trouble: vi.fn() }))

vi.mock('@/lib/observability/client', () => ({ reportTrouble: told.trouble }))

import { orUnanswered } from './platform-requests'

const formOf = (who: string): FormData => {
  const form = new FormData()
  form.set('who', who)
  return form
}

describe('a request of a platform card', () => {
  beforeEach(() => told.trouble.mockReset())

  it('hands on what the server answered, and sends it no earlier answer', async () => {
    const send = vi.fn(async (_state: null, form: FormData) => ({ ok: true, text: String(form.get('who')) }))
    const form = formOf('nora@shop.example.com')

    const answer = await orUnanswered(send, 'erase')({ kind: 'unanswered' }, form)

    expect(answer).toEqual({ ok: true, text: 'nora@shop.example.com' })
    expect(send).toHaveBeenCalledWith(null, form)
    expect(told.trouble).not.toHaveBeenCalled()
  })

  it('answers that nothing answered when the request never did, and tells the tracker it was the erasure', async () => {
    const lost = new TypeError('Failed to fetch')

    const answer = await orUnanswered(async () => Promise.reject(lost), 'erase')(null, formOf('nora@shop.example.com'))

    expect(answer).toEqual({ kind: 'unanswered' })
    expect(told.trouble).toHaveBeenCalledWith('platform.unanswered', lost, { step: 'erase' })
  })

  it('says it was the plan when a plan went unanswered', async () => {
    const lost = new TypeError('Failed to fetch')

    const answer = await orUnanswered(async () => Promise.reject(lost), 'plan')(null, formOf('nora@shop.example.com'))

    expect(answer).toEqual({ kind: 'unanswered' })
    expect(told.trouble).toHaveBeenCalledWith('platform.unanswered', lost, { step: 'plan' })
  })
})
