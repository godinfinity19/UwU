import { answerHostingCommand } from '@/lib/ops/hosting-door';

/**
 * Rust Ops' hosting door (ADR-190): one signed command a request, answered from the product's own hosting adapter
 * (`lib/ops/hosting-door.ts`). Closed, a 404, while Rust Ops' public key is unset; never cached.
 */

export const dynamic = 'force-dynamic';

export function POST(request: Request): Promise<Response> {
  return answerHostingCommand(request);
}
