import { getN8nConnection } from '@/lib/data/connections'
import { getSecret, SECRET_KEYS } from '@/lib/secrets'
import { resilientFetch } from '@/lib/net/resilient-fetch'
import { UserFacingError } from '@/lib/errors'
import type { PipelineTrigger, TriggerResult } from './types'

/**
 * n8n adapter for the {@link PipelineTrigger} port (Constitution §A2 — SDKs/
 * external systems sit behind an interface). It POSTs to the owner's n8n webhooks
 * with the shared `x-rf-secret` header so the endpoints stay authenticated.
 * SERVER-ONLY (reads the vault via the service-role client).
 */
const WEBHOOK_HEADER = 'x-rf-secret'
const TIMEOUT_MS = 15000

class N8nPipelineTrigger implements PipelineTrigger {
  constructor(
    private readonly baseUrl: string,
    private readonly secret: string,
  ) {}

  private async post(path: string, body: unknown, successMessage: string): Promise<TriggerResult> {
    try {
      const res = await resilientFetch(`${this.baseUrl}/webhook/${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', [WEBHOOK_HEADER]: this.secret },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      })
      if (res.ok) return { ok: true, message: successMessage }
      if (res.status === 403 || res.status === 401)
        return { ok: false, message: 'رُفض الطلب (سر الـ webhook غير مطابق) — أعد الربط.' }
      if (res.status === 404)
        return { ok: false, message: 'الـ workflow غير موجود/غير مفعّل على n8n.' }
      return { ok: false, message: `n8n ردّ بحالة ${res.status}.` }
    } catch (e) {
      // Friendly to the user, detailed in the logs (§6). Never log the secret.
      console.error(`[n8n] webhook '${path}' failed:`, e instanceof Error ? e.message : e)
      return { ok: false, message: 'تعذّر الوصول لـ n8n — راجع الاتصال في صفحة الاتصال والحسابات.' }
    }
  }

  startClipJob(url: string): Promise<TriggerResult> {
    return this.post('clip-job', { url }, 'بدأ التشغيل ✅ — المسودات هتظهر خلال دقيقة أو دقيقتين.')
  }

  processLatest(): Promise<TriggerResult> {
    return this.post('latest', {}, 'بدأ التشغيل ✅ — بنجيب آخر فيديو ونقصّه، المسودات هتظهر قريب.')
  }

  publishClip(clipId: string): Promise<TriggerResult> {
    return this.post('publish', { clipId }, 'جارٍ الرفع على يوتيوب ✅ — هيظهر «منشور» خلال لحظات.')
  }
}

/**
 * Build a trigger for an org: base URL from its n8n connection, the webhook
 * secret from the encrypted vault. Throws a typed message when either is missing.
 */
export async function createPipelineTrigger(orgId: string): Promise<PipelineTrigger> {
  const conn = await getN8nConnection(orgId)
  if (!conn?.base_url) {
    throw new UserFacingError('اربط n8n أولًا من صفحة «الاتصال والحسابات».')
  }
  const secret = await getSecret(orgId, SECRET_KEYS.pipelineWebhookSecret)
  if (!secret) {
    throw new UserFacingError('سر تشغيل الـ pipeline غير موجود — أعد الربط أو تواصل مع الدعم.')
  }
  return new N8nPipelineTrigger(conn.base_url.replace(/\/+$/, ''), secret)
}
