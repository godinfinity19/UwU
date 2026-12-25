/** What the front, the app behind it and the way out agree on. */

/** This machine's own address, which nothing outside the container reaches. */
export const LOOPBACK = '127.0.0.1'

/** The most the headers of one message may weigh, any way: a session's cookies alone can pass Node's 16 KiB. */
export const HEADERS_MAX = 64 * 1024

/** For a whole request to arrive: a phone on a poor line sending the largest stretch of a video. */
export const REQUEST_MAX_MS = 15 * 60_000
