import type { Settings } from '@/types/db'

/**
 * Guardrails for public / destructive / spend actions (master prompt §9,
 * Constitution §8). Pure decision functions — enforced server-side wherever a
 * risky action is taken (publishing, agent tool calls). No action bypasses these.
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
    return { status: 'blocked', reason: `تعدّى الحد اليومي للنشر (${settings.daily_post_limit}).` }
  }
  if (settings.require_publish_confirmation) {
    return { status: 'needs_confirmation', reason: 'النشر يتطلب تأكيدًا يدويًا قبل التنفيذ.' }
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
