import 'server-only'

import { z } from 'zod'

import { requestEngine } from '@/lib/engines/http'
import { MAX_LIST_ITEMS } from '@/lib/engines/limits'
import type { EngineError } from '@/lib/engines/port'
import {
  hostingFail,
  hostingOk,
  type HostingError,
  type HostingProbe,
  type HostingProvider,
  type HostingResult,
  type NewServer,
  type ProviderServer,
  type ServerStatus,
} from '@/lib/hosting/port'

import { CONTRACT_MONTHS, isContaboProduct, isContaboRegion } from './products'

/**
 * ── Contabo, behind the hosting port ─────────────────────────────────────────
 *
 * The first hosting provider (ADR-081). Contabo lets its products be resold
 * with no programme and no approval, and its API orders, reads and cancels
 * servers (Contabo's knowledge base, "Can I resell Contabo products?").
 *
 * How it signs in: an OAuth password grant at Contabo's identity server with
 * four values from the Customer Control Panel — a client id and secret, the API
 * user and its password. A token is taken for each operation: orders are rare,
 * and a Worker keeps nothing between requests that it could be trusted to.
 * Every API request carries a fresh `x-request-id`, which Contabo requires.
 *
 * Built from the API reference, not yet against a live account (ISSUES
 * `W-31`): the response shapes below are the reference's, read leniently.
 */

export const CONTABO_API = 'https://api.contabo.com'
export const CONTABO_TOKEN_URL = 'https://auth.contabo.com/auth/realms/contabo/protocol/openid-connect/token'

export type ContaboCredentials = {
  readonly clientId: string
  readonly clientSecret: string
  /** the e-mail the Contabo account signs in with */
  readonly apiUser: string
  readonly apiPassword: string
}

/** Contabo's limit on a server's display name. */
const MAX_NAME_LENGTH = 255
/** The image's ordinary user; the server is never handed out as root. */
const DEFAULT_USER = 'admin'
/** Contabo instance ids are 64-bit integers; anything else never reaches a path. */
const INSTANCE_ID = /^\d{1,19}$/

const tokenSchema = z.object({ access_token: z.string().min(1) })

const instanceSchema = z.object({
  instanceId: z.number().int().nonnegative(),
  status: z.string(),
  ipConfig: z
    .object({ v4: z.object({ ip: z.string().nullish() }).nullish() })
    .nullish(),
})
type Instance = z.infer<typeof instanceSchema>

const instancesSchema = z.object({
  data: z.array(instanceSchema).max(MAX_LIST_ITEMS),
  _pagination: z.object({ totalElements: z.number().int().nonnegative() }).partial().nullish(),
})

const cancelSchema = z.object({
  data: z.array(z.object({ cancelDate: z.string().nullish() })).max(MAX_LIST_ITEMS),
})

/**
 * Contabo's status words in the product's. A `Map`, not an object: a status
 * named like an object's own property (`constructor`) must read as unknown,
 * not as a function (ISSUES `BUG-6`).
 */
const STATUSES = new Map<string, ServerStatus>([
  ['provisioning', 'provisioning'],
  ['installing', 'provisioning'],
  ['manual_provisioning', 'provisioning'],
  ['reset_password', 'provisioning'],
  ['running', 'running'],
  ['stopped', 'stopped'],
  ['pending_payment', 'needsAction'],
  ['verification_required', 'needsAction'],
  ['rescue', 'needsAction'],
  ['error', 'failed'],
  ['product_not_available', 'failed'],
  ['uninstalled', 'failed'],
])

function toServer(instance: Instance): ProviderServer {
  return {
    providerId: String(instance.instanceId),
    status: STATUSES.get(instance.status) ?? 'unknown',
    ipv4: instance.ipConfig?.v4?.ip || null,
  }
}

/** The request layer speaks the engine vocabulary; a provider can only fail in its network part. */
function hostingError(error: EngineError): HostingError {
  switch (error.kind) {
    case 'unreachable':
    case 'unauthorized':
    case 'forbidden':
    case 'rejected':
    case 'malformed':
      return error
    default:
      return { kind: 'malformed', detail: 'Contabo answered in a way the adapter does not read.' }
  }
}

const refused = (detail: string): HostingError => ({ kind: 'rejected', status: 400, detail })

/** Builds the provider. Stateless: the credentials are read for each call and never kept elsewhere. */
export function contaboHosting(credentials: ContaboCredentials): HostingProvider {
  async function signIn(): Promise<HostingResult<string>> {
    const result = await requestEngine(
      {
        url: CONTABO_TOKEN_URL,
        method: 'POST',
        // a token request orders nothing, so a lost one is asked again
        idempotent: true,
        headers: {},
        form: {
          grant_type: 'password',
          client_id: credentials.clientId,
          client_secret: credentials.clientSecret,
          username: credentials.apiUser,
          password: credentials.apiPassword,
        },
      },
      tokenSchema,
    )
    if (result.ok) return hostingOk(result.value.access_token)
    // The identity server answers a wrong user or password with 400 `invalid_grant` and a wrong client with 401.
    if (result.error.kind === 'rejected' && result.error.status === 400) return hostingFail({ kind: 'unauthorized' })
    return hostingFail(hostingError(result.error))
  }

  async function call<T>(
    request: { path: string; method?: 'GET' | 'POST'; body?: unknown },
    schema: z.ZodType<T>,
  ): Promise<HostingResult<T>> {
    const token = await signIn()
    if (!token.ok) return token
    const result = await requestEngine(
      {
        url: `${CONTABO_API}${request.path}`,
        method: request.method ?? 'GET',
        headers: { authorization: `Bearer ${token.value}`, 'x-request-id': crypto.randomUUID() },
        body: request.body,
      },
      schema,
    )
    return result.ok ? hostingOk(result.value) : hostingFail(hostingError(result.error))
  }

  async function oneServer(request: { path: string; method?: 'GET' | 'POST'; body?: unknown }): Promise<HostingResult<ProviderServer>> {
    const result = await call(request, instancesSchema)
    if (!result.ok) return result
    const instance = result.value.data[0]
    return instance ? hostingOk(toServer(instance)) : hostingFail({ kind: 'malformed', detail: 'Contabo answered without a server.' })
  }

  return {
    async probe(): Promise<HostingResult<HostingProbe>> {
      const result = await call({ path: '/v1/compute/instances?page=1&size=1' }, instancesSchema)
      if (!result.ok) return result
      return hostingOk({ servers: result.value._pagination?.totalElements ?? result.value.data.length })
    },

    async createServer(server: NewServer): Promise<HostingResult<ProviderServer>> {
      if (!isContaboProduct(server.productId)) return hostingFail(refused('Not a product this adapter orders.'))
      if (!isContaboRegion(server.region)) return hostingFail(refused('Not a region this adapter orders in.'))
      const displayName = server.name.trim().slice(0, MAX_NAME_LENGTH)
      if (!displayName) return hostingFail(refused('A server needs a name.'))
      return oneServer({
        path: '/v1/compute/instances',
        method: 'POST',
        body: {
          productId: server.productId,
          region: server.region,
          period: CONTRACT_MONTHS,
          displayName,
          defaultUser: DEFAULT_USER,
          ...(server.cloudInit ? { userData: server.cloudInit } : {}),
        },
      })
    },

    async getServer(providerId: string): Promise<HostingResult<ProviderServer>> {
      if (!INSTANCE_ID.test(providerId)) return hostingFail(refused('Not a Contabo server id.'))
      return oneServer({ path: `/v1/compute/instances/${providerId}` })
    },

    async cancelServer(providerId: string): Promise<HostingResult<{ endsOn: string | null }>> {
      if (!INSTANCE_ID.test(providerId)) return hostingFail(refused('Not a Contabo server id.'))
      // No date: Contabo ends the contract at the earliest date the plan allows.
      const result = await call({ path: `/v1/compute/instances/${providerId}/cancel`, method: 'POST', body: {} }, cancelSchema)
      if (!result.ok) return result
      return hostingOk({ endsOn: result.value.data[0]?.cancelDate ?? null })
    },
  }
}
