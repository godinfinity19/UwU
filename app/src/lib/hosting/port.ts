import type { EngineError } from '@/lib/engines/port'

/**
 * ── The hosting port ─────────────────────────────────────────────────────────
 *
 * How the control plane asks a provider for a server (ADR-081). A managed
 * server (ADR-080, mode 1) is ordered, watched and ended through THIS, so the
 * provisioning flow never learns which provider it is talking to; Contabo is
 * the first implementation (`lib/contabo/adapter.ts`), and a second provider
 * is a second adapter, not an `if` in the flow.
 *
 * The same rules as the engine port (`lib/engines/port.ts`):
 *   · a remote condition is a value, never a throw;
 *   · credentials are the adapter's, given when it is built, never stored by it;
 *   · nothing here orders a server by itself — `createServer` is called by a
 *     flow that has been paid for, and that flow is not built yet.
 *
 * The HTTP mechanics — timeout, no redirects, a bounded body checked by zod —
 * are the engines' (`requestEngine`): one hardened round-trip for every API
 * the product calls out to.
 */

/**
 * What can go wrong talking to a provider: the engine port's network vocabulary, minus what only engines say, and
 * `unknown`: a write that may have been done, since it left and then the network failed, its answer could not be read,
 * or the provider failed (a 5xx). Only `createServer`, `cancelServer` and `reinstallServer` say it, and a caller settles
 * it by looking (`findServer`, `getServer`, `tookReinstall`), never by sending the write again (ADR-190).
 */
export type HostingError =
  | Extract<EngineError, { kind: 'unreachable' | 'unauthorized' | 'forbidden' | 'rejected' | 'malformed' }>
  | { kind: 'unknown'; detail: string }

export type HostingResult<T> = { ok: true; value: T } | { ok: false; error: HostingError }

export function hostingOk<T>(value: T): HostingResult<T> {
  return { ok: true, value }
}

export function hostingFail<T = never>(error: HostingError): HostingResult<T> {
  return { ok: false, error }
}

/**
 * A server's state in the product's words. `needsAction` is the provider
 * waiting on the account — a payment, an identity check — which no retry fixes;
 * `failed` is a server that will not come up as ordered.
 */
export type ServerStatus = 'provisioning' | 'running' | 'stopped' | 'needsAction' | 'failed' | 'unknown'

export type ProviderServer = {
  /** the provider's own id, as text */
  readonly providerId: string
  readonly status: ServerStatus
  /** `null` until the provider has assigned one */
  readonly ipv4: string | null
  /** The day the provider ends the server's contract on, `yyyy-mm-dd`, once it was cancelled; `null` while nothing ends it. */
  readonly endsOn: string | null
}

export type NewServer = {
  /** one of the adapter's products — anything else is refused before a request is sent */
  readonly productId: string
  /** one of the adapter's regions — likewise */
  readonly region: string
  /** the name shown in the provider's panel, at most 255 characters */
  readonly name: string
  /** a cloud-init document the server runs on its first boot */
  readonly cloudInit?: string
}

export type Reinstall = {
  /**
   * The reinstall's own name at the provider, a version 4 UUID in lowercase: the one thing a lost answer leaves to ask
   * about it by, so it is known before the request is sent.
   */
  readonly requestId: string
  /** a cloud-init document the server runs on its first boot */
  readonly cloudInit?: string
}

/** The servers named exactly one name: none, one, or more than one (an order that went twice, or one made by hand). */
export type ServerByName =
  | { readonly kind: 'none' }
  | { readonly kind: 'one'; readonly server: ProviderServer }
  | { readonly kind: 'several' }

/** What a connection check learned: the credentials work, and how many servers the account holds. */
export type HostingProbe = { readonly servers: number }

export interface HostingProvider {
  /** Signs in and counts the account's servers. Orders nothing. */
  probe(): Promise<HostingResult<HostingProbe>>
  /** Orders one server, billed monthly. */
  createServer(server: NewServer): Promise<HostingResult<ProviderServer>>
  getServer(providerId: string): Promise<HostingResult<ProviderServer>>
  /** The server named exactly `name` in the provider's panel. Orders nothing. */
  findServer(name: string): Promise<HostingResult<ServerByName>>
  /** Ends the server's contract at the provider's earliest date, the day it answers; it keeps running until then. */
  cancelServer(providerId: string): Promise<HostingResult<{ endsOn: string | null }>>
  /**
   * Installs a server's system anew, the one servers are ordered with: every file on it is gone for good. It keeps its
   * id and its contract.
   */
  reinstallServer(providerId: string, reinstall: Reinstall): Promise<HostingResult<null>>
  /** Whether the provider's own record holds the reinstall named `requestId`. Not there may also mean not there yet. */
  tookReinstall(providerId: string, requestId: string): Promise<HostingResult<boolean>>
}
