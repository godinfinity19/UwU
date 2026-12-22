import { answerAgentAsk } from '@/lib/ops/agent-door';

/**
 * The door a managed server's agent asks at (ADR-206): one signed ask a request, to be let in or to hear where it
 * stands (`lib/ops/agent-door.ts`). Shut, a 404, until `OPS_AGENT_DOOR` is `1`; never cached.
 */

export const dynamic = 'force-dynamic';

export function POST(request: Request): Promise<Response> {
  return answerAgentAsk(request);
}
