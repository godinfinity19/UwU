// Where a name leads, as the two who are asked say it: the resolver the product checks a typed address with, and the
// name server whoever connects to it asks. A hostile name answers them differently, and another day anew.
import { writeFileSync } from 'node:fs'

import { DASHBOARD, ENGINE, HOMES, SITE, docker } from './scene.mjs'

/** A name anyone may own, the engine's own when it says the truth. */
export const ENGINE_NAME = 'engine.example.com'

/** Where a container of the database's stack stands on the network it shares with the app. */
export const onData = (name) => docker('inspect', `uwu-database-${name}-1`, '--format', '{{.NetworkSettings.Networks.uwu_data.IPAddress}}')

/** The file the app's container reads its name server from, which it does anew for every name. */
const RESOLV_CONF = `${process.env.REHEARSAL_DIR}/resolv.conf`
const askAt = (server) => writeFileSync(RESOLV_CONF, `nameserver ${server}\n`)

/**
 * From now on each name leads to its `check` for the product's check, and to its `connection` for whoever connects to it.
 * A connection of 'silence' is a name server that never answers.
 */
export async function pointNames(names) {
  await fetch(`${ENGINE}/names`, { method: 'POST', body: JSON.stringify(names) })
}

export const pointName = (name, { check, connection = check }) => pointNames({ [name]: { check, connection } })

/**
 * Has the app ask the scene's name server, which knows our own names as well. Docker's knows nothing else where there is
 * no way out, and says so at once: on a network with one it would ask on.
 */
export async function askTheScene() {
  const ours = { gateway: onData('gateway'), redis: onData('redis'), [SITE]: HOMES.ovh.address, [DASHBOARD]: HOMES.ovh.address }
  await pointNames(Object.fromEntries(Object.entries(ours).map(([name, address]) => [name, { connection: [address] }])))
  askAt(new URL(ENGINE).hostname)
}
export const askDocker = () => askAt('127.0.0.11')
