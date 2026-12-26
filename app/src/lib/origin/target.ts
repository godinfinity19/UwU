/**
 * A request's path and query as every proxy between the Worker and our server writes them. The
 * signature covers this text, so a character one of them would escape on the way (Go's proxies do,
 * `cloudflared` among them) is escaped before it is signed: the same address, one spelling.
 *
 * Framework-free: the Worker's entry bundles it.
 */

/** Everything but RFC 3986's own characters of a path and a query. */
const LOOSE = /[^A-Za-z0-9\-._~!$&'()*+,;=:@/%?]/g

const BROKEN_ESCAPE = /%(?![0-9A-Fa-f]{2})/

/**
 * The target to ask our server for, or null for an address no proxy is sure to carry: a path with a
 * broken escape is refused on the way, and one that begins with two slashes may be read as a host.
 * Neither is an address of ours.
 */
export function strictTarget({ pathname, search }: URL): string | null {
  if (pathname.startsWith('//') || BROKEN_ESCAPE.test(pathname)) return null
  return `${pathname}${search}`.replace(LOOSE, (character) => encodeURIComponent(character))
}
