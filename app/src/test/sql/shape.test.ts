import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { freshDatabase } from './harness'
import { shapeOf } from './shape'

/** What an undo may leave behind has to show in the shape, or the undo is called whole over it. */
describe('the shape of a database', () => {
  let db: Awaited<ReturnType<typeof freshDatabase>>
  // under the announced default a grant on every future table is not there already
  beforeAll(async () => {
    db = await freshDatabase({ defaults: 'announced' })
  }, 60_000)
  afterAll(() => db.close())

  it.each([
    ['a grant on every future table', 'alter default privileges in schema public grant select on tables to anon'],
    ['a grant on every future function, anywhere', 'alter default privileges grant execute on functions to anon'],
    ['a function left in auth', `create function auth.left_behind() returns int language sql as 'select 1'`],
    ['a function left in storage', `create function storage.left_behind() returns int language sql as 'select 1'`],
  ])('changes with %s', async (_what, statement) => {
    const before = await shapeOf(db)
    await db.exec(`begin; ${statement}`)
    const after = await shapeOf(db)
    await db.exec('rollback')

    expect(after).not.toEqual(before)
  })
})
