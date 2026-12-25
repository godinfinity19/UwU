// Run by ask.sh inside the engine's container. The key comes in through standard input.
const { randomUUID } = require('node:crypto')
const { readFileSync } = require('node:fs')

const ADDRESS = 'http://uwu-vault:8090'
const LONGEST_MS = 180_000
const key = readFileSync(0, 'utf8').trim()

const SPOKEN = [
  'I ran a small shop for nine years, and I nearly closed it twice.',
  'The first time was the rent. Everybody understands the rent.',
  'The second time nobody understood, because we were selling more than ever.',
  'More orders, more boxes, more people, and less money every single month.',
  'So one night I wrote down what each order really cost us.',
  'The box, the tape, the driver, the minutes at the table.',
  'And I found that one order in three was losing money.',
  'We had been paying our best customers to buy from us.',
  'The next morning I took two products off the shelf.',
  'We sold less that month, and it was the first month I slept.',
  'If you remember one thing from this, remember that a busy shop can be a dying shop.',
  'Thank you for watching, and I will see you next week.',
]
const SECONDS_A_LINE = 6

const clock = (second) => new Date(second * 1000).toISOString().slice(11, 23).replace('.', ',')
const CAPTIONS = SPOKEN.map((text, at) => {
  const from = at * SECONDS_A_LINE
  return `${at + 1}\n${clock(from)} --> ${clock(from + SECONDS_A_LINE - 0.5)}\n${text}\n`
}).join('\n')

let wrong = 0
function tell(what, holds, seen) {
  if (!holds) wrong += 1
  console.log(`${holds ? 'ok ' : 'NO '} ${what}${seen === undefined ? '' : `: ${seen}`}`)
}

async function ask(path, { body, shown = key } = {}) {
  const response = await fetch(`${ADDRESS}${path}`, {
    method: body ? 'POST' : 'GET',
    headers: { 'x-uwu-vault-key': shown, 'content-type': 'application/json' },
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(LONGEST_MS),
  })
  return { status: response.status, said: await response.json().catch(() => null) }
}
const call = (requestId, fn, input) => ask('/v1/calls', { body: { requestId, fn, version: 1, input } })
const short = (value) => JSON.stringify(value).slice(0, 300)

async function standing() {
  const { said } = await ask('/v1/functions')
  return new Map(said.functions.map((one) => [one.id, one.available ? 'available' : one.reason]))
}

async function here() {
  const up = await ask('/healthz')
  tell('the program answers', up.status === 200 && up.said?.ok === true)
  const stranger = await ask('/v1/functions', { shown: 'f'.repeat(64) })
  tell('a wrong key is refused', stranger.status === 401, stranger.status)

  const functions = await standing()
  for (const [id, state] of functions) console.log(`     ${id}: ${state}`)
  tell('captions/lines is available', functions.get('vault://captions/lines') === 'available')

  const lines = await call(randomUUID(), 'vault://captions/lines', { captions: CAPTIONS })
  const read = lines.said?.output?.lines ?? []
  tell('every made-up line comes back', read.length === SPOKEN.length && read.every((one, at) => one.text === SPOKEN[at]), read.length)
  tell('nothing was charged for it', lines.said?.charged === 0, lines.said?.charged)
}

async function company() {
  const functions = await standing()
  tell('media/moments is available', functions.get('vault://media/moments') === 'available', functions.get('vault://media/moments'))

  const id = randomUUID()
  const whole = { captions: CAPTIONS, from: 0, to: SPOKEN.length * SECONDS_A_LINE, language: 'en' }
  const first = await call(id, 'vault://media/moments', whole)
  const moments = first.said?.output?.moments ?? []
  tell('the company answers with moments', first.said?.ok === true && moments.length > 0, short(first.said))
  tell('each stands inside the window', moments.length > 0 && moments.every(({ from, to }) => from >= 0 && from < to && to <= whole.to))
  tell('it was charged once', first.said?.charged === 1 && first.said?.replayed === false)

  const again = await call(id, 'vault://media/moments', whole)
  tell('the same id brings the same answer, not a second one', again.said?.replayed === true && short(again.said.output) === short(first.said?.output))
  const other = await call(id, 'vault://media/moments', { ...whole, from: SECONDS_A_LINE })
  tell('the same id for other work is refused', other.said?.why === 'conflict', other.said?.why)
}

const parts = { here, company }
parts[process.argv[1]]()
  .catch((error) => tell('the program was reached', false, error.cause?.code ?? error.message))
  .then(() => process.exit(wrong === 0 ? 0 : 1))
