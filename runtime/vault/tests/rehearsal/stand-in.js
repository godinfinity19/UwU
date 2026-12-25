// The company's door, played on this machine for the rehearsal: it listens on loopback inside the program's own network,
// checks the token's shape, prints what arrived (ids, function and line numbers) and answers with a moment of those lines.
const http = require('node:http')

const TOKEN = /^Bearer [0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.[A-Za-z0-9_-]{43}$/

http
  .createServer((request, response) => {
    const chunks = []
    request.on('data', (chunk) => chunks.push(chunk))
    request.on('end', () => {
      const call = JSON.parse(Buffer.concat(chunks).toString())
      const lines = call.input.lines.map((line) => line.n)
      console.log(JSON.stringify({ id: call.requestId, fn: call.fn, lines, token: TOKEN.test(request.headers.authorization) }))
      const moments = [{ first: lines[0], last: lines[lines.length - 1], score: 80, reason: 'a whole thought' }]
      const body = JSON.stringify({ ok: true, output: { moments }, charged: 1, replayed: false })
      response.writeHead(200, { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) })
      response.end(body)
    })
  })
  .listen(9100, '127.0.0.1')
