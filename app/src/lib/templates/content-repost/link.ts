/**
 * ── A YouTube link, as the page and the clips run take it ───────────────────
 *
 * A link is a name, never a source: the page reads the video's id out of a pasted
 * one to ask whose video it is (`lib/automation/linked-video.ts`), and nothing is
 * fetched from it. A run starts from the person's own file or the ready sample
 * (ADR-211), and the engine is sent the address the server builds from the video's
 * id. The id is read back out of that address before it leaves (`askToStart`), so a
 * word that is not an id is never sent. The links read are the media service's own
 * (`addons/media/uwu_media/clips/youtube.py`, `video_id`): youtube.com/watch?v=,
 * m.youtube.com, youtube.com/shorts/ and /live/, and youtu.be/, with or without
 * www and the scheme. The link's other parameters (a time, a playlist, a share
 * id) are ignored. It is read the way Python's `urlsplit` and `parse_qs` read
 * it, so a link one side takes is a link the other side takes: a port, a user,
 * a path that differs by a dot or a capital, or a host that only looks like
 * YouTube's is refused on both.
 *
 * Framework-free and free of zod, so the browser can import it.
 */

/** The longest link a clips run takes, in characters (`addons/media/uwu_media/kinds/clips.py`, `LONGEST_LINK`). */
export const MAX_LINK_LENGTH = 300;

const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
/** A link that opens with a scheme names its own; any other is read as https. */
const SCHEME = /^[A-Za-z][A-Za-z0-9+.-]*:/;
const SITE_HOSTS: ReadonlySet<string> = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com']);
const SHORT_HOSTS: ReadonlySet<string> = new Set(['youtu.be', 'www.youtu.be']);
const SITE_PATH = /^\/(?:shorts|live)\/([^/]+)\/?$/;
const SHORT_PATH = /^\/([^/]+)\/?$/;
/**
 * What Python's `str.strip()` takes off either end, by code point: its whitespace, which is not quite
 * JavaScript's (`trim()` also takes U+FEFF, and leaves U+001C to U+001F and U+0085).
 */
const PYTHON_SPACE: ReadonlySet<number> = new Set([
  0x09, 0x0a, 0x0b, 0x0c, 0x0d, 0x1c, 0x1d, 0x1e, 0x1f, 0x20, 0x85, 0xa0, 0x1680,
  ...Array.from({ length: 11 }, (_, i) => 0x2000 + i),
  0x2028, 0x2029, 0x202f, 0x205f, 0x3000,
]);
/** What `urlsplit` removes from anywhere in a link before it reads it. */
const UNSAFE = /[\t\r\n]/g;

type LinkParts = { readonly scheme: string; readonly host: string; readonly path: string; readonly query: string };

function strip(text: string): string {
  let start = 0;
  let end = text.length;
  while (start < end && PYTHON_SPACE.has(text.charCodeAt(start))) start += 1;
  while (end > start && PYTHON_SPACE.has(text.charCodeAt(end - 1))) end -= 1;
  return text.slice(start, end);
}

/** A link cut as `urlsplit` cuts it: the scheme, everything between `//` and the next `/`, `?` or `#`, the path and the query. */
function split(link: string): LinkParts {
  const text = link.replace(UNSAFE, '');
  const colon = text.indexOf(':');
  let rest = text.slice(colon + 1);
  let host = '';
  if (rest.startsWith('//')) {
    const end = rest.slice(2).search(/[/?#]/);
    const stop = end === -1 ? rest.length : end + 2;
    host = rest.slice(2, stop);
    rest = rest.slice(stop);
  }
  const [beforeFragment = ''] = rest.split('#', 1);
  const mark = beforeFragment.indexOf('?');
  return {
    scheme: text.slice(0, colon).toLowerCase(),
    host: host.toLowerCase(),
    path: mark === -1 ? beforeFragment : beforeFragment.slice(0, mark),
    query: mark === -1 ? '' : beforeFragment.slice(mark + 1),
  };
}

/** Where each accepted form keeps the id. `parse_qs` leaves out a blank value, and two `v`s are no answer. */
function idIn({ scheme, host, path, query }: LinkParts): string | null {
  if (scheme !== 'http' && scheme !== 'https') return null;
  if (SITE_HOSTS.has(host) && path === '/watch') {
    const values = new URLSearchParams(query).getAll('v').filter((value) => value !== '');
    return values.length === 1 ? (values[0] ?? null) : null;
  }
  const pattern = SITE_HOSTS.has(host) ? SITE_PATH : SHORT_HOSTS.has(host) ? SHORT_PATH : null;
  return pattern?.exec(path)?.[1] ?? null;
}

/** The 11-character id of a pasted YouTube video link, or null when it is not one this template takes. */
export function youtubeVideoId(link: string): string | null {
  // counted in characters, as Python counts a string, not in UTF-16 units
  if (typeof link !== 'string' || Array.from(link).length > MAX_LINK_LENGTH) return null;
  const text = strip(link);
  const found = idIn(split(SCHEME.test(text) ? text : `https://${text}`));
  return found !== null && VIDEO_ID.test(found) ? found : null;
}
