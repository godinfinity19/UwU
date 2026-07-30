'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useMemo, useState, type ReactElement, type ReactNode } from 'react';

import { cn } from '@/lib/cn';
import { group, money } from '@/lib/format';
import { usePrefs, useT } from '@/lib/prefs';
import { useStudio } from '@/lib/studio/provider';
import type { Tool } from '@/lib/types';
import { RevealBlock, RevealGroup, RevealItem } from '@/components/motion/Reveal';
import { PageHeader } from '@/components/shell/PageHeader';
import { Callout } from '@/components/ui/Callout';
import { Card, CardHead, LinkCard } from '@/components/ui/Card';
import { Icon } from '@/components/ui/Icon';
import { inputClass } from '@/components/ui/Modal';
import { StatusPill } from '@/components/ui/Pill';
import { Segmented } from '@/components/ui/Segmented';
import { Empty, Loading, SkelBlock, SkelLine } from '@/components/ui/States';

/**
 * Tools and cost.
 *
 * The page answers a question the rest of the product cannot: *what does this
 * whole thing cost, and what would it cost if we bought it instead of building
 * it.* Every price is a **range with a unit**, never a single number — a tool
 * that is "$0–18 monthly" is neither a free tool nor an $18 tool, and collapsing
 * that to either is how budgets get built on fiction.
 *
 * Two things differ from the design source, both forced by the live schema:
 *
 *  · **The cost strip has two forms.** `tools.in_use` and `usage_lines` arrive
 *    with migration 0010, so on today's database no tool is marked in-use and
 *    nothing is metered — floor, ceiling and actual are all genuinely 0.
 *    `stateOf('costs')` reports that, and instead of a wall of zeroes the page
 *    shows what it really does know (the catalogue: how many tools, how many
 *    free, how many categories, the price band) and names the missing half.
 *
 *  · **A scenario carries one figure, not a band.** The table stores `low`/`high`
 *    but the studio contract keeps only the ceiling, which is the honest single
 *    number to budget against — so it is labelled as the ceiling rather than
 *    printed as if it were the price.
 *
 * Nothing here writes. There is no screen that adds a tool or marks one in use,
 * so the page offers no control that pretends otherwise.
 */
export default function ToolsPage(): ReactElement {
  const { view, stateOf, degraded } = useStudio();
  const { currency, fx, locale } = usePrefs();
  const t = useT();
  const params = useSearchParams();

  const tools = view.data.tools;
  const scenarios = view.data.scenarios;
  const cost = view.costs;
  const costState = stateOf('costs');

  /* A tool page links here with `?scenario=<id>`, so the picker opens on the
     scenario the reader arrived from instead of resetting to the first one. */
  const requested = params.get('scenario');
  const [scenario, setScenario] = useState<string>(() =>
    requested !== null && scenarios.some((s) => s.id === requested) ? requested : (scenarios[0]?.id ?? ''),
  );
  const [filter, setFilter] = useState<'all' | 'inUse'>('all');
  const [query, setQuery] = useState('');

  const active = scenarios.find((s) => s.id === scenario);

  const rows = useMemo(() => {
    const base = filter === 'inUse' ? tools.filter((x) => x.inUse) : tools;
    const q = query.trim().toLowerCase();
    if (!q) return base;
    return base.filter(
      (x) =>
        x.name.toLowerCase().includes(q) ||
        x.category.toLowerCase().includes(q) ||
        x.purpose.toLowerCase().includes(q) ||
        x.alternatives.some((a) => a.toLowerCase().includes(q)),
    );
  }, [tools, filter, query]);

  const byCategory = useMemo(() => {
    const map = new Map<string, Tool[]>();
    for (const x of rows) {
      const list = map.get(x.category);
      if (list) list.push(x);
      else map.set(x.category, [x]);
    }
    return [...map.entries()];
  }, [rows]);

  /* Catalogue readings — true on today's schema, unlike floor/ceiling/actual. */
  const freeCount = tools.filter((x) => x.priceMinUsd === 0 && x.priceMaxUsd === 0).length;
  const categoryCount = new Set(tools.map((x) => x.category)).size;
  const cheapestUsd = tools.length > 0 ? Math.min(...tools.map((x) => x.priceMinUsd)) : 0;
  const dearestUsd = tools.length > 0 ? Math.max(...tools.map((x) => x.priceMaxUsd)) : 0;

  /* The source hard-coded `id === 'sc-buy'` to mark the buy-it-ready option. Real
     ids are uuids, so that test could never fire — and calling a row "the
     ready-made competitor" is a claim no column backs. The gap between the
     dearest and the cheapest scenario is a fact, so that is what is stated. */
  const scenarioFloorUsd = scenarios.length > 0 ? Math.min(...scenarios.map((s) => s.monthlyUsd)) : 0;
  const scenarioCeilingUsd = scenarios.length > 0 ? Math.max(...scenarios.map((s) => s.monthlyUsd)) : 0;
  const activeIsDearest =
    active !== undefined && scenarios.length > 1 && active.monthlyUsd === scenarioCeilingUsd && scenarioCeilingUsd > scenarioFloorUsd;

  const priceLabel = (min: number, max: number, unit: string): string => {
    if (min === 0 && max === 0) return t('status.free');
    if (min === max) return `${money(fx(min), currency, locale)} ${unit}`;
    return `${money(fx(min), currency, locale)} – ${money(fx(max), currency, locale)} ${unit}`;
  };

  const money0 = (usd: number): string => money(fx(usd), currency, locale);

  return (
    <>
      <PageHeader
        title={t('tools.title')}
        lede={`${t('tools.lede', { n: tools.length })} الأسعار محفوظة بالدولار وبتتبع مبدّل العملة في الشريط العلوي.`}
      />

      {tools.length === 0 ? null : costState === 'loading' ? (
        <RevealBlock>
          <Loading label={t('tools.cost')}>
            <Card>
              <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
                {[0, 1, 2, 3].map((i) => (
                  <div key={i}>
                    <SkelLine w="60%" h={8} />
                    <SkelBlock className="mt-3 h-[26px] w-[75%]" />
                    <SkelLine w="85%" h={7} className="mt-2" />
                  </div>
                ))}
              </dl>
            </Card>
          </Loading>
        </RevealBlock>
      ) : costState === 'empty' ? (
        <RevealBlock>
          <Card>
            <CardHead title="الكتالوج" sub={`${group(tools.length, locale)} أداة`} />
            <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
              <Stat k="إجمالي الأدوات" v={group(tools.length, locale)} d="كل الصفوف المسجّلة" />
              <Stat
                k="أدوات مجانية"
                v={group(freeCount, locale)}
                d="سعرها صفر في الحدّين"
                tone={freeCount > 0 ? 'ok' : undefined}
              />
              <Stat k="عدد الفئات" v={group(categoryCount, locale)} d="مقسّمة تحت" />
              <Stat k="نطاق الأسعار" v={`${money0(cheapestUsd)} – ${money0(dearestUsd)}`} d="من أرخص حدّ أدنى لأغلى سقف" tight />
            </dl>
            <div className="mt-4">
              <Callout icon="info" tone="info" title="مفيش تكلفة فعلية محسوبة لسه">
                الأرقام دي كتالوج أسعار، مش فاتورة. علامة «شغّالة» جايّة من عمود{' '}
                <code className="ltr-num font-mono">tools.in_use</code> والاستهلاك المقيس من جدول{' '}
                <code className="ltr-num font-mono">usage_lines</code>، والاتنين بيوصلوا مع هجرة{' '}
                <span className="ltr-num font-mono">0010</span>
                {degraded.includes('usage_lines') ? ' — واللي لسه مش مطبّقة على قاعدة البيانات دي' : ''}. لحد ما تتطبّق،
                الحد الأدنى والسقف والفعلي كلهم صفر — وعرضهم كده كان هيقرا إن المنتج مكسور، مش إن محدش صرف حاجة.
              </Callout>
            </div>
          </Card>
        </RevealBlock>
      ) : (
        <RevealBlock>
          <Card>
            <CardHead title={t('tools.cost')} sub={`${group(cost.inUse.length, locale)} أداة شغّالة`} />
            <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
              <Stat
                k={t('tools.stat.inUse')}
                v={group(cost.inUse.length, locale)}
                d={`من ${group(tools.length, locale)}`}
              />
              <Stat k={t('tools.stat.floor')} v={money0(cost.floorUsd)} d={t('tools.stat.floorSub')} tight />
              <Stat k={t('tools.stat.ceiling')} v={money0(cost.ceilingUsd)} d={t('tools.stat.ceilingSub')} tight />
              {/* Green only when there is something to be green about — a bold
                  zero in the success colour teaches the reader to stop trusting
                  the colours. */}
              <Stat
                k={t('tools.stat.actual')}
                v={money0(cost.actualUsd)}
                d={t('tools.stat.actualSub')}
                tone={cost.actualUsd > 0 ? 'ok' : undefined}
                tight
              />
            </dl>
            {view.data.usage.length === 0 ? (
              <div className="mt-4">
                <Callout icon="info" tone="info">
                  «الفعلي» صفر لأن مفيش استهلاك مقيس لسه —{' '}
                  {degraded.includes('usage_lines')
                    ? 'جدول usage_lines مش منشور في قاعدة البيانات.'
                    : 'الجدول موجود بس مفيش صفوف فيه.'}{' '}
                  الحد الأدنى والسقف محسوبين من الأدوات المعلّمة إنها شغّالة بس.
                </Callout>
              </div>
            ) : null}
          </Card>
        </RevealBlock>
      )}

      <RevealBlock>
        <Card>
          <CardHead title={t('tools.scenarios')} sub={`${group(scenarios.length, locale)} سيناريو`} />
          {scenarios.length === 0 ? (
            <Empty
              icon="tool"
              headline="مفيش سيناريوهات ميزانية"
              body="جدول cost_scenarios فاضي. السيناريوهات بتتظبّط من قاعدة البيانات — مفيش شاشة لإضافتها من الواجهة."
            />
          ) : (
            <div className="flex flex-col gap-4">
              <Segmented
                label={t('tools.scenarioLabel')}
                grow={false}
                value={scenario}
                onChange={setScenario}
                items={scenarios.map((s) => ({ key: s.id, label: s.name }))}
              />

              {active ? (
                <div className="flex flex-col gap-4 rounded-lg border border-ink-150 bg-ink-50/60 p-4 sm:flex-row sm:items-start">
                  <div className="min-w-0 flex-1">
                    <p className="text-sub font-semibold">{active.name}</p>
                    {active.blurb ? (
                      <p className="mt-1 max-w-prose text-body leading-relaxed text-ink-600">{active.blurb}</p>
                    ) : null}

                    {active.toolIds.length > 0 ? (
                      <div className="mt-3 flex flex-wrap gap-1">
                        {active.toolIds.map((id) => {
                          const tool = tools.find((x) => x.id === id);
                          if (!tool) return null;
                          return (
                            <Link
                              key={id}
                              href={`/tools/${id}`}
                              className="rounded-sm border border-ink-150 bg-white px-[7px] py-[3px] text-xs text-ink-600 transition-colors duration-150 ease-brand hover:border-ink-300 hover:text-ink-900"
                            >
                              {tool.name}
                            </Link>
                          );
                        })}
                      </div>
                    ) : (
                      /* `cost_scenarios.items` holds priced line objects, not tool
                         ids, and the contract keeps only the ids — so there is
                         nothing to link. Saying so beats an empty row of chips. */
                      <p className="mt-3 flex items-start gap-2 text-xs leading-relaxed text-ink-500">
                        <Icon name="info" size={13} className="mt-[2px] shrink-0" />
                        <span>
                          بنود السيناريو ده محفوظة كأسطر بأسعارها في{' '}
                          <code className="ltr-num font-mono">cost_scenarios.items</code> ومش مربوطة بصفوف الأدوات، فمفيش
                          روابط أدوات هنا.
                        </span>
                      </p>
                    )}
                  </div>

                  <div className="shrink-0 text-start sm:text-end">
                    <p className="eyebrow">سقف شهري</p>
                    <p className="mt-1 text-kpi font-bold tabular-nums">{money0(active.monthlyUsd)}</p>
                    {activeIsDearest ? (
                      <p className="mt-2 max-w-[190px] text-xs leading-relaxed text-warning-ink">
                        أغلى سيناريو معروض — بيفرق {money0(active.monthlyUsd - scenarioFloorUsd)} عن أرخص واحد.
                      </p>
                    ) : null}
                  </div>
                </div>
              ) : null}
            </div>
          )}
        </Card>
      </RevealBlock>

      {tools.length > 0 ? (
        <RevealBlock className="flex flex-wrap items-center gap-3">
          {/* The in-use filter appears only when something is in use: until
              migration 0010 lands the flag is false for every row, and a tab that
              can only ever return nothing is a control that lies about the data. */}
          {cost.inUse.length > 0 ? (
            <Segmented<'all' | 'inUse'>
              label={t('tools.filter')}
              grow={false}
              value={filter}
              onChange={setFilter}
              items={[
                { key: 'all', label: `الكل ${tools.length}` },
                { key: 'inUse', label: `شغّالة ${cost.inUse.length}` },
              ]}
            />
          ) : null}

          <label
            className={cn(
              'relative min-w-[220px] flex-1 sm:max-w-[300px]',
              cost.inUse.length > 0 && 'ms-auto',
            )}
          >
            <span className="sr-only">{t('tools.searchLabel')}</span>
            <Icon
              name="search"
              size={14}
              className="pointer-events-none absolute top-1/2 -translate-y-1/2 text-ink-500 start-3"
            />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t('tools.search')}
              className={cn(inputClass, 'ps-8')}
            />
          </label>
        </RevealBlock>
      ) : null}

      {tools.length === 0 ? (
        <RevealBlock>
          <Card>
            <CardHead title={t('nav.tools')} />
            {/* Not "no data yet": `tools` is a required read, so an empty list
                means the catalogue was never seeded. The fix is in the database. */}
            <Empty
              icon="tool"
              headline="مفيش أدوات في الكتالوج"
              body="جدول tools فاضي — طبّق ملف الـseed أو ضيف الصفوف من قاعدة البيانات. مفيش شاشة لإضافة أداة من الواجهة."
            />
          </Card>
        </RevealBlock>
      ) : rows.length === 0 ? (
        <RevealBlock>
          <Card>
            <Empty
              icon="tool"
              headline={query.trim() ? t('tools.noMatch', { q: query.trim() }) : 'مفيش أداة معلّمة إنها شغّالة'}
              body={
                query.trim()
                  ? 'البحث بيدوّر على الاسم والتصنيف والغرض والبدائل. جرّب كلمة أقصر.'
                  : 'شيل الفلتر عشان تشوف الكتالوج كله.'
              }
            />
          </Card>
        </RevealBlock>
      ) : (
        <RevealGroup className="flex flex-col gap-6">
          {byCategory.map(([category, list]) => (
            <RevealItem key={category}>
              <section>
                <h2 className="eyebrow mb-3">
                  {category} · {list.length}
                </h2>
                <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                  {list.map((tool) => {
                    const free = tool.priceMinUsd === 0 && tool.priceMaxUsd === 0;
                    return (
                      <LinkCard key={tool.id} href={`/tools/${tool.id}`} label={tool.name} className="gap-2">
                        <span className="flex items-start justify-between gap-2">
                          <span className="min-w-0 truncate text-card font-semibold">{tool.name}</span>
                          {tool.inUse ? <StatusPill tone="ok">{t('status.live')}</StatusPill> : null}
                        </span>

                        {tool.purpose ? (
                          <span className="line-clamp-2 text-xs leading-relaxed text-ink-500">{tool.purpose}</span>
                        ) : null}

                        <span className="mt-auto flex items-baseline justify-between gap-2 pt-2">
                          <span
                            className={cn(
                              'font-mono text-mono-lg font-medium tabular-nums',
                              free ? 'text-success-ink' : 'text-ink-900',
                            )}
                          >
                            {priceLabel(tool.priceMinUsd, tool.priceMaxUsd, tool.unit)}
                          </span>
                          {tool.alternatives.length > 0 ? (
                            <span className="shrink-0 font-mono text-mono-sm text-ink-500">
                              {tool.alternatives.length} {t('tools.alt')}
                            </span>
                          ) : null}
                        </span>
                      </LinkCard>
                    );
                  })}
                </div>
              </section>
            </RevealItem>
          ))}
        </RevealGroup>
      )}
    </>
  );
}

/**
 * One cell of a head strip — the eyebrow/stat ladder the overview uses.
 *
 * The design source imported this from a shared `Bits` module this repo
 * deliberately never landed, so it lives next to the page that uses it. `tight`
 * exists because a money string in EGP is three times the width of one in USD,
 * and a truncated price is worse than a smaller one.
 */
function Stat({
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
