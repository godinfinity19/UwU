/**
 * ⚠️ DEMO DATA / DEMO LOGIC — NOT the application's data layer.
 *
 * This file arrived with the transplanted design system. It exists so the landing
 * page's hero can render a miniature dashboard with live-looking numbers, and so
 * the shell components have something to bind to. Every number it produces is
 * invented.
 *
 * The REAL data layer is Supabase, reached from Server Components and Server
 * Actions via app/src/lib/data/* and app/src/lib/supabase/*. If you are looking
 * for clips, posts, sources or settings, this is not it.
 *
 * Never import this from a dashboard route.
 */
/**
 * ── The capability registry ──────────────────────────────────────────────────
 *
 * One file declares, for every feature the product *appears* to offer, whether
 * it is actually wired. The UI reads this instead of assuming.
 *
 * Why this exists: a settings page that writes a value nobody reads is not a
 * bug in a component — it is a lie the interface tells, and no amount of code
 * review catches it because each half looks correct on its own. Declaring the
 * seam in one place makes "looks implemented but isn't" *impossible to render*:
 * a control bound to a `planned` capability comes back disabled with its reason
 * attached, or does not come back at all.
 *
 * This is the same move as `derive.ts` — one place, enforced by the type
 * system, rather than a comment in a spec that drifts.
 *
 * Rules:
 *   · `live`    — implemented end to end. The control acts.
 *   · `partial` — implemented for some inputs. The control acts, and the gaps
 *                 are named at the point of use (never hidden).
 *   · `planned` — not wired. The control renders disabled with `note`, or the
 *                 whole surface renders as a stated absence. It never pretends.
 *
 * `note` is user-facing copy. Write it for the owner, not for the developer.
 */

export type CapabilityState = 'live' | 'partial' | 'planned';

export type Capability = {
  readonly state: CapabilityState;
  /** shown verbatim wherever the capability gates a control */
  readonly note: string;
  /** where the missing half lives — developer-facing, never rendered */
  readonly seam?: string;
};

/* Keys are dotted paths: <area>.<feature>[.<qualifier>]. Keep them sorted. */
const REGISTRY = {
  // ── analytics ──────────────────────────────────────────────────────────────
  'analytics.facebook': {
    state: 'partial',
    note: 'فيسبوك بيرجّع تفاعل وتعليقات بس — المشاهدات ومعدل التفاعل مش متاحين من الـAPI.',
    seam: 'Meta Graph v25 — views is null on Reels insights for this permission set',
  },
  'analytics.instagram': {
    state: 'planned',
    note: 'تحليلات إنستجرام لسه مش موصّلة.',
  },
  'analytics.snapchat': {
    state: 'planned',
    note: 'تحليلات سناب شات لسه مش موصّلة.',
  },
  'analytics.tiktok': {
    state: 'planned',
    note: 'تحليلات تيك توك لسه مش موصّلة.',
  },
  'analytics.youtube': { state: 'live', note: '' },

  // ── the assistant ──────────────────────────────────────────────────────────
  'assistant.chat': {
    state: 'planned',
    note: 'المساعد الذكي في المرحلة ٤. الواجهة جاهزة والأدوات محدّدة، لكن مفيش نموذج موصّل لسه.',
    seam: 'agent_chats / agent_actions exist; no runtime',
  },

  // ── clip production ────────────────────────────────────────────────────────
  'clip.overlap.check': {
    state: 'planned',
    note: 'مفيش فحص تلقائي لتداخل اللحظات — الطلب بيتبعت للنموذج والنتيجة مش بتتأكد.',
    seam: 'no interval-intersection assertion after Gemini returns',
  },
  'clip.status.failed': {
    state: 'planned',
    note: 'حالة «فشل» موجودة في السكيما لكن مفيش كود بيكتبها — المقطع بيرجع لمسوّدة بدلها.',
  },
  'clip.window.enforced': {
    state: 'partial',
    note: 'مدة ٩٥–١٢٠ ثانية مطلوبة في البرومبت بس مش مفروضة بعد الرد.',
    seam: 'prompt-level only — add a zod refine on the parsed moment list',
  },

  // ── connections ────────────────────────────────────────────────────────────
  'connections.disconnect': {
    state: 'partial',
    note: 'الفصل بيمسح بيانات التطبيق بس وبيسيب التوكن — المنصة بتفضل موصولة فعليًا.',
    seam: 'only facebook clears the encrypted token row',
  },
  'connections.oauth': { state: 'live', note: '' },

  // ── the calendar ───────────────────────────────────────────────────────────
  'calendar.dragReschedule': { state: 'live', note: '' },
  'calendar.suggestBestTime': { state: 'live', note: '' },

  // ── AI providers ───────────────────────────────────────────────────────────
  'provider.gemini': { state: 'live', note: '' },
  'provider.nim': {
    state: 'planned',
    note: 'nim مذكور في الإعدادات بس مفيش تنفيذ — Gemini هو المزوّد الفعلي دائمًا.',
  },
  'provider.ollama': {
    state: 'planned',
    note: 'ollama مذكور في الإعدادات بس مفيش تنفيذ — Gemini هو المزوّد الفعلي دائمًا.',
  },

  // ── publishing ─────────────────────────────────────────────────────────────
  'publish.deleteOnPlatform.facebook': { state: 'live', note: '' },
  'publish.deleteOnPlatform.instagram': {
    state: 'planned',
    note: 'الحذف من إنستجرام مش منفّذ — المنشور بيفضل موجود على المنصة.',
  },
  'publish.deleteOnPlatform.snapchat': {
    state: 'planned',
    note: 'الحذف من سناب شات مش منفّذ — المنشور بيفضل موجود على المنصة.',
  },
  'publish.deleteOnPlatform.tiktok': {
    state: 'planned',
    note: 'الحذف من تيك توك مش منفّذ — المسوّدة بتفضل في الـinbox.',
  },
  'publish.deleteOnPlatform.youtube': {
    state: 'planned',
    note: 'الحذف من يوتيوب مش منفّذ — الفيديو بيفضل موجود (خاص) على القناة.',
  },
  'publish.schedule': { state: 'live', note: '' },

  // ── settings ───────────────────────────────────────────────────────────────
  'settings.aiProvider': {
    state: 'planned',
    note: 'الاختيار بيتحفظ بس مبيغيّرش المزوّد — Gemini مثبّت.',
    seam: 'settings.ai_primary_provider is written, never read',
  },
  'settings.automationAuto': {
    state: 'planned',
    note: 'مستوى «تلقائي بالكامل» مش منفّذ — كل نشر لسه بيعدّي على مراجعة بشرية.',
    seam: 'automation_level is written, never read',
  },
  'settings.dailyLimit': {
    state: 'planned',
    note: 'الحد اليومي بيتحفظ بس محدش بيفرضه — `evaluatePublishGuard()` مكتوبة ومحدش بينديها.',
    seam: 'evaluatePublishGuard() has no call site',
  },
  'settings.defaultPlatforms': {
    state: 'planned',
    note: 'الاختيار بيتحفظ بس نافذة النشر مبتفتحش عليه.',
  },
  'settings.publishConfirmation': {
    state: 'planned',
    note: 'الإعداد بيتحفظ بس مفيش خطوة تأكيد بتظهر فعلًا.',
  },
  'settings.timezone': {
    state: 'partial',
    note: 'المنطقة الزمنية بتتحكم في العرض بس، مش في لحظة الإطلاق.',
  },

  // ── source intake ──────────────────────────────────────────────────────────
  'source.dedupeBeforeDownload': {
    state: 'partial',
    note: 'فحص التكرار بيحصل بعد التنزيل — زر «آخر فيديو» ممكن ينزّل نفس الملف تاني.',
    seam: 'unique index catches it post-download, not pre',
  },
  'source.verticalGuard': {
    state: 'partial',
    note: 'المصدر الرأسي بيتمنع، لكن لو المقاسات ناقصة أو الفيديو مربّع بيعدّي.',
  },

  // ── the team ───────────────────────────────────────────────────────────────
  'team.invite': {
    state: 'planned',
    note: 'الدعوات لسه مش موصّلة — الأدوار بتتظبط من قاعدة البيانات.',
  },
  'team.roles': { state: 'live', note: '' },
} as const satisfies Record<string, Capability>;

export type CapabilityKey = keyof typeof REGISTRY;

/**
 * Typed lookups, so nothing has to build a key from a string.
 *
 * `capability(\`analytics.${platform}\` as CapabilityKey)` compiles and returns
 * `undefined` at runtime the moment a key is renamed — the cast is the bug. A
 * declared map with `satisfies` turns exactly that into a compile error, and
 * makes a missing platform impossible to forget.
 */
export const ANALYTICS_CAPABILITY = {
  youtube: 'analytics.youtube',
  tiktok: 'analytics.tiktok',
  facebook: 'analytics.facebook',
  instagram: 'analytics.instagram',
  snapchat: 'analytics.snapchat',
} as const satisfies Record<string, CapabilityKey>;

export const DELETE_CAPABILITY = {
  youtube: 'publish.deleteOnPlatform.youtube',
  tiktok: 'publish.deleteOnPlatform.tiktok',
  facebook: 'publish.deleteOnPlatform.facebook',
  instagram: 'publish.deleteOnPlatform.instagram',
  snapchat: 'publish.deleteOnPlatform.snapchat',
} as const satisfies Record<string, CapabilityKey>;

export function capability(key: CapabilityKey): Capability {
  return REGISTRY[key];
}

export function isLive(key: CapabilityKey): boolean {
  return REGISTRY[key].state === 'live';
}

/** true when the control may act at all (live or partial) */
export function canAct(key: CapabilityKey): boolean {
  return REGISTRY[key].state !== 'planned';
}

/** the reason text, or null when there is nothing to disclose */
export function reasonFor(key: CapabilityKey): string | null {
  const c = REGISTRY[key];
  return c.state === 'live' ? null : c.note;
}

/** every declared gap, for /help and /settings to render honestly */
export function gaps(): { key: CapabilityKey; cap: Capability }[] {
  return (Object.keys(REGISTRY) as CapabilityKey[])
    .map((key) => ({ key, cap: REGISTRY[key] }))
    .filter(({ cap }) => cap.state !== 'live')
    .sort((a, b) => (a.cap.state === b.cap.state ? a.key.localeCompare(b.key) : a.cap.state === 'planned' ? -1 : 1));
}

export function tally(): Record<CapabilityState, number> {
  const out: Record<CapabilityState, number> = { live: 0, partial: 0, planned: 0 };
  for (const key of Object.keys(REGISTRY) as CapabilityKey[]) out[REGISTRY[key].state] += 1;
  return out;
}
