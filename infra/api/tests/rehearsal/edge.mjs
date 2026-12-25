// The Worker's edge door (`app/src/lib/edge/door.ts`), as far as a sound on its way needs it: every count has room, and
// each sound is heard. The local Worker has no ear, since Workers AI answers on Cloudflare alone.
import { createHash } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'

export const sumOf = (sound) => createHash('sha256').update(sound).digest('hex')

/** What Whisper answers, its one word the sum of the sound, so whoever sent it knows it for its own. */
const heard = (audio) => {
  const word = sumOf(Buffer.from(audio, 'base64'))
  return { transcription_info: { duration: 600 }, segments: [{ text: word, words: [{ word, start: 0, end: 1 }] }] }
}

/** The door as a handler; `hearsMs` is asked at every sound. */
export const edgeDoor = (hearsMs) => async (_req, res, body) => {
  const ask = JSON.parse(body)
  const answers = {
    limit: () => ({ success: true }),
    count: () => ({ allowed: true }),
    publish: () => ({ heard: 0 }),
    hear: () => delay(hearsMs(), heard(ask.audio)),
  }
  const said = await answers[ask.operation]()
  res.writeHead(200, { 'content-type': 'application/json', 'x-uwu-edge-status': '200' }).end(JSON.stringify(said))
}
