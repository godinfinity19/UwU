/** For the tests of the way to our server: Cloudflare's tunnel, which a test may let change a request. */
import http, { type IncomingHttpHeaders } from 'node:http'

import { listen } from './stand-in'

type Carry = (headers: IncomingHttpHeaders) => IncomingHttpHeaders

export const asTheyAre: Carry = (headers) => headers
export const withoutLength: Carry = ({ 'content-length': _, ...headers }) => headers

/** A tunnel to `front`, by the port it is asked at; `carry` is what it makes of a request's headers. */
export const tunnelTo = (front: string, carry: Carry = asTheyAre): Promise<number> =>
  listen(
    http.createServer((req, res) => {
      const { method, headers } = req
      const onward = http.request(`${front}${req.url}`, { method, headers: carry(headers) })
      onward.once('response', (answer) => {
        res.writeHead(answer.statusCode as number, answer.headers)
        answer.pipe(res)
      })
      // an answer given before the whole body was read closes the body's way: the answer is what counts
      onward.on('error', () => res.headersSent || res.destroy())
      req.pipe(onward)
    }),
  )
