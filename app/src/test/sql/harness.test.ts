import { describe, expect, it } from 'vitest'
import { freshDatabase } from './harness'

describe('a database of the migrations up to one', () => {
  // it once ran them all, and a test of the time before a migration read the time after it
  it('refuses a migration nobody wrote', async () => {
    await expect(freshDatabase({ through: '0044_no_such_file.sql' })).rejects.toThrow('no migration is named 0044_no_such_file.sql')
  })
})
