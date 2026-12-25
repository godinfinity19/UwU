/** For the tests of names: a name server of a few lines, which says what it is told of each name. */
import dgram from 'node:dgram'

import { ipv6Groups } from '../src/lib/net/private-address'

export type Told =
  | 'silence'
  | 'nobody has it'
  | {
      readonly addresses?: readonly string[]
      /** The name they are given under, when it is only another name for that. */
      readonly alias?: string
      readonly afterMs?: number
    }

const TYPE = { A: 1, CNAME: 5, AAAA: 28 }
const HEAD = 12
const NOBODY_HAS_IT = 3

const isIPv6 = (address: string): boolean => address.includes(':')
const bytesOf = (address: string): number[] =>
  isIPv6(address)
    ? (ipv6Groups(address) ?? []).flatMap((group) => [group >> 8, group & 0xff])
    : address.split('.').map(Number)
const wireName = (name: string): number[] => [
  ...name.split('.').flatMap((label) => [label.length, ...Buffer.from(label, 'latin1')]),
  0,
]
const record = (name: number[], type: number, data: number[]): number[] => [
  ...[...name, 0, type, 0, 1],
  ...[0, 0, 0, 0, 0, data.length, ...data],
]

/** The name a question asks for, its type, and where it ends. */
function readQuestion(message: Buffer): { name: string; type: number; end: number } {
  const labels: string[] = []
  let at = HEAD
  for (let length = message.readUInt8(at); length > 0; length = message.readUInt8(at)) {
    labels.push(message.toString('latin1', at + 1, at + 1 + length))
    at += 1 + length
  }
  return { name: labels.join('.'), type: message.readUInt16BE(at + 1), end: at + 5 }
}

function answerTo(message: Buffer, told: Exclude<Told, 'silence'>): Buffer {
  const { name, type, end } = readQuestion(message)
  const isKnown = told !== 'nobody has it'
  const { addresses = [], alias } = isKnown ? told : {}
  const asked = addresses.filter((address) => type === (isIPv6(address) ? TYPE.AAAA : TYPE.A))
  const records = [
    ...(alias ? [record(wireName(name), TYPE.CNAME, wireName(alias))] : []),
    ...asked.map((address) => record(wireName(alias ?? name), type, bytesOf(address))),
  ]
  const head = [...message.subarray(0, 2), 0x81, 0x80 | (isKnown ? 0 : NOBODY_HAS_IT)]
  const counts = [0, 1, 0, records.length, 0, 0, 0, 0]
  return Buffer.from([...head, ...counts, ...message.subarray(HEAD, end), ...records.flat()])
}

/** One that answers by `tell`, each time anew, and what it was asked: `servers` is for `namesAt`. */
export async function nameServer(tell: (name: string, times: number) => Told) {
  const socket = dgram.createSocket('udp4')
  const asked: string[] = []
  socket.on('message', (message, { port, address }) => {
    const { name } = readQuestion(message)
    asked.push(name)
    const told = tell(name, asked.filter((other) => other === name).length)
    if (told === 'silence') return
    const wait = told === 'nobody has it' ? 0 : (told.afterMs ?? 0)
    setTimeout(() => socket.send(answerTo(message, told), port, address, () => undefined), wait)
  })
  await new Promise<void>((resolve) => socket.bind(0, '127.0.0.1', resolve))
  return { servers: [`127.0.0.1:${socket.address().port}`], asked, stop: () => socket.close() }
}
