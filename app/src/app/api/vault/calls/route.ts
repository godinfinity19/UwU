import { answerVaultCall } from '@/lib/vault-functions/door'

/** `POST /api/vault/calls`: one call of a Vault function, by a consumer under its own grant (`lib/vault-functions/door.ts`). */
export const dynamic = 'force-dynamic'

export function POST(request: Request): Promise<Response> {
  return answerVaultCall(request)
}
