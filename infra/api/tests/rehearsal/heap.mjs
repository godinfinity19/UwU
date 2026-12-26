// Run inside the app's container: the bytes its heap still uses once all garbage is collected. SIGUSR1 has Node open its
// own inspector, for this container alone, so the release is measured as it stands.
import { readFileSync } from 'node:fs'
import { setTimeout as wait } from 'node:timers/promises'

process.kill(Number(readFileSync('/tmp/uwu-app.pid', 'utf8')), 'SIGUSR1')

async function inspector(tries = 100) {
  try {
    const [{ webSocketDebuggerUrl }] = await (await fetch('http://127.0.0.1:9229/json/list')).json()
    return webSocketDebuggerUrl
  } catch (error) {
    if (tries === 0) throw error
    await wait(50)
    return inspector(tries - 1)
  }
}

const socket = new WebSocket(await inspector())
const isTold = (event) => new Promise((resolve) => socket.addEventListener(event, resolve, { once: true }))
await isTold('open')

async function command(method) {
  const answered = isTold('message')
  socket.send(JSON.stringify({ id: 1, method }))
  return JSON.parse((await answered).data).result
}
await command('HeapProfiler.collectGarbage')
console.log((await command('Runtime.getHeapUsage')).usedSize)
socket.close()
