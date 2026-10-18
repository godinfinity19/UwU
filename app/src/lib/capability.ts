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
    note: 'Facebook returns engagement and comments only — views and engagement rate are unavailable from the API.',
    seam: 'Meta Graph v25 — views is null on Reels insights for this permission set',
  },
  'analytics.instagram': {
    state: 'planned',
    note: 'Instagram analytics are not connected yet.',
  },
  'analytics.snapchat': {
    state: 'planned',
    note: 'Snapchat analytics are not connected yet.',
  },
  'analytics.tiktok': {
    state: 'planned',
    note: 'TikTok analytics are not connected yet.',
  },
  'analytics.youtube': { state: 'live', note: '' },

  // ── the assistant ──────────────────────────────────────────────────────────
  'assistant.chat': {
    state: 'planned',
    note: 'The interface is ready and tools are defined, but no model runtime is connected yet.',
    seam: 'agent_chats / agent_actions exist; no runtime',
  },

  // ── clip production ────────────────────────────────────────────────────────
  'clip.overlap.check': {
    state: 'planned',
    note: 'No automatic moment-overlap check — the request is sent to the model without validating the returned intervals.',
    seam: 'no interval-intersection assertion after Gemini returns',
  },
  'clip.status.failed': {
    state: 'planned',
    note: 'The "failed" status exists in the schema, but no code writes it — clips fall back to draft instead.',
  },
  'clip.window.enforced': {
    state: 'partial',
    note: 'The 95–120s duration window is requested in the prompt only and not enforced after the response.',
    seam: 'prompt-level only — add a zod refine on the parsed moment list',
  },

  // ── connections ────────────────────────────────────────────────────────────
  'connections.disconnect': {
    state: 'partial',
    note: 'Disconnecting clears app metadata only and leaves the token — the platform remains connected.',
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
    note: 'NIM is listed in settings without an implementation — Gemini is always the active provider.',
  },
  'provider.ollama': {
    state: 'planned',
    note: 'Ollama is listed in settings without an implementation — Gemini is always the active provider.',
  },

  // ── publishing ─────────────────────────────────────────────────────────────
  'publish.deleteOnPlatform.facebook': { state: 'live', note: '' },
  'publish.deleteOnPlatform.instagram': {
    state: 'planned',
    note: 'Deleting from Instagram is not implemented — the post remains on the platform.',
  },
  'publish.deleteOnPlatform.snapchat': {
    state: 'planned',
    note: 'Deleting from Snapchat is not implemented — the post remains on the platform.',
  },
  'publish.deleteOnPlatform.tiktok': {
    state: 'planned',
    note: 'Deleting from TikTok is not implemented — the draft remains in the inbox.',
  },
  'publish.deleteOnPlatform.youtube': {
    state: 'planned',
    note: 'Deleting from YouTube is not implemented — the video remains (private) on the channel.',
  },
  'publish.schedule': { state: 'live', note: '' },

  // ── settings ───────────────────────────────────────────────────────────────
  'settings.aiProvider': {
    state: 'planned',
    note: 'The selection is saved but does not change the provider — Gemini is pinned.',
    seam: 'settings.ai_primary_provider is written, never read',
  },
  'settings.automationAuto': {
    state: 'planned',
    note: 'The "Fully automatic" level is not implemented — every publish goes through human review.',
    seam: 'automation_level is written, never read',
  },
  'settings.dailyLimit': {
    state: 'live',
    note: 'Enforced on the server — publishing is rejected once the limit is reached. A value of 0 means "no limit".',
  },
  'settings.defaultPlatforms': {
    state: 'planned',
    note: 'The selection is saved, but the publish sheet does not preselect it on open.',
  },
  'settings.publishConfirmation': {
    state: 'partial',
    note: 'Enforced on the server: any non-human call is rejected when enabled. No extra confirmation modal is shown to humans — the publish sheet itself is the confirmation.',
  },
  'settings.timezone': {
    state: 'partial',
    note: 'Timezone controls display only, not the scheduled execution time.',
  },

  // ── source intake ──────────────────────────────────────────────────────────
  'source.dedupeBeforeDownload': {
    state: 'partial',
    note: 'Deduplication runs after download — the "Latest video" button may download the same file again.',
    seam: 'unique index catches it post-download, not pre',
  },
  'source.verticalGuard': {
    state: 'partial',
    note: 'Vertical sources are blocked, but if dimensions are missing or the video is square, it passes through.',
  },

  // ── the team ───────────────────────────────────────────────────────────────
  'team.invite': {
    state: 'planned',
    note: 'Email delivery for invitations is not connected yet — roles are managed via the database or manual invite links.',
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
