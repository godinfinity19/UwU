/**
 * What our server's door must answer before any visitor is sent to it: asked from outside, as the site's own front
 * will ask, through the public name, the tunnel and the server's front (`front.ts`). It opens public pages alone and
 * sends one large body, which is only counted; it writes nothing.
 */
import { ORIGIN_HEADER, ORIGIN_MARK, PASSAGE_HEADER } from '../src/lib/origin/headers'
import { writePassage, type Passage, type PassageReading } from '../src/lib/origin/passage'
import { proofBody } from '../src/lib/origin/proof-body'
import { jsonOf } from '../src/lib/transcription/json'

const WAIT_MS = 15_000
/** Older than a passage may be when it arrives. */
const LONG_AGO_MS = 120_000
const NOT_FOR_STRANGERS = ['/', '/login', '/api/health', '/api/internal/health', '/api/edge']
/** Our server's own answer to whether a body came to it whole, as the switch asks it. */
const BODY_ARRIVES = '/api/health?home=ovh'
const TIMED = ['/api/health', '/login']

export interface AskOptions {
  /** The door's address, such as `https://origin.uwumat9.com`. */
  readonly door: string
  /** The host whose pages are asked for: the dashboard's, as the site names it. */
  readonly dashboard: string
  /** Signs passages: `noteKey(secret, 'forward')`. */
  readonly key: CryptoKey
  readonly tell: (line: string) => void
  /** How often each of two pages is opened again for its time; 0 leaves the times out. */
  readonly reads: number
}

interface Answer {
  readonly status: number
  readonly mark: string
  readonly location: string
  readonly text: string
  readonly ms: number
}

interface Sending {
  readonly note?: string
  /** Sent as a page sends an upload; without one the page is only opened. */
  readonly body?: Uint8Array
}

interface Question {
  readonly what: string
  readonly ask: () => Promise<Answer>
  readonly isRight: (answer: Answer) => boolean
}

type Refusal = Extract<PassageReading, { readonly ok: false }>['why']
type IsRight = Question['isRight']
type Asker = ReturnType<typeof askerOf>

/** Asks everything and tells each answer; true when every one is the answer it should be. */
export async function askDoor({ tell, reads, ...options }: AskOptions): Promise<boolean> {
  const asker = askerOf(options)
  let isWhole = true
  const say = (isRight: boolean, line: string): void => {
    isWhole &&= isRight
    tell(`${isRight ? 'ok ' : 'NOT'} ${line}`)
  }

  for (const { what, ask, isRight } of questionsOf(asker)) {
    await ask().then(
      (answer) => say(isRight(answer), `${what}: ${wordsOf(answer)}`),
      (error: unknown) =>
        say(false, `${what}: no answer, ${error instanceof Error ? error.name : 'unknown'}`),
    )
  }
  for (const path of reads > 0 ? TIMED : []) {
    const times = await timesOf(() => asker.signed(path), reads)
    const said =
      times.length === reads
        ? wordsOfTimes(times)
        : `${reads - times.length} of them without a page`
    say(times.length === reads, `${path}, ${reads} times: ${said}`)
  }
  return isWhole
}

/** Asks this door, by a passage or without one. */
function askerOf({ door, dashboard, key }: Pick<AskOptions, 'door' | 'dashboard' | 'key'>) {
  // an address set aside for documents, so a limit that counts by address counts against nobody
  const passage: Passage = {
    host: dashboard,
    scheme: 'https',
    address: '203.0.113.14',
    country: 'EG',
    unwraps: false,
  }

  async function ask(path: string, { note, body }: Sending = {}): Promise<Answer> {
    const started = performance.now()
    const response = await fetch(new URL(path, door), {
      method: methodOf(body),
      body,
      redirect: 'manual',
      signal: AbortSignal.timeout(WAIT_MS),
      headers: note === undefined ? {} : { [PASSAGE_HEADER]: note },
    })
    const text = await response.text()
    const { status, headers } = response
    const [mark, location] = [headers.get(ORIGIN_HEADER) ?? '', headers.get('location') ?? '']
    return { status, mark, location, text, ms: performance.now() - started }
  }
  const noteFor = (target: string, { method = 'GET', now = Date.now() } = {}): Promise<string> =>
    writePassage(key, passage, { method, target, now })
  const signed = async (path: string, body?: Sending['body']): Promise<Answer> =>
    ask(path, { note: await noteFor(path, { method: methodOf(body) }), body })
  return { ask, noteFor, signed }
}

const methodOf = (body: Sending['body']): 'GET' | 'POST' => (body ? 'POST' : 'GET')

function questionsOf({ ask, noteFor, signed }: Asker): Question[] {
  const refused = (what: string, why: Refusal, asking: Question['ask']): Question => ({
    what,
    ask: asking,
    isRight: ({ status, mark }) => status === 403 && mark === `${ORIGIN_MARK.refused}:${why}`,
  })
  const opened = (
    what: string,
    path: string,
    isRight: IsRight,
    body?: Sending['body'],
  ): Question => ({
    what: `signed, ${what}`,
    ask: () => signed(path, body),
    // the site's front takes an answer for ours by this mark alone
    isRight: (answer) => answer.mark === ORIGIN_MARK.app && isRight(answer),
  })
  return [
    ...NOT_FOR_STRANGERS.map((path) =>
      refused(`nobody signed ${path}`, 'missing', () => ask(path)),
    ),
    refused('signed two minutes ago', 'stale', async () =>
      ask('/login', { note: await noteFor('/login', { now: Date.now() - LONG_AGO_MS }) }),
    ),
    refused('signed for another page', 'altered', async () =>
      ask('/signup', { note: await noteFor('/login') }),
    ),
    opened('the health', '/api/health', isHealthy),
    opened(
      'the sign-in page',
      '/login',
      ({ status, text }) => status === 200 && text.includes('<html'),
    ),
    opened('a page that wants a session', '/overview', leadsToSignIn),
    opened('a large body', BODY_ARRIVES, cameWhole, proofBody()),
  ]
}

/** What the health door says in an answer of 200: nothing when it is no such answer. */
function saidIn({ status, text }: Answer): Readonly<Record<string, unknown>> {
  const said = status === 200 ? jsonOf(text) : null
  return typeof said === 'object' && said !== null ? { ...said } : {}
}

/** This server answered, and its database answered it. */
function isHealthy(answer: Answer): boolean {
  const said = saidIn(answer)
  return said.servedBy === 'ovh' && said.databaseAnswers === true
}

const cameWhole = (answer: Answer): boolean => saidIn(answer).bodyArrives === true

const leadsToSignIn = ({ status, location }: Answer): boolean =>
  status === 307 && URL.parse(location, 'https://any.example')?.pathname === '/login'

/** How long each of `reads` openings took, of those that gave the page, the quickest first. */
async function timesOf(open: () => Promise<Answer>, reads: number): Promise<number[]> {
  const times: number[] = []
  for (let read = 0; read < reads; read += 1) {
    const answer = await open().catch(() => null)
    if (answer?.status === 200) times.push(answer.ms)
  }
  return times.sort((a, b) => a - b)
}

const wordsOf = ({ status, mark, location, ms }: Answer): string =>
  `${status} ${mark || 'unmarked'}${location && ` to ${location}`} (${Math.round(ms)} ms)`

const wordsOfTimes = (times: readonly number[]): string =>
  `half within ${Math.round(times[times.length >> 1] ?? 0)} ms, the slowest ${Math.round(times.at(-1) ?? 0)} ms`
