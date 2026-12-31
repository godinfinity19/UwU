// A server for the tests of install.sh: the scripts in a folder of their own, a Docker that holds nothing yet, and
// releases as `npm run release:pack` leaves them.
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

import { layOut, read, run, runOnALine, sealed, standIns } from './stand-ins.mjs'

const digest = (file) => createHash('sha256').update(readFileSync(file)).digest('hex')

/** What one install goes by when it stands in this folder of the server. */
const namesOf = (work, folder) => ({
  UWU_PROJECT: `uwu-${folder}`,
  UWU_DATA_NETWORK: `${folder}_data`,
  UWU_DOOR_NETWORK: `${folder}_door`,
  UWU_OUT_NETWORK: `${folder}_out`,
  UWU_SEALED_DIR: join(work, `${folder}-sealed`),
  UWU_OPENED_DIR: join(work, `run/${folder}/settings`),
  UWU_STACK_SECRETS: join(work, `${folder}-stack.env`),
  UWU_CGROUP_PARENT: folder === 'app' ? '' : `${folder}.slice`,
})

/** The first install of a server. `beside(folder)` puts another one on the same server. */
export function server(t) {
  const { work, env } = standIns(t)
  const world = join(work, 'docker.json')
  const state = () => (existsSync(world) ? JSON.parse(read(world)) : { containers: [], networks: {}, releases: {}, made: 0 })
  const set = (change) => writeFileSync(world, JSON.stringify({ ...state(), ...change }))
  set({})
  return installIn('app')

  function installIn(folder) {
    const home = join(work, folder)
    const names = namesOf(work, folder)
    layOut(home, names)
    writeFileSync(join(home, 'settings.env'), 'UWU_INSIDE_HOSTS=gateway\n')
    writeFileSync(names.UWU_STACK_SECRETS, 'ANON_KEY=a\nSERVICE_ROLE_KEY=b\nREDIS_PASSWORD=c\n')
    const seal = (name, value) => {
      mkdirSync(names.UWU_SEALED_DIR, { recursive: true })
      writeFileSync(join(names.UWU_SEALED_DIR, name), sealed(name, value))
    }
    seal('TOKEN_ENCRYPTION_KEY', 'made up')
    const releases = join(home, 'releases')
    const containers = () => state().containers.filter((one) => one.project === names.UWU_PROJECT)
    return {
      work, home, names, set, seal, containers,
      beside: installIn,
      journal: () => (existsSync(`${world}.journal`) ? read(`${world}.journal`).trim().split('\n') : []),
      script: (name, ...args) => run(join(home, name), args, { ...env, DOCKER_WORLD: world }),
      install: (argument, more = {}) => run(join(home, 'install.sh'), [argument], { ...env, DOCKER_WORLD: world, ...more }),
      /** The same, typed on a line that may drop: nobody reads what it says when `isRead` is false. */
      installOnALine: (argument, isRead = true) => runOnALine(join(home, 'install.sh'), [argument], { ...env, DOCKER_WORLD: world }, isRead),
      networks: () => state().networks,
      /** Every sealed setting the app may be handed, by name. */
      settings: () => read(home, 'settings.names').match(/^[A-Z][A-Z0-9_]*$/gm),
      running: () => containers().filter((one) => one.running).map((one) => one.id),
      releases: () => (existsSync(releases) ? readdirSync(releases).map((name) => name.slice(0, 2)).sort() : []),
      folderOf: (commit) => join(releases, readdirSync(releases).find((name) => name.startsWith(commit))),
      /** Its containers, and every file and folder of its own with the moment it was last written. */
      stands: () => ({
        containers: containers(),
        files: [home, names.UWU_SEALED_DIR, names.UWU_OPENED_DIR].flatMap((from) =>
          readdirSync(from, { recursive: true }).map((file) => {
            const { ino, mtimeMs } = statSync(join(from, file))
            return `${join(from, file)} ${ino} ${mtimeMs}`
          })),
      }),
    }
  }
}

/** A release as `npm run release:pack` leaves it, with these files in it. */
export function pack(work, commit, files = {}) {
  const laid = join(work, `laid-${commit.slice(0, 2)}`)
  const all = { 'server.js': 'the app', 'app.env': 'APP_URL=https://site.example\n', COMMIT: `${commit}\n`, [`.next/static/chunks/${commit.slice(0, 4)}.js`]: commit, ...files }
  for (const [file, content] of Object.entries(all)) {
    mkdirSync(dirname(join(laid, file)), { recursive: true })
    writeFileSync(join(laid, file), content)
  }
  writeFileSync(join(laid, 'SHA256SUMS'), Object.keys(all).map((file) => `${digest(join(laid, file))}  ${file}\n`).join(''))
  return archive(work, laid, commit)
}

/** Packs a folder as it lies, whatever its own list says of it. */
export function archive(work, laid, commit) {
  const name = `uwu-app-${commit}.tar.gz`
  spawnSync('tar', ['-czf', join(work, name), '-C', laid, '.'])
  writeFileSync(join(work, `${name}.sha256`), `${digest(join(work, name))}  ${name}\n`)
  return join(work, name)
}
