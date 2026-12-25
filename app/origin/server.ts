/**
 * The app's copy on our own server, put together: its settings, its way out, the app, and last the one
 * door to it, so nothing is let in before the app can answer.
 */
import type http from 'node:http'

import { readVaultKey } from '../src/lib/live/worker-config'
import { noteKey } from '../src/lib/origin/note'

import { closerOf } from './close-server'
import { letFinishedRendersGo } from './finished-renders'
import { createFront } from './front'
import { LOOPBACK } from './limits'
import { startNextApp } from './next-app'
import { openOutbound } from './outbound'
import { readSettings } from './settings'

export interface ServerOptions {
  /** The folder with one file for each sealed setting (`settings.ts`). */
  readonly settingsDir: string
  /** The release's folder (`next-app.ts`). */
  readonly releaseDir: string
  /** Where the front listens, for the whole container network; and the app, for this container alone. */
  readonly frontPort: number
  readonly appPort: number
  readonly tell: (line: string) => void
}

export interface RunningServer {
  /** Takes nobody new, lets what runs finish within the time, and ends. Says whether nothing was cut. */
  close(withinMs: number): Promise<boolean>
}

/** The hosts of our own that the app may reach on the inside of a network, by name: `UWU_INSIDE_HOSTS`. */
function insideHosts(env: NodeJS.ProcessEnv): string[] {
  const named = (env.UWU_INSIDE_HOSTS ?? '').split(',').map((host) => host.trim())
  return [LOOPBACK, ...named.filter((host) => host !== '')]
}

async function openDoor(front: http.Server, port: number): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    front.once('error', reject).listen(port, '0.0.0.0', resolve)
  })
}

export async function startServer(options: ServerOptions): Promise<RunningServer> {
  const { settingsDir, releaseDir, frontPort, appPort, tell } = options
  Object.assign(process.env, readSettings(settingsDir))
  const secret = readVaultKey(process.env)
  if (!secret) throw new Error('TOKEN_ENCRYPTION_KEY is missing or is not a key of 32 bytes')

  const closeOutbound = openOutbound({ insideHosts: insideHosts(process.env) })
  const leaveRendersBe = letFinishedRendersGo()
  const app = await startNextApp({ releaseDir, port: appPort, tell })
  const front = createFront({ key: await noteKey(secret, 'forward'), appPort, tell })
  const closeFront = closerOf(front)
  await openDoor(front, frontPort)

  return {
    async close(withinMs) {
      const deadline = Date.now() + withinMs
      const isAnswered = await closeFront(withinMs)
      const isDone = await app.close(Math.max(0, deadline - Date.now()))
      closeOutbound()
      leaveRendersBe()
      return isAnswered && isDone
    },
  }
}
