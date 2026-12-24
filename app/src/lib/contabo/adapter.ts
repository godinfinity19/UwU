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
  type Reinstall,
  type ServerByName,
  type ServerStatus,
} from '@/lib/hosting/port'

import { CONTRACT_MONTHS, isContaboProduct, isContaboRegion, SYSTEM_IMAGE } from './products'

/**
 * ── Contabo, behind the hosting port ─────────────────────────────────────────
 *
 * The first hosting provider (ADR-081). Contabo lets its products be resold
 * with no programme and no approval, and its API orders, reads, reinstalls and
 * cancels servers (Contabo's knowledge base, "Can I resell Contabo products?").
 *
 * How it signs in: an OAuth password grant at Contabo's identity server with
 * four values from the Customer Control Panel — a client id and secret, the API
 * user and its password. A token is taken for each operation: orders are rare,
 * and a Worker keeps nothing between requests that it could be trusted to.
 * Every API request carries an `x-request-id`, which Contabo requires: a fresh
 * one, or for a reinstall its own name, since Contabo's history of a server
 * keeps the id of the request that made each change.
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
/** The only ids Contabo's reference takes for a request: version 4 UUIDs, here as Postgres and Web Crypto write them. */
const REQUEST_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

/** Contabo's longest spelling of a cancel date, a day with a time to the millisecond and its offset, is 28 characters. */
const CANCEL_DATE_MAX = 40
/** The day a cancel date names: `yyyy-mm-dd` as Contabo's schema writes it, alone or before a time as its examples do. */
const CANCEL_DAY = /^(\d{4}-\d{2}-\d{2})(?:T.*)?$/

/** The day `text` names, when it is one the calendar has; null otherwise. */
function dayOf(text: string): string | null {
  const day = CANCEL_DAY.exec(text)?.[1]
  if (!day) return null
  const read = new Date(`${day}T00:00:00Z`)
  return !Number.isNaN(read.getTime()) && read.toISOString().startsWith(day) ? day : null
}

/**
 * Contabo's cancel date as the day the contract ends: empty or absent while nothing ends it. A text that names no day
 * fails the answer rather than reading as no day, so a cancelled server is never taken for one that runs on (`W-231`).
 */
const cancelDate = z
  .string()
  .max(CANCEL_DATE_MAX)
  .nullish()
  .refine((text) => !text || dayOf(text) !== null)
  .transform((text) => (text ? dayOf(text) : null))

const tokenSchema = z.object({ access_token: z.string().min(1) })

const instanceSchema = z.object({
  instanceId: z.number().int().nonnegative(),
  displayName: z.string().max(MAX_NAME_LENGTH).nullish(),
  status: z.string(),
  ipConfig: z
    .object({ v4: z.object({ ip: z.string().nullish() }).nullish() })
    .nullish(),
  cancelDate,
})
type Instance = z.infer<typeof instanceSchema>

const instancesSchema = z.object({
  data: z.array(instanceSchema).max(MAX_LIST_ITEMS),
  _pagination: z.object({ totalElements: z.number().int().nonnegative() }).partial().nullish(),
})

const cancelSchema = z.object({
  data: z.array(z.object({ cancelDate })).max(MAX_LIST_ITEMS),
})

const reinstallSchema = z.object({
  data: z.array(z.object({ instanceId: z.number().int().nonnegative() })).max(MAX_LIST_ITEMS),
})

/** Contabo's images, its own and the account's: `standardImage` tells them apart, since both may carry one name. */
const imagesSchema = z.object({
  data: z.array(z.object({ imageId: z.string().min(1), name: z.string(), standardImage: z.boolean() })).max(MAX_LIST_ITEMS),
  _pagination: z.object({ totalElements: z.number().int().nonnegative() }).partial().nullish(),
})

/** Contabo's history of its servers: each change with the id of the request that made it. */
const historySchema = z.object({
  data: z.array(z.object({ instanceId: z.number().int().nonnegative(), requestId: z.string() })).max(MAX_LIST_ITEMS),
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
    endsOn: instance.cancelDate,
  }
}

const NO_SERVER = 'Contabo answered without a server.'

/** The server an answer is about, or `without` when it names none. */
function firstServer({ data }: z.infer<typeof instancesSchema>, without: HostingError): HostingResult<ProviderServer> {
  const [instance] = data
  return instance ? hostingOk(toServer(instance)) : hostingFail(without)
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

/**
 * A write's failure once the write may have left: the network failed after it was sent, its answer could not be read,
 * or Contabo failed (a 5xx) — any of them after Contabo may have ordered or ended the server. A 4xx refused it, and the
 * sign-in that comes first fails before anything is sent.
 */
function writeError(error: EngineError): HostingError {
  if (error.kind === 'unreachable' || error.kind === 'malformed') return { kind: 'unknown', detail: error.detail }
  if (error.kind === 'rejected' && error.status >= 500) return { kind: 'unknown', detail: error.detail || `HTTP ${error.status}` }
  return hostingError(error)
}

const refused = (detail: string): HostingError => ({ kind: 'rejected', status: 400, detail })

/** How many servers one search reads: one name is one server, and more than a page is already more than one. */
const SEARCH_PAGE = 10
/** How many images one search reads, as many as Contabo's own command line asks for: one name may begin many others. */
const IMAGE_PAGE = 100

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

  /**
   * `write` marks a request that orders, ends or wipes a server: its failure after it may have left is `unknown`.
   * `requestId` is the request's name in Contabo's records, a fresh one unless the caller must ask about it later.
   */
  type ApiRequest = { path: string; method?: 'GET' | 'POST' | 'PUT'; body?: unknown; write?: boolean; requestId?: string }

  async function send<T>(token: string, request: ApiRequest, schema: z.ZodType<T>): Promise<HostingResult<T>> {
    const result = await requestEngine(
      {
        url: `${CONTABO_API}${request.path}`,
        method: request.method ?? 'GET',
        headers: { authorization: `Bearer ${token}`, 'x-request-id': request.requestId ?? crypto.randomUUID() },
        body: request.body,
      },
      schema,
    )
    if (result.ok) return hostingOk(result.value)
    return hostingFail(request.write ? writeError(result.error) : hostingError(result.error))
  }

  async function call<T>(request: ApiRequest, schema: z.ZodType<T>): Promise<HostingResult<T>> {
    const token = await signIn()
    return token.ok ? send(token.value, request, schema) : token
  }

  /**
   * The id Contabo lists `SYSTEM_IMAGE` under, and only when it is certain: the filters may match a name in part, and
   * an image of ours may carry the same one, so one standard image of exactly that name is looked for here.
   */
  async function systemImage(token: string): Promise<HostingResult<string>> {
    const query = new URLSearchParams({ standardImage: 'true', name: SYSTEM_IMAGE, page: '1', size: String(IMAGE_PAGE) })
    const result = await send(token, { path: `/v1/compute/images?${query.toString()}` }, imagesSchema)
    if (!result.ok) return result
    const { data, _pagination } = result.value
    if ((_pagination?.totalElements ?? data.length) > data.length) {
      return hostingFail(refused(`Contabo lists more images for ${SYSTEM_IMAGE} than one page holds, so which one is it is not known.`))
    }
    const named = data.filter((image) => image.standardImage && image.name === SYSTEM_IMAGE)
    const [only] = named
    if (only && named.length === 1) return hostingOk(only.imageId)
    return hostingFail(refused(`Contabo lists ${named.length} standard images named ${SYSTEM_IMAGE}, and a server needs exactly 1.`))
  }

  /** A write that puts the system on a server: what it asks for besides, and the document the first boot runs. */
  type Installed = Omit<ApiRequest, 'body' | 'write'> & { body?: Record<string, unknown>; cloudInit: string | undefined }

  /**
   * Sends such a write, once the image's id was read under the same sign-in. A failure before the write is never
   * `unknown`: nothing was ordered and nothing wiped.
   */
  async function install<T>({ cloudInit, body, ...request }: Installed, schema: z.ZodType<T>): Promise<HostingResult<T>> {
    const token = await signIn()
    if (!token.ok) return token
    const image = await systemImage(token.value)
    if (!image.ok) return image
    const system = { imageId: image.value, defaultUser: DEFAULT_USER, ...(cloudInit ? { userData: cloudInit } : {}) }
    return send(token.value, { ...request, write: true, body: { ...body, ...system } }, schema)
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
      const body = { productId: server.productId, region: server.region, period: CONTRACT_MONTHS, displayName }
      const result = await install({ path: '/v1/compute/instances', method: 'POST', body, cloudInit: server.cloudInit }, instancesSchema)
      if (!result.ok) return result
      return firstServer(result.value, { kind: 'unknown', detail: NO_SERVER })
    },

    async getServer(providerId: string): Promise<HostingResult<ProviderServer>> {
      if (!INSTANCE_ID.test(providerId)) return hostingFail(refused('Not a Contabo server id.'))
      const result = await call({ path: `/v1/compute/instances/${providerId}` }, instancesSchema)
      if (!result.ok) return result
      return firstServer(result.value, { kind: 'malformed', detail: NO_SERVER })
    },

    async findServer(name: string): Promise<HostingResult<ServerByName>> {
      const displayName = name.trim()
      if (!displayName || displayName.length > MAX_NAME_LENGTH) return hostingFail(refused('Not a name this adapter gives a server.'))
      const query = new URLSearchParams({ displayName, page: '1', size: String(SEARCH_PAGE) })
      const result = await call({ path: `/v1/compute/instances?${query.toString()}` }, instancesSchema)
      if (!result.ok) return result
      const { data, _pagination } = result.value
      // Contabo's filter is read as a match, not as the name itself, so the name is compared here
      const named = data.filter((instance) => instance.displayName === displayName)
      const [only] = named
      if ((_pagination?.totalElements ?? data.length) > data.length || named.length > 1) return hostingOk({ kind: 'several' })
      return hostingOk(only ? { kind: 'one', server: toServer(only) } : { kind: 'none' })
    },

    async cancelServer(providerId: string): Promise<HostingResult<{ endsOn: string | null }>> {
      if (!INSTANCE_ID.test(providerId)) return hostingFail(refused('Not a Contabo server id.'))
      // No date: Contabo ends the contract at the earliest date the plan allows.
      const result = await call({ path: `/v1/compute/instances/${providerId}/cancel`, method: 'POST', body: {}, write: true }, cancelSchema)
      if (!result.ok) return result
      return hostingOk({ endsOn: result.value.data[0]?.cancelDate ?? null })
    },

    async reinstallServer(providerId: string, { requestId, cloudInit }: Reinstall): Promise<HostingResult<null>> {
      if (!INSTANCE_ID.test(providerId)) return hostingFail(refused('Not a Contabo server id.'))
      if (!REQUEST_ID.test(requestId)) return hostingFail(refused('Not a name Contabo keeps a request under.'))
      const result = await install({ path: `/v1/compute/instances/${providerId}`, method: 'PUT', requestId, cloudInit }, reinstallSchema)
      if (!result.ok) return result
      const named = result.value.data.some((instance) => String(instance.instanceId) === providerId)
      return named ? hostingOk(null) : hostingFail({ kind: 'unknown', detail: 'Contabo answered a reinstall without its server.' })
    },

    async tookReinstall(providerId: string, requestId: string): Promise<HostingResult<boolean>> {
      if (!INSTANCE_ID.test(providerId)) return hostingFail(refused('Not a Contabo server id.'))
      if (!REQUEST_ID.test(requestId)) return hostingFail(refused('Not a name Contabo keeps a request under.'))
      const query = new URLSearchParams({ instanceId: providerId, requestId, page: '1', size: String(SEARCH_PAGE) })
      const result = await call({ path: `/v1/compute/instances/audits?${query.toString()}` }, historySchema)
      if (!result.ok) return result
      // the filters are Contabo's word; which entry is this reinstall's is read here
      return hostingOk(result.value.data.some((entry) => String(entry.instanceId) === providerId && entry.requestId === requestId))
    },
  }
}
