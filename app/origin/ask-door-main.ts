/**
 * The asker as a release carries it (`ask-door.cjs`), run inside the app's container, where the key it signs with
 * already is: `infra/api/ask-door.sh`. Ends with 0 only when every answer is the one it should be.
 */
import { readVaultKey } from '../src/lib/live/worker-config'
import { noteKey } from '../src/lib/origin/note'

import { askDoor } from './ask-door'
import { readSettings } from './settings'

const READS = 20

async function main(door = ''): Promise<number> {
  if (!URL.canParse(door)) {
    console.error('usage: node ask-door.cjs https://<the door>')
    return 2
  }
  const { UWU_SETTINGS_DIR, DASHBOARD_URL } = process.env
  const secret = readVaultKey(readSettings(UWU_SETTINGS_DIR ?? '/run/uwu-settings'))
  if (!secret || !DASHBOARD_URL)
    throw new Error('this is not the app’s container: no key, or no DASHBOARD_URL')
  const key = await noteKey(secret, 'forward')
  const dashboard = new URL(DASHBOARD_URL).host
  return (await askDoor({ door, dashboard, key, reads: READS, tell: console.log })) ? 0 : 1
}

main(process.argv[2]).then(
  (code) => (process.exitCode = code),
  (error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error))
    process.exitCode = 1
  },
)
