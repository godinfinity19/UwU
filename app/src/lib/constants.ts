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
  youtube: 'يوتيوب شورتس',
  tiktok: 'تيك توك',
  facebook: 'فيسبوك ريلز',
  snapchat: 'سناب شات سبوت لايت',
  instagram: 'إنستجرام ريلز',
}

export const AUTOMATION_LEVEL_LABELS: Record<AutomationLevel, string> = {
  manual: 'يدوي — أنا أنفّذ كل خطوة',
  review: 'مراجعة — النظام يقترح وأنا أوافق',
  auto: 'آلي — النظام ينفّذ تلقائيًا (مع الحواجز)',
}

export const AI_PROVIDER_LABELS: Record<AiProvider, string> = {
  nim: 'NVIDIA NIM',
  ollama: 'Ollama (محلي)',
  gemini: 'Gemini (احتياطي)',
}

export const DEVICE_LABELS: Record<Device, string> = {
  phone: 'موبايل',
  computer: 'كمبيوتر',
  both: 'الاثنين',
}

export const IDEA_STATUS_LABELS: Record<IdeaStatus, string> = {
  new: 'جديدة',
  active: 'نشطة',
  paused: 'متوقفة',
  archived: 'مؤرشفة',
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
