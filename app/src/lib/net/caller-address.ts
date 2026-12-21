/**
 * The caller's address as a door counts its knocks: `cf-connecting-ip`, which Cloudflare writes and a client cannot,
 * else the last hop of `x-forwarded-for` (the one Cloudflare appended to whatever the client sent), else `local`, off
 * the Worker. Framework-free.
 */
export function callerAddress(headers: Headers): string {
  return headers.get('cf-connecting-ip') ?? (headers.get('x-forwarded-for')?.split(',').at(-1)?.trim() || 'local');
}
