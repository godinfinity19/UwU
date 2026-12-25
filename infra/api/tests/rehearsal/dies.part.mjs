// An app that dies: the system ends it for the container's memory, or V8 for its heap. Docker starts it again, and the
// log says why it was needed, which nothing else would once the container runs again.
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'

import { HOMES, ask, container, docker, logOf, secondsUntilItAnswers } from './scene.mjs'
import { putAppBack, putStandInApp } from './stand-in-app.mjs'

before(putStandInApp)
after(putAppBack)

const restarts = (id) => Number(docker('inspect', id, '--format', '{{.RestartCount}}'))

for (const [death, path, says] of [
  ['the container has no memory left', '/eats', /^uwu-app: ended with code 137: the system ended it, since the container had reached its memory limit$/m],
  ['its heap is full', '/fills', /heap out of memory[^]*^uwu-app: ended with code 134: it ended itself, for a full heap/m],
]) {
  test(`when ${death} it is started again, and the log says why it ended`, async (t) => {
    const id = container()
    const [startedAgain, already] = [restarts(id), logOf(id).length]
    assert.equal((await ask(HOMES.ovh, { path })).status, 503, 'whoever asked is told to come back')
    t.diagnostic(`it answered again ${await secondsUntilItAnswers()} s later`)
    assert.deepEqual([container(), restarts(id)], [id, startedAgain + 1])
    const said = logOf(id).slice(already)
    assert.match(said, says)
    assert.equal(said.match(/^uwu-app: ended/gm).length, 1)
  })
}

test('what a health check leaves behind when it is cut is buried by the first process', async () => {
  const id = container()
  // without its output closed, Docker would wait for it as well
  docker('exec', id, 'sh', '-c', '(sleep 3 > /dev/null 2>&1 & echo $! > /tmp/orphan)')
  const state = () => docker('exec', id, 'sh', '-c', 'cat "/proc/$(cat /tmp/orphan)/status" 2> /dev/null || true')
  assert.match(state(), /^PPid:\s+1$/m, 'it hangs from the first process')
  await wait(4_000)
  assert.equal(state(), '', 'and is gone once it has ended')
})
