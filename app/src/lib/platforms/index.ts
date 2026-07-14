// Public API of the platforms feature (Constitution §2 — feature barrels).
export { PLATFORM_ORDER, PLATFORM_REGISTRY } from './registry'
export { getPlatformStatuses } from './status'
export { getPlatformInsights } from './insights'
export { computeBestTimes } from './insights/best-time'
export type {
  BestTimeSlot,
  ConnectionState,
  CredentialField,
  InsightsAdapter,
  PlatformId,
  PlatformInsights,
  PlatformMeta,
  PlatformStatus,
  PostInsight,
} from './types'
