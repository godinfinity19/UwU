// Where a name leads, as the two who are asked say it: the resolver the product checks a typed address with, and the
// machine's own, which a connection is opened by. A hostile name answers them differently, and another day anew.
import { readFileSync, writeFileSync } from 'node:fs'

import { ENGINE, container, docker } from './scene.mjs'

/** A name anyone may own, the engine's own when it says the truth. */
export const ENGINE_NAME = 'engine.example.com'

/** From now on `name` leads to `check` for the product's check, and to `connection` for whoever connects to it. */
export async function pointName(name, { check, connection = check }) {
  await fetch(`${ENGINE}/names`, { method: 'POST', body: JSON.stringify({ [name]: check }) })
  // the container's own file, which Docker keeps beside it; written in place, since the container holds the file itself
  const hosts = docker('inspect', container(), '--format', '{{.HostsPath}}')
  const others = readFileSync(hosts, 'utf8').split('\n').filter((line) => line && !line.endsWith(` ${name}`))
  writeFileSync(hosts, [...others, ...connection.map((address) => `${address} ${name}`), ''].join('\n'))
}
