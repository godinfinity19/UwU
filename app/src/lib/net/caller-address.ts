import { ipv6Groups } from './private-address';

/** The half of an IPv6 address that says whose network it is; the other half its owner fills in as they like. */
const NETWORK_GROUPS = 4;

/**
 * Whose address it is, for whoever counts by it: an IPv4 address itself, an IPv6 one by its network (/64). A home or an
 * office is handed a whole one, so counted by the full address one person would have a new name for every knock. An
 * address whose first half is empty (this machine, an IPv4 address written as IPv6) says nothing by it and stays whole.
 */
export function networkOf(address: string): string {
  const network = ipv6Groups(address)?.slice(0, NETWORK_GROUPS) ?? [];
  return network.some(Boolean) ? `${network.map((group) => group.toString(16)).join(':')}::/64` : address;
}

/**
 * The caller's address as a door counts its knocks: `cf-connecting-ip`, which Cloudflare writes and a client cannot,
 * else the last hop of `x-forwarded-for` (the one Cloudflare appended to whatever the client sent: counted by the whole
 * header, a made-up prefix would buy new tries), else `local`, off the Worker. Framework-free.
 */
export function callerAddress(headers: Headers): string {
  return networkOf(headers.get('cf-connecting-ip') ?? (headers.get('x-forwarded-for')?.split(',').at(-1)?.trim() || 'local'));
}
