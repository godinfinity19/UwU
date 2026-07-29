/**
 * One frozen instant for the whole product.
 *
 * Nothing calls `Date.now()` during render. Every "2h ago", every countdown,
 * every "this week" bucket derives from this constant, which is what keeps the
 * server and client markup byte-identical — no hydration warnings, and no label
 * that silently changes between paint and rehydrate.
 *
 * In a live build this is the request timestamp, resolved once at the top of
 * the tree and passed down. The shape of the code does not change.
 */
export const NOW = new Date('2026-07-27T09:40:00.000Z');

/** the owner's working timezone — every wall-clock label is rendered in it */
export const TZ = 'Africa/Cairo';
