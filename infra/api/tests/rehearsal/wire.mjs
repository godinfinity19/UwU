// What the app's container sends while something is done, told by the kernel of the machine and not by the app.
import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'

import { container, docker } from './scene.mjs'

const LISTENER = fileURLToPath(new URL('wire.py', import.meta.url))
/** Long enough for what was sent last to be told. */
const LAST_LINES_MS = 200

/** Does `work`, and gives back what it gave with every line the listener said meanwhile (wire.py). */
export async function onTheWire(work) {
  const pid = docker('inspect', container(), '--format', '{{.State.Pid}}')
  const listener = spawn('nsenter', ['--target', pid, '--net', 'python3', '-I', LISTENER], { stdio: ['ignore', 'pipe', 'inherit'] })
  const lines = []
  try {
    await new Promise((resolve, reject) => {
      listener.once('exit', (code) => reject(new Error(`the listener ended with ${code}`)))
      createInterface({ input: listener.stdout }).on('line', (line) => {
        const said = JSON.parse(line)
        if (said.listening) resolve()
        else lines.push(said)
      })
    })
    const value = await work()
    await delay(LAST_LINES_MS)
    return { value, lines }
  } finally {
    listener.kill()
  }
}
