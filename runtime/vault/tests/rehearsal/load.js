// Eight callers at once, each with a caption file near the body's bound, the number of them the program answers.
const http = require('node:http')

const at = (seconds) => new Date(seconds * 1000).toISOString().slice(11, 19)
const cue = (n) => `${n}\n${at(n)},000 --> ${at(n + 1)},000\n${'words '.repeat(12)}\n`
const captions = Array.from({ length: 15000 }, (_, n) => cue(n + 1)).join('\n')

const call = (n) =>
  new Promise((resolve) => {
    const body = JSON.stringify({ requestId: `load-call-${n}`, fn: 'vault://captions/lines', version: 1, input: { captions } })
    const request = http.request(
      { host: 'uwu-vault', port: 8090, path: '/v1/calls', method: 'POST', headers: { 'x-uwu-vault-key': process.env.KEY, 'content-length': Buffer.byteLength(body) } },
      (response) => {
        response.resume()
        response.on('end', () => resolve(response.statusCode))
      },
    )
    request.end(body)
  })

const rounds = async () => {
  const seen = {}
  for (let round = 0; round < 5; round += 1) {
    const statuses = await Promise.all(Array.from({ length: 8 }, (_, n) => call(round * 8 + n)))
    for (const status of statuses) seen[status] = (seen[status] ?? 0) + 1
  }
  console.log(`${Buffer.byteLength(captions)} byte captions, 40 calls, statuses ${JSON.stringify(seen)}`)
}
rounds()
