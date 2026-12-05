import type { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { freshDatabase, readMigration } from './harness'

/**
 * The bucket a clip's cover waits in until its platforms have taken it (migration 0031, ADR-151): private, small, and
 * for pictures only. Its objects carry no policy, so only the service role reaches them; this checks what the
 * migration itself decides, and that running it twice changes nothing.
 */

let db: PGlite

beforeAll(async () => {
  db = await freshDatabase()
})

afterAll(async () => {
  await db.close()
})

describe('the covers bucket', () => {
  it('is private, holds a picture of 2 MB at most, and only a JPEG or a PNG', async () => {
    const res = await db.query<{ public: boolean; file_size_limit: string; allowed_mime_types: string[] }>(
      `select public, file_size_limit::text, allowed_mime_types from storage.buckets where id = 'covers'`,
    )
    expect(res.rows).toEqual([{ public: false, file_size_limit: '2097152', allowed_mime_types: ['image/jpeg', 'image/png'] }])
  })

  it('is created once: the migration run again leaves one bucket as it was', async () => {
    await db.exec(readMigration('0031_covers.sql'))
    const res = await db.query<{ n: number }>(`select count(*)::int as n from storage.buckets where id = 'covers'`)
    expect(res.rows[0]?.n).toBe(1)
  })
})
