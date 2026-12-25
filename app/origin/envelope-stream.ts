/**
 * The app's answer put into the envelope as it comes (`src/lib/origin/envelope.ts` says what the
 * envelope is, and opens it). Every frame is pushed whole, in one go, so a sign of life never falls
 * inside one, and the end is said only when the answer was given to its end.
 */
import { Transform, type TransformCallback } from 'node:stream'

import { ALIVE, bodyFrames, END, headFrame, type EnvelopeHead } from '../src/lib/origin/envelope'

export class EnvelopeStream extends Transform {
  /** Shows that the app is still at work, unless something it said is itself still on its way. */
  beat(): void {
    if (this.readableLength === 0) this.push(ALIVE)
  }

  head(head: EnvelopeHead): void {
    this.push(headFrame(head))
  }

  override _transform(piece: Buffer, _encoding: BufferEncoding, done: TransformCallback): void {
    for (const part of bodyFrames(piece)) this.push(part)
    done()
  }

  override _flush(done: TransformCallback): void {
    this.push(END)
    done()
  }
}
