/**
 * The container's one process: the app's copy on our own server, until it is asked to stop. Bundled into
 * one file at a release's root (`scripts/pack-release.mjs`), which is how it finds the release.
 *
 * A stop lets what runs finish, a publication above all: `infra/api/compose.yaml` gives the container a
 * little longer than this does before it is killed.
 */
import { startServer, type RunningServer } from './server'

const STOP_WITHIN_MS = 5 * 60_000
/** For what is already on its way out once nothing runs any more: a last line to the error tracker. */
const LAST_WORD_MS = 2_000

const tell = (line: string): void => console.warn(`uwu-app: ${line}`)

let server: RunningServer | undefined

async function start(): Promise<void> {
  const { UWU_SETTINGS_DIR, UWU_FRONT_PORT, UWU_APP_PORT } = process.env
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
  // the first process of a container hears no signal it does not ask for, so this is asked before the start
  if (!server) return process.exit(0)
  tell('asked to stop, what runs may finish')
  const isWhole = await server.close(STOP_WITHIN_MS)
  tell(isWhole ? 'stopped' : 'stopped, and what still ran was cut')
  process.exitCode = 0
  setTimeout(() => process.exit(), LAST_WORD_MS).unref()
}

process.once('SIGTERM', () => void stop())
process.once('SIGINT', () => void stop())
start().catch((error: unknown) => {
  tell(`did not start: ${error instanceof Error ? error.message : String(error)}`)
  process.exit(1)
})
