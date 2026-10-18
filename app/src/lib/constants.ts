import type {
  AiProvider,
  AutomationLevel,
  Device,
  IdeaStatus,
  Platform,
} from '@/types/db'

/** Arabic display labels for enums. Code stays English (Constitution / UI is RTL). */

export const PLATFORMS: Platform[] = ['youtube', 'tiktok', 'facebook', 'snapchat', 'instagram']

export const PLATFORM_LABELS: Record<Platform, string> = {
  youtube: 'YouTube Shorts',
  tiktok: 'TikTok',
  facebook: 'Facebook Reels',
  snapchat: 'Snapchat Spotlight',
  instagram: 'Instagram Reels',
}

export const AUTOMATION_LEVEL_LABELS: Record<AutomationLevel, string> = {
  manual: 'Manual — I run every step',
  review: 'Review — System suggests and I approve',
  auto: 'Autonomous — System executes automatically (with guardrails)',
}

export const AI_PROVIDER_LABELS: Record<AiProvider, string> = {
  nim: 'NVIDIA NIM',
  ollama: 'Ollama (Local)',
  gemini: 'Gemini (Fallback)',
}

export const DEVICE_LABELS: Record<Device, string> = {
  phone: 'Phone',
  computer: 'Computer',
  both: 'Both',
}

export const IDEA_STATUS_LABELS: Record<IdeaStatus, string> = {
  new: 'New',
  active: 'Active',
  paused: 'Paused',
  archived: 'Archived',
}

export const IDEA_STATUS_TONE: Record<IdeaStatus, 'brand' | 'success' | 'warning' | 'muted'> = {
  new: 'brand',
  active: 'success',
  paused: 'warning',
  archived: 'muted',
}

export const TIMEZONES = [
  'Africa/Cairo',
  'Asia/Riyadh',
  'Asia/Dubai',
  'Europe/London',
  'UTC',
]
