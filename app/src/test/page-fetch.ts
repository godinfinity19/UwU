import { createRequire } from 'node:module'

/**
 * The `fetch` Next hands a page while it renders, made by Next's own code over the network it is given, so that a test
 * sees which of a page's requests leave. A GET or a HEAD identical to one the page has sent already is not sent: it
 * gets that one's answer, or its failure. A request with a signal is always sent. One call is one page.
 *
 * Next keeps what a page has asked in React's `cache`, which holds nothing outside a page's render, so Next's module is
 * loaded here with a `cache` that remembers for as long as the page.
 */
const DEDUPE_FETCH = 'next/dist/server/lib/dedupe-fetch'
const fromHere = createRequire(import.meta.url)

type Cache = <Key, Value>(make: (key: Key) => Value) => (key: Key) => Value

const keptByThePage: Cache = (make) => {
  const made = new Map()
  return (key) => {
    if (!made.has(key)) made.set(key, make(key))
    return made.get(key)
  }
}

export function pageFetch(network: typeof fetch): typeof fetch {
  const react = fromHere('react') as { cache: Cache }
  const path = fromHere.resolve(DEDUPE_FETCH)
  const outsideAPage = react.cache
  delete fromHere.cache[path]
  react.cache = keptByThePage
  try {
    const { createDedupeFetch } = fromHere(path) as typeof import('next/dist/server/lib/dedupe-fetch')
    return createDedupeFetch(network)
  } finally {
    react.cache = outsideAPage
    delete fromHere.cache[path]
  }
}
