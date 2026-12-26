/**
 * What the site asks of a cache: to read a value and to keep one for a while. It never throws and never says why in
 * an answer: a cache that cannot help is `down`, and the database answers instead.
 */

export type Found = { readonly state: 'hit'; readonly value: string } | { readonly state: 'miss' | 'down' }

export type StatusStore = {
  get(key: string): Promise<Found>
  /** True when it was kept. */
  put(key: string, value: string, lifeMs: number): Promise<boolean>
  close(): void
}
