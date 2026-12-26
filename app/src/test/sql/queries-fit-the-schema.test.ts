import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

import { beforeAll, describe, expect, it } from 'vitest'

import { freshDatabase } from './harness'
import { namedInQueries, type Named } from './named-in-queries'

/**
 * Every column and function the product's queries name exists once every migration ran. A name that does not is refused
 * by the database when a customer or a check asks, and by nothing before that: the check that keeps the API from a
 * server whose vault key opens nothing sorted by a column its table never had, and so refused every server (BUG-122).
 */
const SRC = join(__dirname, '../..')

const isProduct = (file: string): boolean => /\.tsx?$/.test(file) && !/\.(test|stories)\.|^test\/|\/__tests__\//.test(file)
const files = (readdirSync(SRC, { recursive: true }) as string[]).filter(isProduct)
const named = files.map((file) => namedInQueries(file, readFileSync(join(SRC, file), 'utf8')))

const columns = named.flatMap((one) => one.columns)
const functions = named.flatMap((one) => one.functions)
const args = named.flatMap((one) => one.args)
const missing = (all: readonly Named[], known: ReadonlySet<string>): string[] =>
  all.filter(({ of, name }) => !known.has(`${of}.${name}`)).map(({ of, name, at }) => `${of}.${name} (${at})`)

describe('what the queries name', () => {
  let known: { columns: ReadonlySet<string>; functions: ReadonlySet<string>; args: ReadonlySet<string> }
  beforeAll(async () => {
    const db = await freshDatabase()
    const names = async (sql: string): Promise<ReadonlySet<string>> => new Set((await db.query<{ name: string }>(sql)).rows.map((row) => row.name))
    known = {
      columns: await names(`select table_name || '.' || column_name as name from information_schema.columns where table_schema = 'public'`),
      functions: await names(`select proname || '.' || proname as name from pg_proc where pronamespace = 'public'::regnamespace`),
      args: await names(`select proname || '.' || unnest(proargnames) as name from pg_proc where pronamespace = 'public'::regnamespace`),
    }
    await db.close()
  }, 60_000)

  it('is read from the source, not missed', () => {
    expect(columns).toContainEqual(expect.objectContaining({ of: 'publishing_accounts', name: 'connected_at' }))
    expect(new Set(columns.map(({ of }) => of)).size).toBeGreaterThan(20)
    expect(functions.length).toBeGreaterThan(20)
  })

  it('is a column of the table it is asked of', () => {
    expect(missing(columns, known.columns)).toEqual([])
  })

  it('is a function there is, with arguments it takes', () => {
    expect(missing(functions, known.functions)).toEqual([])
    expect(missing(args, known.args)).toEqual([])
  })
})
