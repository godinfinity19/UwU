// A Docker whose containers and networks are lines in a file (`DOCKER_WORLD`), as far as install.sh asks for them. What
// it changes goes into a journal beside that file. A test writes into the same file how a release behaves
// (`releases`), what Docker refuses (`refuses`), and where the line of whoever typed drops (`drops`).
const { appendFileSync, readFileSync, writeFileSync } = require('node:fs')
const { basename } = require('node:path')

const world = process.env.DOCKER_WORLD
const args = process.argv.slice(2)
const state = JSON.parse(readFileSync(world, 'utf8'))
const keep = () => writeFileSync(world, JSON.stringify(state))
const tell = (line) => appendFileSync(`${world}.journal`, `${line}\n`)
const fail = (why, status = 1) => {
  console.error(why)
  process.exit(status)
}

const after = (option) => args[args.indexOf(option) + 1]
const ours = () => state.containers.filter((one) => one.project === after('--project-name'))
const byId = (id) => state.containers.find((one) => one.id === id)
const ids = args.filter((one) => /^c\d+$/.test(one))
const commitOf = (one) => basename(one.release).slice(0, 40)
const behaviour = (id) => state.releases[commitOf(byId(id))] ?? {}
const forget = (gone) => {
  state.containers = state.containers.filter((one) => !gone.includes(one.id))
}

const VERBS = {
  'compose ps': () => {
    for (const one of ours()) if (args.includes('--all') || one.running) console.log(one.id)
  },
  'compose rm': () => forget(ours().filter((one) => !one.running).map((one) => one.id)),
  'compose up': () => {
    const release = process.env.UWU_RELEASE
    const names = Object.fromEntries(Object.entries(process.env).filter(([name]) => name.startsWith('UWU_')))
    for (let there = ours().length; there < Number(after('--scale').split('=')[1]); there += 1) {
      state.containers.push({ id: `c${++state.made}`, project: after('--project-name'), release, running: true, names, doors: [] })
    }
    tell(`up ${basename(release).slice(0, 4)}`)
  },
  'network inspect': () => {
    const network = state.networks[args.at(-1)] ?? fail('no such network')
    console.log(String(network.internal))
  },
  'network create': () => {
    state.networks[args.at(-1)] = { internal: args.includes('--internal') }
  },
  'network connect': () => {
    const aliases = args.filter((_, at) => args[at - 1] === '--alias')
    byId(ids[0]).doors.push({ network: args.at(-2), aliases })
    tell(`door ${ids[0]}`)
  },
  inspect: () => console.log(behaviour(args.at(-1)).state ?? 'running healthy 0'),
  exec: () => {
    const { commit = commitOf(byId(ids[0])), servedBy = 'ovh', databaseAnswers = true } = behaviour(ids[0])
    console.log(JSON.stringify({ status: 'ok', commit, servedBy, databaseAnswers }))
  },
  logs: () => console.error('its last words'),
  stop: () => {
    for (const id of ids) {
      byId(id).running = false
      tell(`stop ${id}`)
    }
  },
  rm: () => {
    forget(ids)
    tell(`rm ${ids.join(' ')}`)
  },
}

const verb = Object.keys(VERBS).find((one) => one.split(' ').every((word, at) => (at === 0 ? args[0] === word : args.includes(word))))
if (!verb) fail(`no stand-in for ${args.join(' ')}`, 64)
if (state.refuses?.[verb]) fail(state.refuses[verb])
VERBS[verb]()
keep()
// everyone the line held hears of it, as from a terminal that closed; Docker's own work is done by then
if (state.drops?.at === verb) {
  process.on(state.drops.signal, () => {})
  process.kill(0, state.drops.signal)
}
