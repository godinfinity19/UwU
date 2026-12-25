/**
 * The container's one program: the app's copy on our own server, until it is asked to stop. Bundled into
 * one file at a release's root (`scripts/pack-release.mjs`), which is how it finds the release.
 *
 * A stop lets what runs finish, a publication above all: `infra/api/compose.yaml` gives the container a
 * little longer than this does before it is killed. When it hangs it can do nothing for itself, so the health
 * check ends it, by the number written down here (`infra/api/health.sh`).
 */
import { writeFileSync } from 'node:fs'

import { LAST_WORD_MS, STOP_WITHIN_MS } from './limits'
import { startServer, type RunningServer } from './server'

const tell = (line: string): void => console.warn(`uwu-app: ${line}`)

let server: RunningServer | undefined
let isStopping = false

async function start(): Promise<void> {
  const { UWU_SETTINGS_DIR, UWU_FRONT_PORT, UWU_APP_PORT, UWU_PID_FILE } = process.env
  writeFileSync(UWU_PID_FILE ?? '/tmp/uwu-app.pid', String(process.pid))
  server = await startServer({
    settingsDir: UWU_SETTINGS_DIR ?? '/run/uwu-settings',
    releaseDir: __dirname,
    frontPort: Number(UWU_FRONT_PORT ?? 8080),
    appPort: Number(UWU_APP_PORT ?? 3000),
    tell,
  })
  tell('ready')
}

async function stop(): Promise<void> {
  if (!server) return process.exit(0)
  // asked again, it goes on with what it does: a signal nobody listens to would end it on the spot
  if (isStopping) return
  isStopping = true
  tell('asked to stop, what runs may finish')
  const isWhole = await server.close(STOP_WITHIN_MS)
  tell(isWhole ? 'stopped' : 'stopped, and what still ran was cut')
  process.exitCode = 0
  setTimeout(() => process.exit(), LAST_WORD_MS).unref()
}

process.on('SIGTERM', () => void stop())
process.on('SIGINT', () => void stop())
start().catch((error: unknown) => {
  tell(`did not start: ${error instanceof Error ? error.message : String(error)}`)
  process.exit(1)
})
