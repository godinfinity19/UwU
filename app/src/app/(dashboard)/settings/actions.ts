'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { createSupabaseServerClient } from '@/lib/supabase/server'
import { denyReason, getActiveOrg } from '@/lib/org/active'
import { rotateEncryptedColumns } from '@/lib/crypto/rotate'

export type FormState = { ok: boolean; message: string } | null

const schema = z.object({
  automation_level: z.enum(['manual', 'review', 'auto']),
  daily_post_limit: z.number().int().min(0).max(100),
  default_platforms: z.array(z.enum(['youtube', 'tiktok', 'facebook'])),
  timezone: z.string().min(1).max(64),
  ai_primary_provider: z.enum(['nim', 'ollama', 'gemini']),
  ai_fallback_provider: z.enum(['nim', 'ollama', 'gemini']),
  require_publish_confirmation: z.boolean(),
})

export async function saveSettings(_prev: FormState, formData: FormData): Promise<FormState> {
  const supabase = createSupabaseServerClient()

  let orgId: string
  let role: Awaited<ReturnType<typeof getActiveOrg>>['role']
  try {
    ;({ orgId, role } = await getActiveOrg(supabase))
  } catch {
    return { ok: false, message: 'Could not verify your account. Please sign in again.' }
  }

  /* `daily_post_limit` and `require_publish_confirmation` are the two values the
     publish guard reads, so this form edits safety policy, not preferences. RLS
     covers the write; this covers the decision instead of surfacing a raw
     Postgres refusal. */
  const denied = denyReason(role, 'settings.write')
  if (denied) return { ok: false, message: denied }

  const parsed = schema.safeParse({
    automation_level: formData.get('automation_level'),
    daily_post_limit: Number(formData.get('daily_post_limit') ?? 0),
    default_platforms: formData.getAll('default_platforms'),
    timezone: formData.get('timezone'),
    ai_primary_provider: formData.get('ai_primary_provider'),
    ai_fallback_provider: formData.get('ai_fallback_provider'),
    // Unchecked checkbox → absent in FormData.
    require_publish_confirmation: formData.get('require_publish_confirmation') === 'on',
  })

  if (!parsed.success) {
    return { ok: false, message: 'Invalid settings. Please check the fields.' }
  }

  const { error } = await supabase
    .from('settings')
    .upsert({ org_id: orgId, ...parsed.data }, { onConflict: 'org_id' })

  if (error) {
    return { ok: false, message: `Save failed: ${error.message}` }
  }

  revalidatePath('/settings')
  return { ok: true, message: 'Settings saved ✅' }
}

/**
 * Re-seal every stored secret under the active encryption key.
 *
 * ## Why this is gated on `owner` rather than on a capability
 *
 * The encryption key belongs to the DEPLOYMENT, not to a tenant: this pass
 * rewrites `org_secrets` and `n8n_connections` for every organisation on the
 * box, not only the one the caller is acting as. There is no capability for
 * "may act on the whole installation", because the capability table describes
 * what a role may do INSIDE an org — so `settings.write` would be wrong here in
 * a way that reads correct, since `admin` holds it.
 *
 * `owner` is the honest interim while this installation has one real tenant.
 * **When a second paying agency exists, this control has to move off the tenant
 * settings page onto a platform-admin surface**, or one customer's owner is
 * pressing a button that rewrites another customer's secrets.
 */
export async function rotateEncryptionKeyAction(
  _prev: FormState,
  _formData: FormData,
): Promise<FormState> {
  const supabase = createSupabaseServerClient()

  let role: Awaited<ReturnType<typeof getActiveOrg>>['role']
  try {
    ;({ role } = await getActiveOrg(supabase))
  } catch {
    return { ok: false, message: 'Could not verify your account. Please sign in again.' }
  }
  if (role !== 'owner') {
    return { ok: false, message: 'Encryption key rotation is restricted to the organization owner.' }
  }

  try {
    const report = await rotateEncryptedColumns()

    if (report.failures.length > 0) {
      console.error('[rotate] failures:', report.failures)
      return {
        ok: false,
        message:
          `Re-encrypted ${report.rewritten} values, but ${report.failures.length} failed — ` +
          'no failed row was overwritten, and its data remains intact. Most likely the previous key is not configured: ' +
          'set the old key in TOKEN_ENCRYPTION_KEY_PREVIOUS and try again.',
      }
    }

    if (report.rewritten === 0) {
      return {
        ok: true,
        message:
          `Nothing to rotate — all secrets (${report.alreadyCurrent}) are already encrypted with the active key ` +
          `"${report.activeKeyId}".`,
      }
    }

    /* The last step is a human one and the screen has to say so: while
       TOKEN_ENCRYPTION_KEY_PREVIOUS is still set, the retired key can still open
       everything, which is the state rotation exists to leave. */
    const tail = report.previousKeyConfigured
      ? ' Now remove TOKEN_ENCRYPTION_KEY_PREVIOUS from your server environment and redeploy — until then, the old key remains accepted.'
      : ''

    return {
      ok: true,
      message:
        `Re-encrypted ${report.rewritten} values with key "${report.activeKeyId}"` +
        (report.alreadyCurrent ? ` (${report.alreadyCurrent} were already current)` : '') +
        '.' +
        tail,
    }
  } catch (e) {
    console.error('[rotate] failed:', e instanceof Error ? e.message : e)
    return { ok: false, message: 'Could not complete key rotation — check the server logs.' }
  }
}
