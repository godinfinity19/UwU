'use server'

import { createSupabaseServerClient } from '@/lib/supabase/server'
import { getActiveOrg } from '@/lib/org/active'
import { rotateEncryptedColumns } from '@/lib/crypto/rotate'

export type FormState = { ok: boolean; message: string } | null

/**
 * Re-seal every stored secret under the active encryption key.
 *
 * ## Why this is gated on `owner` rather than on a capability
 *
 * The encryption key belongs to the DEPLOYMENT, not to a tenant: this pass
 * rewrites `org_secrets` and `engine_connections` for every organisation on the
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
  const supabase = await createSupabaseServerClient()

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
