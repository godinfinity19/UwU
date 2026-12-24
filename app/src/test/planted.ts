/**
 * What must never leave in a portable package, one of each shape, put together as the test runs: written whole in a
 * file, a secret scanner would rightly take it for a leak. Every value is made up here and opens nothing.
 */

/** Letters and digits in no order, the same each time. */
function noise(length: number, seed = 7): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789'
  let state = seed
  return Array.from({ length }, () => {
    state = (state * 48_271) % 2_147_483_647
    return alphabet[state % alphabet.length]
  }).join('')
}

const joined = (separator: string, ...parts: readonly string[]): string => parts.join(separator)
const uuid = joined('-', '7d1f0b3a', '52c4', '4e8b', '9f60', '3c2b1a0d9e8f')

export const PLANTED = {
  passes: {
    'a signed token': joined('.', `ey${'J'}${noise(20)}`, `ey${'J'}${noise(40, 3)}`, noise(43, 5)),
    'a sealed pass': joined('.', 'v2', '1a2b3c4d', noise(16), noise(22, 3), noise(64, 5)),
    'a pass sealed the old way': joined('.', 'v1', noise(16), noise(22, 3), noise(64, 5)),
    'a signed ticket': joined('.', 'v1', noise(48), noise(43, 3)),
    'a bearer header': joined(' ', 'Bearer', noise(24)),
  },
  credentials: {
    'a provider key': joined('-', 'sk', 'proj', noise(32)),
    'a repository token': joined('_', 'ghp', noise(36)),
    'a cloud key': `AK${'IA'}${noise(16).toUpperCase()}`,
    'a private key': joined(' ', '-----BEGIN', 'PRIVATE', 'KEY-----'),
    'a password in an address': joined('', 'https://media:8080@', 'media:8080/'),
    'a password in a sentence': joined('', 'the pass', 'word: ', noise(12)),
    'a long random text': noise(44, 11),
    'a long random text with a dash in it': joined('-', noise(21, 11), noise(21, 13)),
    'a long random number': 'a9f3'.repeat(12),
    'a long random text in small letters': noise(40, 17).toLowerCase(),
  },
  credentialIds: { 'the id an engine stores a credential under': `uwuPlanted${'Key'}001` },
  hosts: {
    'the company’s own site': joined('', 'https://dashboard.', 'example.com/api/engine-model'),
    'an address inside a network': joined('', 'http://10.20.', '30.40:5678/'),
    'a bare address': joined('.', '10', '20', '30', '40'),
    'a bare host': joined('.', 'gateway', 'example', 'internal'),
    'a bare host under a country’s ending': joined('.', 'n8n', 'example', 'eg'),
    'a mailbox': joined('@', 'someone', 'example.com'),
    'a host under another scheme': joined('', 'postgres://', 'db.example.net/main'),
    'a host only a run would know': joined('', 'https://{{ $json.', 'host }}/v1'),
  },
  connectionIds: { 'a connection': uuid, 'a connection inside a sentence': `Runs for ${uuid} alone` },
  webhooks: {
    'an engine’s webhook address': joined('/', '', 'webhook', 'start'),
    'one of the company’s doors': joined('/', 'uwu', 'content-repost', 'run'),
  },
  logs: {
    'a line of a log': joined(' ', '2026-12-24T05:00:00.120Z', 'ERROR', 'the run stopped'),
    'a stack': joined('', 'at runStage (', 'worker.js:', '120:14)'),
  },
  helpers: {
    'a decision of ours': joined('-', 'ADR', '173'),
    'a path of our repository': joined('/', 'app', 'src', 'lib', 'engine-model', 'pass.ts'),
    'the engine’s environment': joined('', '={{ $', 'env.MEDIA_KEY }}'),
  },
} as const
