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
    role: 'محرّك الأتمتة الذي يشغّل خط الإنتاج: جلب الفيديو، ثم القص، ثم كتابة الوصف، ثم النشر. وأي وصل جديد بأداة خارجية يمر من هنا.',
    href: '/connections',
    hrefLabel: 'إدارة وصل n8n',
  },
  Supabase: {
    kind: 'wired',
    role: 'قاعدة البيانات والمصادقة والتخزين التي يقوم عليها التطبيق. كل صف في هذه اللوحة يأتي منها.',
  },
  'Cloudflare R2': {
    kind: 'wired',
    role: 'مخزن المقاطع والصور المصغّرة. الروابط تُوقَّع من الخادم لمدة قصيرة قبل أن يفتحها المتصفح.',
  },
  'yt-dlp': {
    kind: 'wired',
    role: 'ينزّل الفيديو الأصلي ونص الترجمة داخل خادم الوسائط قبل أن تبدأ خطوة القص.',
  },
  FFmpeg: {
    kind: 'wired',
    role: 'يقص اللحظات ويحوّلها إلى إطار رأسي ١٠٨٠×١٩٢٠ داخل خادم الوسائط.',
  },
  'Google Gemini (مجاني)': {
    kind: 'wired',
    role: 'المزوّد الذي يختار اللحظات ويكتب الوصف فعليًا في كل تشغيلة.',
    href: '/settings',
    hrefLabel: 'إعدادات الذكاء الاصطناعي',
    capabilityId: 'provider.gemini',
  },
  Docker: {
    kind: 'wired',
    role: 'يشغّل خدمات النظام — التطبيق و n8n وخادم الوسائط — في حاويات معزولة على الخادم نفسه.',
  },
  'Cloudflare (DNS/CDN)': {
    kind: 'wired',
    role: 'يدير دومين لوحة التحكم وطبقة الحماية أمامها.',
  },

  /* ── reachable from n8n, but nothing is pre-built ─────────────────────── */
  'NVIDIA NIM': {
    kind: 'connectable',
    role: 'واجهة متوافقة مع OpenAI، فيمكن استدعاؤها من عقدة HTTP كمزوّد بديل لاختيار اللحظات.',
    href: '/settings',
    hrefLabel: 'إعدادات الذكاء الاصطناعي',
    capabilityId: 'provider.nim',
  },
  Ollama: {
    kind: 'connectable',
    role: 'خادم محلي بواجهة HTTP، يصلح للمهام الخفيفة مثل الوسوم دون تكلفة استدعاء خارجية.',
    href: '/settings',
    hrefLabel: 'إعدادات الذكاء الاصطناعي',
    capabilityId: 'provider.ollama',
  },
  'Whisper (محلي)': {
    kind: 'connectable',
    role: 'يمكن تشغيله داخل خادم الوسائط لتفريغ الصوت حين لا توفّر المنصة ترجمة جاهزة.',
  },
  'OpenAI GPT-4o': {
    kind: 'connectable',
    role: 'واجهة برمجية عامة — تُستدعى من عقدة HTTP في n8n لكتابة وصف أدق أو لتلخيص المصدر.',
  },
  'Anthropic Claude': {
    kind: 'connectable',
    role: 'واجهة برمجية عامة — تصلح لمهام الكتابة والتحليل الطويل عبر عقدة HTTP.',
  },
  ElevenLabs: {
    kind: 'connectable',
    role: 'واجهة برمجية لتوليد تعليق صوتي، يمكن إدراجها كخطوة بعد القص.',
  },
  PlayHT: {
    kind: 'connectable',
    role: 'واجهة برمجية لتحويل النص إلى كلام، بديل لخطوة التعليق الصوتي.',
  },
  'Opus Clip': {
    kind: 'connectable',
    role: 'يوفّر واجهة برمجية لاختيار المقاطع، فيمكن أن تحل محل خطوة الاختيار المحلية.',
  },
  'Vizard.ai': {
    kind: 'connectable',
    role: 'واجهة برمجية تحوّل الفيديو الطويل إلى مقاطع، تصلح كبديل لخطوة القص كلها.',
  },
  Klap: {
    kind: 'connectable',
    role: 'واجهة برمجية تنتج مقاطع قصيرة من رابط يوتيوب مباشرة.',
  },
  Descript: {
    kind: 'connectable',
    role: 'واجهة برمجية للتحرير عبر النص، تصلح لإزالة الحشو قبل القص.',
  },
  Kapwing: {
    kind: 'connectable',
    role: 'واجهة برمجية للتحرير والكابشن من السحابة دون تشغيل معالجة محلية.',
  },
  Canva: {
    kind: 'connectable',
    role: 'واجهة Connect لإنتاج الأغلفة من قالب واحد بدل تصميم كل غلاف يدويًا.',
  },
  Buffer: {
    kind: 'connectable',
    role: 'واجهة برمجية للجدولة — بديل خارجي لجدول النشر الداخلي.',
  },
  Publer: {
    kind: 'connectable',
    role: 'واجهة برمجية للجدولة والنشر عبر عدة منصات من طلب واحد.',
  },
  Metricool: {
    kind: 'connectable',
    role: 'واجهة برمجية للجدولة والتحليلات، تصلح لتجميع أرقام المنصات في مكان واحد.',
  },
};

const REFERENCE: Integration = {
  kind: 'reference',
  role: 'مذكورة للمقارنة عند قرار «نبني أم نشتري». لا يعرف هذا النظام لها وصلًا جاهزًا.',
};

export function integrationOf(tool: Pick<Tool, 'name'>): Integration {
  return INTEGRATIONS[tool.name] ?? REFERENCE;
}

export const KINDS: IntegrationKind[] = ['wired', 'connectable', 'reference'];

export const KIND_LABEL: Record<IntegrationKind, string> = {
  wired: 'داخل النظام',
  connectable: 'قابلة للوصل',
  reference: 'مرجع',
};

/** the one-line justification the strip and the filter both need */
export const KIND_SUB: Record<IntegrationKind, string> = {
  wired: 'تعمل فعليًا في خط الإنتاج',
  connectable: 'واجهة برمجية تُستدعى من n8n',
  reference: 'للمقارنة، دون وصل معروف',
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
  'تنزيل ومعالجة',
  'ذكاء اصطناعي',
  'اختيار المقاطع',
  'كابشن',
  'تحرير فيديو',
  'صوت',
  'تصميم',
  'أتمتة',
  'جدولة وتحليلات',
  'تحليلات',
  'بنية تحتية',
  'أمان',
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
        <span className="font-mono text-mono-sm text-ink-500 tabular-nums">سعر مرجعي · {price}</span>
        {tool.alternatives.length > 0 ? (
          <span className="shrink-0 font-mono text-mono-sm text-ink-500">{tool.alternatives.length} بديل</span>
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
