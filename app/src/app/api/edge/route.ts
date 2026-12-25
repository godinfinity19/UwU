import { answerEdgeAsk } from '@/lib/edge/door'

/**
 * Where our own server asks the Worker for what only Cloudflare holds (`lib/edge/door.ts`). The Worker
 * always answers this address itself (`lib/origin/routes.ts`); on our server it is shut.
 */
export const dynamic = 'force-dynamic'

export const POST = (request: Request): Promise<Response> => answerEdgeAsk(request)
