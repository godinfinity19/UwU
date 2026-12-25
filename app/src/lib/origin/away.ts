/**
 * What an asker reads while the API lives on our own server and that server does not answer: the calm page
 * (`lib/net/back-soon.ts`), and never Cloudflare's own error page.
 *
 * Framework-free: the Worker's entry bundles it.
 */
import { backSoonAnswer } from '../net/back-soon'

export const RETRY_AFTER_SECONDS = 60

const REASON = {
  en: 'The dashboard cannot be reached right now, and your work is safe. This page opens by itself when it can.',
  ar: 'لا يمكن الوصول إلى لوحة التحكم الآن، وعملك محفوظ. تُفتح هذه الصفحة من نفسها حين يعود الوصول.',
} as const

/** 503 while our server cannot be reached; 502 when it answered and the answer was cut on its way. */
export function awayAnswer(request: Request, status: 502 | 503 = 503): Response {
  return backSoonAnswer(request, {
    reason: REASON,
    error: 'away',
    status,
    retryAfterSeconds: RETRY_AFTER_SECONDS,
  })
}
