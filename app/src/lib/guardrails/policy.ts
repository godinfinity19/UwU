import type { Settings } from '@/types/db'

/**
 * Guardrails for public / destructive / spend actions (master prompt §9,
 * Constitution §8). Pure decision functions, enforced server-side.
 *
 * ⚠️ History worth keeping: this file spent several phases claiming "no action
 * bypasses these" while `evaluatePublishGuard` had **no call site at all** — so
 * `daily_post_limit` and `require_publish_confirmation` were settings the owner
 * could change that changed nothing. `publishClipToTargets` now calls it before
 * anything leaves the building. If you add another publish path, call it there
 * too; a client-side copy of the verdict (the publish sheet computes one to grey
 * out rows) is a hint, never the guard.
 *
 * `GUARDED_AGENT_TOOLS` below is still aspirational — the agent tool layer does
 * not exist yet, so nothing routes through `isGuardedAgentTool`.
 */

export type GuardDecision =
  | { status: 'allow' }
  | { status: 'needs_confirmation'; reason: string }
  | { status: 'blocked'; reason: string }

type PublishSettings = Pick<Settings, 'require_publish_confirmation' | 'daily_post_limit'>

/** Decide whether a publish action may proceed now, wait for confirmation, or is blocked. */
export function evaluatePublishGuard(
  settings: PublishSettings,
  postsPublishedToday: number,
): GuardDecision {
  if (settings.daily_post_limit > 0 && postsPublishedToday >= settings.daily_post_limit) {
    return { status: 'blocked', reason: `Daily publishing limit exceeded (${settings.daily_post_limit}).` }
  }
  if (settings.require_publish_confirmation) {
    return { status: 'needs_confirmation', reason: 'Publishing requires manual confirmation before execution.' }
  }
  return { status: 'allow' }
}

/** Agent write tools that must always be gated behind confirmation/audit. */
export const GUARDED_AGENT_TOOLS = [
  'publish_now',
  'schedule_post',
  'update_settings',
] as const

export type GuardedAgentTool = (typeof GUARDED_AGENT_TOOLS)[number]

export function isGuardedAgentTool(tool: string): tool is GuardedAgentTool {
  return (GUARDED_AGENT_TOOLS as readonly string[]).includes(tool)
}
