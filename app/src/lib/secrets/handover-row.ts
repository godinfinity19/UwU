/**
 * The vault row that carries the site's settings handed over to the new server. What it holds is sealed to that
 * server's key and not to ours, so the key rotation leaves it alone. Client-safe: a name only.
 */
export const HANDOVER_ROW_KEY = 'handover.sealed_settings'
