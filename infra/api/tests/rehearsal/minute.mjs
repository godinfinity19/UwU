// The clock's minute, struck at the Worker, which has the app ask after every engine kept.
import { setTimeout as wait } from 'node:timers/promises'

import { ENGINE_NAME } from './names.mjs'
import { database } from './people.mjs'
import { ENGINE, HOMES, SITE, ask } from './scene.mjs'

const AN_HOUR_MS = 3_600_000
const OF_THE_SCENE = [new URL(ENGINE).hostname, ENGINE_NAME]

/**
 * Strikes the minute and gives back what it wrote of one connection. It asks every engine kept in the database, which
 * others use at the same time: so it is struck only while all of them are the scene's.
 */
export async function minuteWrites(connection) {
  const kept = await database('/rest/v1/engine_connections?select=base_url')
  const others = kept.filter(({ base_url }) => !OF_THE_SCENE.includes(new URL(base_url).hostname))
  if (others.length > 0) throw new Error(`${others.length} engines of someone else would be asked too`)
  // an answer that changes nothing is written down only when the last one is old
  const row = `/rest/v1/engine_connections?id=eq.${connection}`
  const struck = new Date()
  await database(row, { method: 'PATCH', body: { last_tested_at: new Date(struck - AN_HOUR_MS).toISOString() } })
  await ask(HOMES.ovh, { host: SITE, path: '/__scheduled' })
  for (let tries = 0; tries < 60; tries += 1) {
    const [{ status, last_error, last_tested_at }] = await database(`${row}&select=status,last_error,last_tested_at`)
    if (new Date(last_tested_at) >= struck) return { status, last_error }
    await wait(500)
  }
  throw new Error('the minute never asked after the connection')
}
