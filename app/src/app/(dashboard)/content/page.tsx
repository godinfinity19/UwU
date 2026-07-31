'use client';

import { useMemo, useState, type ReactElement, type ReactNode } from 'react';

import { cn } from '@/lib/cn';
import { useStudio } from '@/lib/studio/provider';
import { CLIP_STATUSES, type ClipStatus } from '@/lib/types';
import { ClipCard } from '@/components/clips/ClipCard';
import { RevealBlock, RevealGroup, RevealItem } from '@/components/motion/Reveal';
import { PageHeader } from '@/components/shell/PageHeader';
import { ButtonLink } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Icon } from '@/components/ui/Icon';
import { inputClass } from '@/components/ui/Modal';
import { Segmented } from '@/components/ui/Segmented';
import { Empty, ErrorState, Loading, SkelBlock } from '@/components/ui/States';

/**
 * The archive — every clip the workspace ever produced, filterable by where it
 * ended up. The pipeline stays the workbench (work in progress only); finished
 * work lives and is found here, the way YouTube Studio's Content tab works.
 *
 * Filtering and search happen on the client and never refetch: the whole library
 * is already in memory by the time this page paints — `loadStudioData` ran once
 * in the dashboard layout — and a spinner between tab clicks would be a spinner
 * for work that is not happening.
 *
 * Every control on a card is the shared `ClipCard`'s, so approve / reject /
 * reset / edit / publish / delete all reach the same Server Actions the pipeline
 * uses. This page adds no action of its own.
 */

type Tab = 'all' | ClipStatus;

const TAB_LABEL: Record<Tab, string> = {
  all: 'الكل',
  draft: 'مسوّدات',
  approved: 'معتمد',
  scheduled: 'مجدول',
  published: 'منشور',
  failed: 'فشل',
  rejected: 'مرفوض',
};

const EMPTY_BY_TAB: Record<Tab, string> = {
  all: 'لا يوجد أي محتوى بعد — شغّل خط الإنتاج أولًا.',
  draft: 'لا توجد مسودات تنتظر المراجعة.',
  approved: 'لا توجد مقاطع معتمدة تنتظر النشر.',
  scheduled: 'لا يوجد رفع جارٍ حاليًا.',
  published: 'لم يُنشر شيء بعد.',
  failed: 'لا توجد مقاطع فاشلة.',
  rejected: 'لا توجد مقاطع مرفوضة.',
};

export default function ContentPage(): ReactElement {
  const { view, stateOf, retry } = useStudio();
  const [tab, setTab] = useState<Tab>('all');
  const [query, setQuery] = useState('');
  const state = stateOf('pipeline');

  const rows = useMemo(() => {
    const base = tab === 'all' ? view.clips.all : view.clips.byStatus[tab];
    const q = query.trim().toLowerCase();
    if (!q) return base;
    return base.filter(
      (c) =>
        c.caption.toLowerCase().includes(q) ||
        c.title.toLowerCase().includes(q) ||
        c.hashtags.some((h) => h.toLowerCase().includes(q)),
    );
  }, [tab, query, view.clips]);

  const countOf = (t: Tab): number => (t === 'all' ? view.clips.total : view.clips.counts[t]);

  /**
   * A tab the archive has no rows for is not a choice, it is a dead end — so the
   * bar only offers statuses that actually exist (the previous library did the
   * same). The active tab is always kept, otherwise emptying the last rejected
   * clip would pull the selected tab out from under the reader mid-session.
   */
  const tabs = (['all', ...CLIP_STATUSES] as Tab[]).filter(
    (t) => t === 'all' || t === tab || countOf(t) > 0,
  );

  const sourceOf = (id: string) => view.sources.all.find((s) => s.id === id);

  return (
    <>
      <PageHeader
        title="المحتوى"
        lede="المكتبة الكاملة — كل مقطع أُنتج، بأرشيفه."
        actions={
          /* The review policy governs the cards on this page, so it is reachable
             from here rather than buried in the global settings. */
          <ButtonLink href="/content/settings" variant="outline" icon="settings">
            إعداد المحتوى
          </ButtonLink>
        }
      />

      <RevealBlock>
        <Card>
          <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            <Stat k="كل المقاطع" v={view.clips.total} d={`من ${view.sources.done.length} مصدر`} />
            <Stat
              k="منشور"
              v={view.clips.counts.published}
              d={`${view.publishing.publishedPosts} منشور على المنصات`}
            />
            <Stat
              k="بدون ترجمة"
              v={view.clips.uncaptioned.length}
              d="الترجمة اختيارية بالتصميم"
              tone={view.clips.uncaptioned.length > 0 ? 'warn' : undefined}
            />
            <Stat
              k="متوسط الانتشار"
              v={<span className="ltr-num">{view.clips.averageVirality}%</span>}
              d="تقدير الذكاء الاصطناعي"
            />
          </dl>
        </Card>
      </RevealBlock>

      <div className="flex flex-wrap items-center gap-3">
        <Segmented<Tab>
          label="فلترة بالحالة"
          grow={false}
          value={tab}
          onChange={setTab}
          items={tabs.map((t) => ({ key: t, label: `${TAB_LABEL[t]} ${countOf(t)}` }))}
        />
        <label className="relative ms-auto min-w-[220px] flex-1 sm:max-w-[300px]">
          <span className="sr-only">بحث في المحتوى</span>
          <Icon
            name="search"
            size={14}
            className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-ink-500"
          />
          {/* ps-8 clears the 12px inset plus the 14px glyph — the placeholder must
              not start underneath the icon in either reading direction. */}
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="ابحث بالكابشن أو الهاشتاج…"
            className={cn(inputClass, 'ps-8')}
          />
        </label>
      </div>

      {state === 'loading' ? (
        <Loading label="المحتوى">
          <div className="grid gap-4 lg:grid-cols-2">
            {[0, 1, 2, 3].map((i) => (
              <SkelBlock key={i} className="h-[190px] w-full rounded-card" />
            ))}
          </div>
        </Loading>
      ) : state === 'error' ? (
        <ErrorState cause="المكتبة أعادت خطأ من قاعدة البيانات — المقاطع غير محمّلة." onRetry={retry} />
      ) : rows.length === 0 ? (
        <Empty
          icon="library"
          headline={query ? `لا نتائج لـ «${query}»` : 'لا توجد مقاطع في هذا التصنيف'}
          body={query ? 'جرّب كلمة أقصر أو أزل الفلتر.' : EMPTY_BY_TAB[tab]}
          /* The only honest action: production is where a library starts. Offered
             only when the archive is genuinely empty — not when a filter is. */
          action={
            view.clips.total === 0 && !query ? { label: 'ابدأ إنتاج', href: '/studio' } : undefined
          }
        />
      ) : (
        <>
          <p className="text-xs text-ink-500">
            {rows.length} من {view.clips.total} مقطع
          </p>
          <RevealGroup className="grid gap-4 lg:grid-cols-2">
            {rows.map((clip) => (
              <RevealItem key={clip.id}>
                <ClipCard clip={clip} source={sourceOf(clip.sourceId)} compactMode />
              </RevealItem>
            ))}
          </RevealGroup>
        </>
      )}
    </>
  );
}

/* ── local pieces ────────────────────────────────────────────────────────── */

/**
 * The reference reached for a shared `Bits` module this repo never landed, and
 * `/goals` already re-expressed the same atom locally. Two-line presentational
 * pieces used by one page belong next to it, not in a fifth vocabulary file.
 */
function Stat({
  k,
  v,
  d,
  tone,
}: {
  k: string;
  v: ReactNode;
  d?: ReactNode;
  tone?: 'ok' | 'warn' | 'bad';
}): ReactElement {
  return (
    <div className="min-w-0">
      <dt className="eyebrow">{k}</dt>
      <dd>
        <p
          className={cn(
            'mt-2 truncate text-stat font-bold tabular-nums',
            tone === 'ok'
              ? 'text-success-ink'
              : tone === 'warn'
                ? 'text-warning-ink'
                : tone === 'bad'
                  ? 'text-critical-ink'
                  : 'text-ink-900',
          )}
        >
          {v}
        </p>
        {d ? <p className="mt-1 truncate text-xs text-ink-500">{d}</p> : null}
      </dd>
    </div>
  );
}
