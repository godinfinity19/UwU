// An app that hangs, as Docker alone never notices: the stand-in of a few lines is told to hold its one thread for good.
// It takes about two and a half minutes.
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'

import { HOMES, ask, container, docker, logOf, secondsUntilItAnswers } from './scene.mjs'
import { putAppBack, putStandInApp } from './stand-in-app.mjs'

before(putStandInApp)
after(putAppBack)

test('it is ended after two minutes without an answer, says why in its log, and answers again', async (t) => {
  const id = container()
  const restarts = () => Number(docker('inspect', id, '--format', '{{.RestartCount}}'))
  assert.equal(restarts(), 0)
  const started = performance.now()
  const hung = ask(HOMES.ovh, { path: '/hangs' })
  await wait(90_000)
  assert.equal(restarts(), 0, 'a minute and a half is not long enough to be sure')
  const seconds = Math.round((performance.now() - started) / 1_000 + (await secondsUntilItAnswers(120)))
  t.diagnostic(`it answered again ${seconds} s after it hung`)
  assert.deepEqual([container(), restarts()], [id, 1])
  const { status } = await hung
  assert.equal(status, 503, 'whoever asked is told to come back')
  assert.match(logOf(id), /^uwu-app: no answer for 1[2-4]\d seconds: ended, to be started again$/m)
  assert.match(logOf(id), /^uwu-app: ended with code 137: it was killed, and not for its memory/m)
})
