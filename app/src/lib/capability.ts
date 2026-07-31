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
    note: 'فيسبوك يعيد التفاعل والتعليقات فقط — المشاهدات ومعدل التفاعل غير متاحة من الـAPI.',
    seam: 'Meta Graph v25 — views is null on Reels insights for this permission set',
  },
  'analytics.instagram': {
    state: 'planned',
    note: 'تحليلات إنستجرام غير موصولة بعد.',
  },
  'analytics.snapchat': {
    state: 'planned',
    note: 'تحليلات سناب شات غير موصولة بعد.',
  },
  'analytics.tiktok': {
    state: 'planned',
    note: 'تحليلات تيك توك غير موصولة بعد.',
  },
  'analytics.youtube': { state: 'live', note: '' },

  // ── the assistant ──────────────────────────────────────────────────────────
  'assistant.chat': {
    state: 'planned',
    note: 'الواجهة جاهزة والأدوات محدّدة، غير أنه لا يوجد نموذج موصول بعد.',
    seam: 'agent_chats / agent_actions exist; no runtime',
  },

  // ── clip production ────────────────────────────────────────────────────────
  'clip.overlap.check': {
    state: 'planned',
    note: 'لا يوجد فحص تلقائي لتداخل اللحظات — يُرسَل الطلب إلى النموذج ولا يُتحقق من النتيجة.',
    seam: 'no interval-intersection assertion after Gemini returns',
  },
  'clip.status.failed': {
    state: 'planned',
    note: 'حالة «فشل» موجودة في السكيما لكن لا يوجد كود يكتبها — يعود المقطع إلى مسوّدة بدلًا منها.',
  },
  'clip.window.enforced': {
    state: 'partial',
    note: 'مدة ٩٥–١٢٠ ثانية مطلوبة في البرومبت فقط، وغير مفروضة بعد الرد.',
    seam: 'prompt-level only — add a zod refine on the parsed moment list',
  },

  // ── connections ────────────────────────────────────────────────────────────
  'connections.disconnect': {
    state: 'partial',
    note: 'الفصل يمسح بيانات التطبيق فقط ويترك التوكن — تظل المنصة موصولة فعليًا.',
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
    note: 'nim مذكور في الإعدادات دون تنفيذ — Gemini هو المزوّد الفعلي دائمًا.',
  },
  'provider.ollama': {
    state: 'planned',
    note: 'ollama مذكور في الإعدادات دون تنفيذ — Gemini هو المزوّد الفعلي دائمًا.',
  },

  // ── publishing ─────────────────────────────────────────────────────────────
  'publish.deleteOnPlatform.facebook': { state: 'live', note: '' },
  'publish.deleteOnPlatform.instagram': {
    state: 'planned',
    note: 'الحذف من إنستجرام غير منفّذ — يظل المنشور موجودًا على المنصة.',
  },
  'publish.deleteOnPlatform.snapchat': {
    state: 'planned',
    note: 'الحذف من سناب شات غير منفّذ — يظل المنشور موجودًا على المنصة.',
  },
  'publish.deleteOnPlatform.tiktok': {
    state: 'planned',
    note: 'الحذف من تيك توك غير منفّذ — تظل المسوّدة في الـinbox.',
  },
  'publish.deleteOnPlatform.youtube': {
    state: 'planned',
    note: 'الحذف من يوتيوب غير منفّذ — يظل الفيديو موجودًا (خاصًا) على القناة.',
  },
  'publish.schedule': { state: 'live', note: '' },

  // ── settings ───────────────────────────────────────────────────────────────
  'settings.aiProvider': {
    state: 'planned',
    note: 'يُحفظ الاختيار لكنه لا يغيّر المزوّد — Gemini مثبّت.',
    seam: 'settings.ai_primary_provider is written, never read',
  },
  'settings.automationAuto': {
    state: 'planned',
    note: 'مستوى «تلقائي بالكامل» غير منفّذ — كل نشر يمر على مراجعة بشرية.',
    seam: 'automation_level is written, never read',
  },
  'settings.dailyLimit': {
    state: 'planned',
    note: 'يُحفظ الحد اليومي لكن لا أحد يفرضه — `evaluatePublishGuard()` مكتوبة ولا يستدعيها أحد.',
    seam: 'evaluatePublishGuard() has no call site',
  },
  'settings.defaultPlatforms': {
    state: 'planned',
    note: 'يُحفظ الاختيار لكن نافذة النشر لا تفتح عليه.',
  },
  'settings.publishConfirmation': {
    state: 'planned',
    note: 'يُحفظ الإعداد لكن لا تظهر خطوة تأكيد فعليًا.',
  },
  'settings.timezone': {
    state: 'partial',
    note: 'المنطقة الزمنية تتحكم في العرض فقط، لا في لحظة الإطلاق.',
  },

  // ── source intake ──────────────────────────────────────────────────────────
  'source.dedupeBeforeDownload': {
    state: 'partial',
    note: 'فحص التكرار يجري بعد التنزيل — قد يُنزّل زر «آخر فيديو» الملف نفسه مرة أخرى.',
    seam: 'unique index catches it post-download, not pre',
  },
  'source.verticalGuard': {
    state: 'partial',
    note: 'يُمنع المصدر الرأسي، لكن إذا كانت المقاسات ناقصة أو الفيديو مربّعًا فإنه يمر.',
  },

  // ── the team ───────────────────────────────────────────────────────────────
  'team.invite': {
    state: 'planned',
    note: 'الدعوات غير موصولة بعد — تُضبط الأدوار من قاعدة البيانات.',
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
