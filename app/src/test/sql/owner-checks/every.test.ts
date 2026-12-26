import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

describe('every owner’s check', () => {
  // production holds 0031 and below; a migration whose check was never written was never asked of the owner either (ME-312)
  it('is there for each migration production does not hold yet', () => {
    const named = (folder: string): string[] => readdirSync(new URL(`../../../../../supabase/${folder}/`, import.meta.url)).filter((file) => file.endsWith('.sql'))
    const waiting = named('migrations').map((file) => file.slice(0, 4)).filter((number) => number > '0031')
    expect(waiting.length).toBeGreaterThan(0)
    expect(waiting.filter((number) => !named('checks').includes(`after-${number}.sql`))).toEqual([])
  })

  // Postgres cuts a name past 63 bytes with a notice alone, so a longer column reads under another name (ME-265)
  it('names each column in 63 bytes at most', () => {
    const checks = new URL('../../../../../supabase/checks/', import.meta.url)
    const long = readdirSync(checks)
      .filter((file) => file.endsWith('.sql'))
      .flatMap((file) => [...readFileSync(fileURLToPath(new URL(file, checks)), 'utf8').matchAll(/\bas "([^"]+)"/g)].map((m) => `${file}: ${m[1]}`))
      .filter((entry) => Buffer.byteLength(entry.slice(entry.indexOf(': ') + 2)) > 63)
    expect(long).toEqual([])
  })
})
