'use server'

import crypto from 'node:crypto'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { createSupabaseServerClient } from '@/lib/supabase/server'
import { denyReason, getActiveOrg } from '@/lib/org/active'
import { decryptSecret, encryptSecret } from '@/lib/crypto/encryption'
import { resilientFetch } from '@/lib/net/resilient-fetch'
import { assertPublicHttpUrl } from '@/lib/net/safe-url'

export type ConnState = { ok: boolean; message: string } | null

/**
 * `.url()` is deliberately NOT the destination check — it accepts
 * `http://localhost`, `http://169.254.169.254` and bare container names. The real
 * gate is `assertPublicHttpUrl` below; this only bounds the shape and length.
 */
const schema = z.object({
  base_url: z.string().url().max(300),
  api_key: z.string().min(1).max(4000),
})

/** Validate reachability + the API key against the n8n public API. */
async function pingN8n(baseUrl: string, apiKey: string): Promise<{ ok: boolean; message: string }> {
  try {
    const res = await resilientFetch(`${baseUrl}/api/v1/workflows?limit=1`, {
      headers: { 'X-N8N-API-KEY': apiKey, accept: 'application/json' },
      signal: AbortSignal.timeout(8000),
    })
    if (res.ok) return { ok: true, message: 'n8n is connected and the API key is valid ✅' }
    if (res.status === 401) return { ok: false, message: 'Invalid API key — check your n8n settings.' }
    return { ok: false, message: `n8n responded with status ${res.status}.` }
  } catch {
    return { ok: false, message: 'Could not reach n8n — verify the URL and make sure your instance is running.' }
  }
}

/** Save the n8n URL + API key (encrypted), auto-generate the webhook secret, then test. */
export async function saveAndTestN8n(_prev: ConnState, formData: FormData): Promise<ConnState> {
  const supabase = createSupabaseServerClient()
  let orgId: string
  let role: Awaited<ReturnType<typeof getActiveOrg>>['role']
  try {
    ;({ orgId, role } = await getActiveOrg(supabase))
  } catch {
    return { ok: false, message: 'Please sign in again.' }
  }

  /* This writes a credential and points the server at a host of the caller's
     choosing. Both are owner/admin territory; RLS does not cover it, because the
     read below runs through the user's own client but the DECISION does not. */
  const denied = denyReason(role, 'settings.write')
  if (denied) return { ok: false, message: denied }

  const base_url = String(formData.get('base_url') ?? '')
    .trim()
    .replace(/\/+$/, '')
  const typedKey = String(formData.get('api_key') ?? '').trim()

  /* `.eq('org_id', orgId)` is not belt-and-braces here — it is the fix for a
     latent bug. This read leaned entirely on RLS, which returned exactly one row
     while `auth_org_id()` could only ever name one org. Migration 0013 widened
     visibility to every org you are a member of, and `maybeSingle()` THROWS on
     more than one row — so the moment a second agency existed, saving an n8n
     connection would have started failing with a PostgREST error. */
  const { data: existing } = await supabase
    .from('n8n_connections')
    .select('*')
    .eq('org_id', orgId)
    .maybeSingle()

  /* ── THE CREDENTIAL LEAK THIS REPLACES ──────────────────────────────────
     "Keep the saved key when the field is left blank" is a genuine convenience,
     and it was also a way to walk off with the key: point `base_url` at a host
     you control, leave the field empty, press save — and the server decrypts the
     stored key and hands it to you in a request header.

     The convenience is only sound while the DESTINATION is unchanged. The moment
     it moves, the key has to be typed again. Anyone entitled to redirect the
     connection already knows its key; anyone who does not, must not learn it by
     redirecting. */
  const destinationMoved = Boolean(existing?.base_url) && existing?.base_url !== base_url
  if (typedKey === '' && destinationMoved) {
    return {
      ok: false,
      message: 'You changed the n8n URL — please re-enter your API key. Stored keys are never sent to a new host.',
    }
  }

  // Blank field + unchanged destination → keep the saved key (masked "•••• saved").
  const apiKey =
    typedKey !== ''
      ? typedKey
      : existing?.api_key_ciphertext
        ? decryptSecret(existing.api_key_ciphertext)
        : ''

  const parsed = schema.safeParse({ base_url, api_key: apiKey })
  if (!parsed.success) {
    return { ok: false, message: 'A valid n8n URL (https://) and API key are required.' }
  }

  // Defence in depth: even a legitimately-typed key must not be fetched toward
  // loopback, private space, or a container name reachable only from inside.
  const target = await assertPublicHttpUrl(parsed.data.base_url)
  if (!target.ok) return { ok: false, message: target.reason }

  const result = await pingN8n(parsed.data.base_url, parsed.data.api_key)

  const row: Record<string, unknown> = {
    org_id: orgId,
    base_url: parsed.data.base_url,
    api_key_ciphertext: encryptSecret(parsed.data.api_key),
    // Auto-generate the webhook shared secret once (client never types it).
    secret_ciphertext:
      existing?.secret_ciphertext ?? encryptSecret(crypto.randomBytes(24).toString('base64url')),
    status: result.ok ? 'connected' : 'error',
    last_tested_at: new Date().toISOString(),
    last_error: result.ok ? null : result.message,
  }

  const { error } = await supabase.from('n8n_connections').upsert(row, { onConflict: 'org_id' })
  if (error) return { ok: false, message: `Save failed: ${error.message}` }

  revalidatePath('/connections')
  return result
}

/** Re-test the stored connection. */
export async function testN8n(_prev: ConnState, _formData: FormData): Promise<ConnState> {
  const supabase = createSupabaseServerClient()
  let orgId: string
  let role: Awaited<ReturnType<typeof getActiveOrg>>['role']
  try {
    ;({ orgId, role } = await getActiveOrg(supabase))
  } catch {
    return { ok: false, message: 'Please sign in again.' }
  }

  // Testing sends the decrypted key over the wire and rewrites connection state.
  const denied = denyReason(role, 'settings.write')
  if (denied) return { ok: false, message: denied }

  // scoped for the same reason as the read in `saveAndTestN8n` above
  const { data: conn } = await supabase
    .from('n8n_connections')
    .select('*')
    .eq('org_id', orgId)
    .maybeSingle()
  if (!conn?.base_url || !conn.api_key_ciphertext) {
    return { ok: false, message: 'Save your URL and API key first.' }
  }

  /* Re-vetted rather than trusted: this row may predate the destination check,
     so a URL that could never be saved today can still be sitting in the table. */
  const target = await assertPublicHttpUrl(conn.base_url)
  if (!target.ok) {
    return { ok: false, message: `Stored URL is no longer accepted: ${target.reason}` }
  }

  const result = await pingN8n(conn.base_url, decryptSecret(conn.api_key_ciphertext))
  await supabase
    .from('n8n_connections')
    .update({
      status: result.ok ? 'connected' : 'error',
      last_tested_at: new Date().toISOString(),
      last_error: result.ok ? null : result.message,
    })
    .eq('org_id', orgId)

  revalidatePath('/connections')
  return result
}

/** Placeholder — auto-installing workflows lands with the media-worker phase. */
export async function installN8nWorkflows(_prev: ConnState, _formData: FormData): Promise<ConnState> {
  return {
    ok: false,
    message: 'Automatic workflow installation will be enabled in the upcoming media-worker release.',
  }
}
