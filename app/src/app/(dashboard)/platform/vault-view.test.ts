import { describe, expect, it } from 'vitest'

import { fullDate } from '@/lib/format'
import { vaultCopy } from '@/lib/platform/vault-copy'
import { isolate } from '@/lib/text'

import { waitingViews } from './vault-view'

describe("the vault's dates", () => {
  it.each(['en', 'ar'] as const)('are counted in the same zone and written as on every other page: %s', (locale) => {
    // late in the evening in London, already the next day in Cairo
    const since = '2026-01-01T23:00:00.000Z'
    const [call] = waitingViews(vaultCopy(locale), locale, [{ since } as never])
    expect(call?.since).toContain(isolate(fullDate(since, locale)))
  })
})
