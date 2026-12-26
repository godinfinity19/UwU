// What a restart of our own server asks of Docker, held to the files of what runs there.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8')

const daemon = JSON.parse(read('../daemon.json'))
const unit = read('../docker.service.d/uwu-stop.conf')

/** Everything on this server that comes from this repository. */
const STACKS = [
  '../../api/compose.yaml',
  '../../database/stack/compose.yaml',
  '../../../addons/media/compose.yaml',
  '../../../runtime/vault/deploy/compose.yaml',
]

/** Docker waits this much past its slowest container before it goes itself (`shutdownTimeout`, daemon/daemon.go). */
const DOCKER_ADDS_S = 5

/** The seconds each container may take to end, where its file says so; Docker's own ten where it does not. */
const graces = STACKS.flatMap((stack) =>
  [...read(stack).matchAll(/^ +stop_grace_period: (\d+)s\b/gm)].map((found) => Number(found[1])),
)

test('Docker ends its containers itself when the machine goes down', () => {
  // With live-restore it left them running, for the system to cut: an engine never wrote its last line.
  assert.equal(daemon['live-restore'], false)
})

test('the system waits for Docker longer than the slowest container may take', () => {
  const waits = Number(/^TimeoutStopSec=(\d+)$/m.exec(unit)?.[1])
  assert.ok(graces.length > 0, 'no stop time was read')
  assert.ok(waits > Math.max(...graces) + DOCKER_ADDS_S, `${waits} s against ${Math.max(...graces)} s`)
})

test('a container cannot fill the disk with its log', () => {
  assert.equal(daemon['log-driver'], 'local')
  assert.ok(daemon['log-opts']['max-size'] && daemon['log-opts']['max-file'])
})
