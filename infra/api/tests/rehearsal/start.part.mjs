// The machine starts again and Docker starts everything at once: the app is there before its database and Redis, and has
// to find its own way once they come. Here the running container is taken off their network and started again, so no
// name on it leads anywhere, and is put back on it later. It takes about four minutes.
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'

import { HOMES, SITE, ask, container, docker, secondsUntilItAnswers } from './scene.mjs'
import { makeWorkspace } from './workspace.mjs'

const DATA = 'uwu_data'
const isOnData = (id) => docker('inspect', id, '--format', '{{json .NetworkSettings.Networks}}').includes(`"${DATA}"`)
const health = async () => JSON.parse((await ask(HOMES.ovh, { path: '/api/health' })).text)
const startedAt = (id) => docker('inspect', id, '--format', '{{.State.StartedAt}} {{.RestartCount}}')

let own
let id
before(async () => {
  own = await makeWorkspace()
  id = container()
})
after(() => {
  if (!isOnData(id)) docker('network', 'connect', DATA, id)
})

const overview = () => ask(HOMES.ovh, { path: '/overview', headers: { cookie: own.cookie, accept: 'text/html' } })

test('it starts without its database, says so, and is not ended for it', async (t) => {
  docker('network', 'disconnect', DATA, id)
  docker('restart', id)
  t.diagnostic(`it answered ${await secondsUntilItAnswers()} s after it was started`)
  const since = startedAt(id)
  assert.equal((await health()).databaseAnswers, false)
  assert.equal((await ask(HOMES.ovh, { path: '/login' })).status, 200)
  assert.equal((await ask(HOMES.ovh, { host: SITE, path: '/' })).status, 200)
  const page = await overview()
  t.diagnostic(`a signed-in page is answered ${page.status} in ${page.ms} ms${page.headers.location ? `, sent to ${page.headers.location}` : ''}`)
  // longer than an app that says nothing is left to itself
  await wait(150_000)
  assert.equal(startedAt(id), since)
  assert.equal(docker('inspect', id, '--format', '{{.State.Health.Status}}'), 'healthy')
})

test('the database comes: the app finds it by itself', async (t) => {
  const since = startedAt(id)
  const from = performance.now()
  const seconds = () => ((performance.now() - from) / 1_000).toFixed(1)
  docker('network', 'connect', DATA, id)
  let page
  do page = await overview()
  while (page.status !== 200 && performance.now() - from < 60_000 && (await wait(100, true)))
  assert.equal(page.status, 200)
  t.diagnostic(`a signed-in page answers ${seconds()} s after the database came`)
  while (!(await health()).databaseAnswers && performance.now() - from < 60_000) await wait(100)
  assert.equal((await health()).databaseAnswers, true)
  t.diagnostic(`its health says so after ${seconds()} s`)
  assert.equal(startedAt(id), since)
})
