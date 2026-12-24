import type { FindingKind } from './scan';
import type { Held } from './walk';

/**
 * What no text of a portable package may say, by its shape: the second half of the scan, after the shape of the package
 * itself was read. A rule here is a net under the first half and never the reason something may pass.
 */

const UUID = '[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}';
const ONLY_UUID = new RegExp(`^${UUID}$`, 'i');

const PATTERNS: readonly (readonly [FindingKind, RegExp])[] = [
  // a token signed as JWTs are, and a sealed pass or ticket of the company's (`lib/crypto`)
  ['live-pass', /\beyJ[\w-]{6,}\.[\w-]{6,}\.[\w-]*/],
  ['live-pass', /\bv[12]\.[\w-]{4,}(?:\.[\w+/=-]{8,})+/],
  ['live-pass', /\b(?:Bearer|Basic)\s+(?=\S*\d)[\w.~+/=-]{8,}/i],
  ['credential', /\b(?:sk|pk|rk)[-_][\w-]{16,}|\bgh[pousr]_\w{20,}|\bgithub_pat_\w{20,}|\bxox[abprs]-[\w-]{10,}|\bAKIA[0-9A-Z]{16}|\bAIza[\w-]{30,}/],
  ['credential', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ['credential', /(?:pass(?:word|wd|phrase)?|secret|token|api[-_ ]?key|authorization)["']?\s*[:=]\s*["']?[^\s"'`{}$(),;]{8,}(?=["'`\s,.;]|$)/i],
  // long and random: letters of both cases with digits, or one unbroken run of letters and digits
  ['credential', /(?<![\w+/-])(?=[\w+/-]*[A-Z])(?=[\w+/-]*[a-z])(?=[\w+/-]*\d)[\w+/-]{32,}/],
  ['credential', /(?<!\w)(?=[a-z]*\d)(?=\d*[a-z])[a-z0-9]{32,}(?!\w)/i],
  // sixteen letters and digits, as an engine names what it stores
  ['credential-id', /(?<![A-Za-z0-9])(?=[a-z0-9]*[A-Z])(?=[A-Z0-9]*[a-z])(?=[A-Za-z]*\d)[A-Za-z0-9]{16}(?![A-Za-z0-9])/],
  ['private-host', /(?<![\d.])(?:\d{1,3}\.){3}\d{1,3}(?![\d.]*\d)/],
  ['private-host', /\blocalhost\b|(?<![\w.-])(?:[a-z0-9-]+\.)+(?:com|net|org|io|dev|app|ai|co|cloud|internal|local|lan)(?![\w-])/i],
  // two names and a country's ending; `id` is left out, since a run's own value is read by it (`item.json.id`)
  ['private-host', /(?<![\w.$-])(?:[a-z0-9-]+\.){2,}(?!id\b)[a-z]{2}(?![\w(-])/i],
  ['webhook', /\/webhook(?:-test|-waiting)?\b|\buwu\/[\w-]+/],
  ['run-data', /\b\d{4}-\d\d-\d\d[T ]\d\d:\d\d:\d\d|\bat \S+ \([^)]*:\d+:\d+\)/],
  ['internal-helper', /\bADR-\d+|\bISSUES\.md\b|\b(?:app|addons|scripts|supabase|runtime|docs)\/[\w./-]+\.(?:tsx?|py|mjs|sql|rs|md|sh|json)\b/],
  ['internal-helper', /\$(?:env|vars|secrets)\b/],
];

/** An address with its scheme, and what it says of the host up to the path. */
const ADDRESS = /[a-z][a-z0-9+.-]*:\/\/([^\s/"'`\\,)]*)/gi;

/** What a member is called when it holds a secret. */
const SECRET_NAME = /(?:^|[^a-z])pass$|password|passwd|passphrase|secret|token|api[-_ ]?key|authorization|credential/i;

function addressKinds(text: string, hosts: readonly string[]): readonly FindingKind[] {
  return [...text.matchAll(ADDRESS)].flatMap(([, host = '']) => (host.includes('@') ? ['credential' as const] : hosts.includes(host) ? [] : ['private-host' as const]));
}

/** Every kind of thing a text says that it may not. A host a run would work out for itself is one nobody could check. */
export function kindsIn(text: string, hosts: readonly string[]): readonly FindingKind[] {
  return [...PATTERNS.filter(([, pattern]) => pattern.test(text)).map(([kind]) => kind), ...addressKinds(text, hosts)];
}

/** Whether a text names a connection of the company's: a step's own id looks the same, and is known by where it stands. */
export function namesConnection(text: string, { path }: Held): boolean {
  return new RegExp(UUID, 'i').test(text) && !(path.at(-1) === 'id' && ONLY_UUID.test(text));
}

/** Written into the package, and not read by the run that needs it. */
function isWrittenPlainly(value: unknown): boolean {
  return typeof value === 'string' && value !== '' && !(value.startsWith('=') && value.includes('$'));
}

/** The members of a value that a name calls secret and that are written plainly: `{ apiKey: … }`, or `{ name: 'pass', value: … }`. */
export function plainSecrets(value: object): readonly string[] {
  const members = Object.entries(value).filter(([name, member]) => SECRET_NAME.test(name) && isWrittenPlainly(member));
  const { name, value: paired } = value as { readonly name?: unknown; readonly value?: unknown };
  const isPair = typeof name === 'string' && SECRET_NAME.test(name) && isWrittenPlainly(paired);
  return [...members.map(([member]) => member), ...(isPair ? ['value'] : [])];
}
