'use client';

import type { ReactElement, ReactNode } from 'react';

import type { CapabilityKey } from '@/lib/capability';
import { cn } from '@/lib/cn';
import type { Tool } from '@/lib/types';
import { LinkCard } from '@/components/ui/Card';
import { Icon, type IconName } from '@/components/ui/Icon';
import { StatusPill, type Tone } from '@/components/ui/Pill';

/**
 * The integration layer of the tools catalogue.
 *
 * `tools` is a research table — name, purpose, price band, alternatives — and it
 * carries **no column** saying whether this product can talk to the thing. That
 * absence is the whole reason the page used to read as a shop: with nothing else
 * to lead on, the price became the loudest fact about every row.
 *
 * The missing fact lives here instead, in code, keyed on the catalogue's own
 * `name`, and it is stated as what it is — a hand-maintained classification, not
 * a reading from the database. A name that is not in the map falls to
 * `reference`, which claims nothing, so a workspace whose rows differ from the
 * seed degrades to "no connection is known" rather than to a wrong claim.
 *
 * Two entries are not judgement calls at all: the AI providers carry a
 * `capabilityId`, so what the page says about them comes from the capability
 * registry — the same source that tells the settings page Gemini is the only
 * provider actually wired.
 */

export type IntegrationKind = 'wired' | 'connectable' | 'reference';

export type Integration = {
  kind: IntegrationKind;
  /** what this product does with it today, or what could be built through n8n */
  role: string;
  /** a real route in this app where the wiring is managed */
  href?: string;
  hrefLabel?: string;
  /** set when the app already tracks how finished that wiring is */
  capabilityId?: CapabilityKey;
};

const INTEGRATIONS: Record<string, Integration> = {
  /* ── already part of this system ──────────────────────────────────────── */
  n8n: {
    kind: 'wired',
    role: 'The automation engine driving the pipeline: fetching video, clipping, captioning, and publishing. Any new external tool integration runs through here.',
    href: '/connections',
    hrefLabel: 'Manage n8n connection',
  },
  Supabase: {
    kind: 'wired',
    role: 'The database, authentication, and storage layer backing the application. Every row in this dashboard comes from it.',
  },
  'Cloudflare R2': {
    kind: 'wired',
    role: 'Object storage for video clips and thumbnails. Presigned URLs are minted server-side for short-lived browser access.',
  },
  'yt-dlp': {
    kind: 'wired',
    role: 'Downloads the source video and subtitle tracks inside the media worker before clipping begins.',
  },
  FFmpeg: {
    kind: 'wired',
    role: 'Cuts moments and reframes them into 1080×1920 vertical video inside the media worker.',
  },
  'Google Gemini': {
    kind: 'wired',
    role: 'The AI provider that selects moments and writes captions during every pipeline run.',
    href: '/settings',
    hrefLabel: 'AI settings',
    capabilityId: 'provider.gemini',
  },
  Docker: {
    kind: 'wired',
    role: 'Runs system services — the web app, n8n, and media worker — in isolated containers on the host server.',
  },
  'Cloudflare (DNS/CDN)': {
    kind: 'wired',
    role: 'Manages the dashboard domain and edge protection layer.',
  },

  /* ── reachable from n8n, but nothing is pre-built ─────────────────────── */
  'NVIDIA NIM': {
    kind: 'connectable',
    role: 'OpenAI-compatible API that can be called from an n8n HTTP node as an alternative provider for moment selection.',
    href: '/settings',
    hrefLabel: 'AI settings',
    capabilityId: 'provider.nim',
  },
  Ollama: {
    kind: 'connectable',
    role: 'Local HTTP model server suitable for lightweight tasks like hashtag generation without external API costs.',
    href: '/settings',
    hrefLabel: 'AI settings',
    capabilityId: 'provider.ollama',
  },
  Whisper: {
    kind: 'connectable',
    role: 'Can be run inside the media worker for speech-to-text transcription when the source platform provides no captions.',
  },
  'OpenAI GPT-4o': {
    kind: 'connectable',
    role: 'General-purpose LLM API — callable via an n8n HTTP node for sharper captions or source summarization.',
  },
  'Anthropic Claude': {
    kind: 'connectable',
    role: 'General-purpose LLM API — well suited for long-form writing and transcript analysis via an n8n HTTP node.',
  },
  ElevenLabs: {
    kind: 'connectable',
    role: 'Voiceover generation API that can be inserted as a post-clipping workflow step.',
  },
  PlayHT: {
    kind: 'connectable',
    role: 'Text-to-speech API serving as an alternative for voiceover generation.',
  },
  'Opus Clip': {
    kind: 'connectable',
    role: 'Provides a clipping API that can replace the local moment-selection step.',
  },
  'Vizard.ai': {
    kind: 'connectable',
    role: 'API that turns long-form video into short clips, usable as a full replacement for the local clipping step.',
  },
  Klap: {
    kind: 'connectable',
    role: 'API that generates short clips directly from a YouTube URL.',
  },
  Descript: {
    kind: 'connectable',
    role: 'Text-based video editing API useful for removing filler words before clipping.',
  },
  Kapwing: {
    kind: 'connectable',
    role: 'Cloud editing and subtitling API without running local media processing.',
  },
  Canva: {
    kind: 'connectable',
    role: 'Connect API for generating thumbnails from a single template instead of manual design.',
  },
  Buffer: {
    kind: 'connectable',
    role: 'Scheduling API — an external alternative to the built-in publishing schedule.',
  },
  Publer: {
    kind: 'connectable',
    role: 'Multi-platform scheduling and publishing API driven from a single request.',
  },
  Metricool: {
    kind: 'connectable',
    role: 'Scheduling and analytics API useful for aggregating cross-platform metrics in one place.',
  },
};

const REFERENCE: Integration = {
  kind: 'reference',
  role: 'Listed for build-vs-buy comparison. No pre-built integration is wired in this system.',
};

export function integrationOf(tool: Pick<Tool, 'name'>): Integration {
  return INTEGRATIONS[tool.name] ?? REFERENCE;
}

export const KINDS: IntegrationKind[] = ['wired', 'connectable', 'reference'];

export const KIND_LABEL: Record<IntegrationKind, string> = {
  wired: 'Built-in',
  connectable: 'Connectable',
  reference: 'Reference',
};

/** the one-line justification the strip and the filter both need */
export const KIND_SUB: Record<IntegrationKind, string> = {
  wired: 'Actively running in the pipeline',
  connectable: 'Callable via HTTP from n8n',
  reference: 'For comparison, no active link',
};

const KIND_TONE: Record<IntegrationKind, Tone> = {
  wired: 'ok',
  connectable: 'info',
  reference: 'muted',
};

const KIND_ICON: Record<IntegrationKind, IconName> = {
  wired: 'link',
  connectable: 'zap',
  reference: 'library',
};

export function IntegrationBadge({ kind }: { kind: IntegrationKind }): ReactElement {
  return (
    <StatusPill tone={KIND_TONE[kind]} icon={KIND_ICON[kind]}>
      {KIND_LABEL[kind]}
    </StatusPill>
  );
}

/**
 * The catalogue's `category` already answers "what is this for" — what it does
 * not carry is an order, and sorting the groups by whatever the query returned
 * makes the page read as an index instead of a pipeline. Categories the seed
 * never had fall to the end in arrival order.
 */
const CATEGORY_ORDER = [
  'Download & Processing',
  'Artificial Intelligence',
  'Clip Selection',
  'Captions',
  'Video Editing',
  'Audio',
  'Design',
  'Automation',
  'Scheduling & Analytics',
  'Analytics',
  'Infrastructure',
  'Security',
];

export function categoryRank(category: string): number {
  const at = CATEGORY_ORDER.indexOf(category);
  return at === -1 ? CATEGORY_ORDER.length : at;
}

/**
 * A price is a **band with a unit**, never a single number — a tool that is
 * "0–18 monthly" is neither free nor an $18 tool, and collapsing it to either is
 * how budgets get built on fiction. It is a planning figure only: nothing in
 * this product buys, activates or meters a tool.
 */
export function priceRange(tool: Tool, money0: (usd: number) => string, freeLabel: string): string {
  if (tool.priceMinUsd === 0 && tool.priceMaxUsd === 0) return freeLabel;
  if (tool.priceMinUsd === tool.priceMaxUsd) return `${money0(tool.priceMinUsd)} ${tool.unit}`;
  return `${money0(tool.priceMinUsd)} – ${money0(tool.priceMaxUsd)} ${tool.unit}`;
}

/**
 * One tile in the catalogue.
 *
 * The order of the four lines is the argument of the whole page: what it is,
 * what it does for you, what could be built with it, and only then — in the
 * quietest type on the card — what it would cost to plan for.
 */
export function ToolTile({ tool, price }: { tool: Tool; price: string }): ReactElement {
  const integration = integrationOf(tool);
  const build = integration.kind === 'reference' ? tool.whenNeeded || integration.role : integration.role;

  return (
    <LinkCard href={`/tools/${tool.id}`} label={tool.name} className="gap-2">
      <span className="flex items-start justify-between gap-2">
        <span className="min-w-0 truncate text-card font-semibold">{tool.name}</span>
        <IntegrationBadge kind={integration.kind} />
      </span>

      {tool.purpose ? (
        <span className="line-clamp-2 text-xs leading-relaxed text-ink-600">{tool.purpose}</span>
      ) : null}

      {build ? <span className="line-clamp-2 text-xs leading-relaxed text-ink-500">{build}</span> : null}

      <span className="mt-auto flex items-baseline justify-between gap-2 pt-2">
        <span className="font-mono text-mono-sm text-ink-500 tabular-nums">Ref. price · {price}</span>
        {tool.alternatives.length > 0 ? (
          <span className="shrink-0 font-mono text-mono-sm text-ink-500">
            {tool.alternatives.length} {tool.alternatives.length === 1 ? 'alternative' : 'alternatives'}
          </span>
        ) : null}
      </span>
    </LinkCard>
  );
}

/**
 * One cell of a head strip — the eyebrow/stat ladder the overview uses.
 *
 * The design source imported this from a shared `Bits` module this repo
 * deliberately never landed, so it lives beside the pages that use it. `tight`
 * exists because a money string in EGP is three times the width of one in USD,
 * and a truncated price is worse than a smaller one.
 */
export function Stat({
  k,
  v,
  d,
  tone,
  tight = false,
}: {
  k: string;
  v: ReactNode;
  d?: string;
  tone?: 'ok' | 'warn';
  tight?: boolean;
}): ReactElement {
  return (
    <div className="min-w-0">
      <dt className="eyebrow">{k}</dt>
      <dd>
        <p
          className={cn(
            'mt-2 truncate font-bold tabular-nums',
            tight ? 'text-sub' : 'text-stat',
            tone === 'ok' ? 'text-success-ink' : tone === 'warn' ? 'text-warning-ink' : 'text-ink-900',
          )}
        >
          {v}
        </p>
        {d ? <p className="mt-1 truncate text-xs text-ink-500">{d}</p> : null}
      </dd>
    </div>
  );
}

/** the small "why this claim is here" line the integration cards repeat */
export function Provenance({ children }: { children: ReactNode }): ReactElement {
  return (
    <p className="flex items-start gap-2 text-xs leading-relaxed text-ink-500">
      <Icon name="info" size={13} className="mt-[2px] shrink-0" />
      <span>{children}</span>
    </p>
  );
}
