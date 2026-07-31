'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useMemo, useState, type ReactElement } from 'react';

import { cn } from '@/lib/cn';
import { group, money, since } from '@/lib/format';
import { usePrefs, useT } from '@/lib/prefs';
import { useStudio } from '@/lib/studio/provider';
import type { Tool } from '@/lib/types';
import { RevealBlock, RevealGroup, RevealItem } from '@/components/motion/Reveal';
import { PageHeader } from '@/components/shell/PageHeader';
import { ButtonLink } from '@/components/ui/Button';
import { Callout } from '@/components/ui/Callout';
import { Card, CardHead } from '@/components/ui/Card';
import { Icon } from '@/components/ui/Icon';
import { inputClass } from '@/components/ui/Modal';
import { StatusPill } from '@/components/ui/Pill';
import { Segmented } from '@/components/ui/Segmented';
import { Empty, ErrorState, Loading, SkelBlock, SkelLine } from '@/components/ui/States';
import {
  KINDS,
  KIND_LABEL,
  KIND_SUB,
  Provenance,
  Stat,
  ToolTile,
  categoryRank,
  integrationOf,
  priceRange,
  type IntegrationKind,
} from './tools-client';

/**
 * Tools and integrations.
 *
 * The page answers "what does each of these do for us, and what could we build
 * with it" — **not** "what does it cost to buy". That distinction is the whole
 * point of this screen: nothing in this product purchases, activates or meters a
 * tool, so a price shown as the headline fact turned a research table into a
 * shopfront. The price is still here, because planning a budget is a real job,
 * but it sits in the quietest type on the card and in a section of its own at the
 * bottom, labelled as a reference figure.
 *
 * Three things are stated rather than implied, because each is a claim the
 * database cannot back:
 *
 *  · **Integration is not a column.** `tools` has no field describing whether we
 *    can talk to the thing, so the classification lives in `tools-client.tsx`,
 *    keyed by name, and every card that shows it also says where it comes from.
 *
 *  · **`tools.in_use` has no writer.** No screen sets it and no migration on this
 *    database adds it, so it is not rendered as a status anywhere. It survives
 *    only inside the cost reference, where `deriveCosts` uses it, and there it is
 *    labelled as a database flag rather than as a fact about the stack.
 *
 *  · **A scenario carries one figure, not a band.** The table stores `low`/`high`
 *    but the studio contract keeps only the ceiling, which is the honest single
 *    number to budget against — so it is labelled as the ceiling.
 *
 * Nothing here writes. Every control is a real link.
 */
export default function ToolsPage(): ReactElement {
  const { view, stateOf, degraded, retry } = useStudio();
  const { currency, fx, locale } = usePrefs();
  const t = useT();
  const params = useSearchParams();

  const tools = view.data.tools;
  const scenarios = view.data.scenarios;
  const cost = view.costs;
  const n8n = view.data.n8n;
  const automation = view.automation;
  const costState = stateOf('costs');

  /* A tool page links here with `?scenario=<id>`, so the picker opens on the
     scenario the reader arrived from instead of resetting to the first one. */
  const requested = params.get('scenario');
  const [scenario, setScenario] = useState<string>(() =>
    requested !== null && scenarios.some((s) => s.id === requested) ? requested : (scenarios[0]?.id ?? ''),
  );
  const [kind, setKind] = useState<'all' | IntegrationKind>('all');
  const [query, setQuery] = useState('');

  const active = scenarios.find((s) => s.id === scenario);

  const kindCounts = useMemo(() => {
    const out: Record<IntegrationKind, number> = { wired: 0, connectable: 0, reference: 0 };
    for (const x of tools) out[integrationOf(x).kind] += 1;
    return out;
  }, [tools]);

  const rows = useMemo(() => {
    const base = kind === 'all' ? tools : tools.filter((x) => integrationOf(x).kind === kind);
    const q = query.trim().toLowerCase();
    if (!q) return base;
    return base.filter(
      (x) =>
        x.name.toLowerCase().includes(q) ||
        x.category.toLowerCase().includes(q) ||
        x.purpose.toLowerCase().includes(q) ||
        x.whenNeeded.toLowerCase().includes(q) ||
        x.alternatives.some((a) => a.toLowerCase().includes(q)),
    );
  }, [tools, kind, query]);

  /* Grouped by what a tool is FOR, in pipeline order — the category is the only
     grouping the data actually supports, and price bands are not a subject. */
  const byCategory = useMemo(() => {
    const map = new Map<string, Tool[]>();
    for (const x of rows) {
      const list = map.get(x.category);
      if (list) list.push(x);
      else map.set(x.category, [x]);
    }
    return [...map.entries()].sort((a, b) => categoryRank(a[0]) - categoryRank(b[0]));
  }, [rows]);

  const categoryCount = new Set(tools.map((x) => x.category)).size;
  const freeCount = tools.filter((x) => x.priceMinUsd === 0 && x.priceMaxUsd === 0).length;
  const cheapestUsd = tools.length > 0 ? Math.min(...tools.map((x) => x.priceMinUsd)) : 0;
  const dearestUsd = tools.length > 0 ? Math.max(...tools.map((x) => x.priceMaxUsd)) : 0;

  /* The source hard-coded `id === 'sc-buy'` to mark the buy-it-ready option. Real
     ids are uuids, so that test could never fire — and calling a row "the
     ready-made competitor" is a claim no column backs. The gap between the
     dearest and the cheapest scenario is a fact, so that is what is stated. */
  const scenarioFloorUsd = scenarios.length > 0 ? Math.min(...scenarios.map((s) => s.monthlyUsd)) : 0;
  const scenarioCeilingUsd = scenarios.length > 0 ? Math.max(...scenarios.map((s) => s.monthlyUsd)) : 0;
  const activeIsDearest =
    active !== undefined &&
    scenarios.length > 1 &&
    active.monthlyUsd === scenarioCeilingUsd &&
    scenarioCeilingUsd > scenarioFloorUsd;

  const money0 = (usd: number): string => money(fx(usd), currency, locale);
  const priceOf = (tool: Tool): string => priceRange(tool, money0, t('status.free'));

  const n8nTone = automation.online ? 'ok' : n8n.connected ? 'warn' : 'bad';
  const n8nLabel = automation.online
    ? 'موصول ومسار العمل مثبَّت'
    : n8n.connected
      ? 'موصول دون مسار عمل'
      : 'غير موصول';

  return (
    <>
      <PageHeader
        title="الأدوات والتكامل"
        lede="ما الذي تفعله كل أداة، وما الذي يمكن بناؤه بها، وكيف تتصل بهذا النظام. الأسعار هنا رقم مرجعي للتخطيط فقط — لا شراء ولا تفعيل من هذه الصفحة."
        actions={
          <ButtonLink href="/connections" variant="outline" icon="link">
            {t('action.openConnections')}
          </ButtonLink>
        }
      />

      {costState === 'error' ? (
        <RevealBlock>
          <ErrorState cause="تعذّرت قراءة صفوف الأدوات والتكاليف من قاعدة البيانات." onRetry={retry} />
        </RevealBlock>
      ) : null}

      {tools.length === 0 ? null : costState === 'loading' ? (
        <RevealBlock>
          <Loading label="التكامل">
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
      ) : (
        <RevealBlock>
          <Card>
            <CardHead title="التكامل" sub={`${group(tools.length, locale)} أداة`} />
            <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
              <Stat
                k={KIND_LABEL.wired}
                v={group(kindCounts.wired, locale)}
                d={KIND_SUB.wired}
                tone={kindCounts.wired > 0 ? 'ok' : undefined}
              />
              <Stat k={KIND_LABEL.connectable} v={group(kindCounts.connectable, locale)} d={KIND_SUB.connectable} />
              <Stat k={KIND_LABEL.reference} v={group(kindCounts.reference, locale)} d={KIND_SUB.reference} />
              <Stat k="المجالات" v={group(categoryCount, locale)} d="مقسّمة في الأسفل" />
            </dl>
            <div className="mt-4">
              <Provenance>
                تصنيف التكامل مكتوب في شفرة هذه الصفحة ومطابَق باسم الأداة، إذ لا يحمل جدول{' '}
                <code className="ltr-num font-mono">tools</code> عمودًا يصف الوصل. ما لا يعرفه التصنيف يظهر تحت
                «{KIND_LABEL.reference}» بدل أن يُدّعى عنه شيء.
              </Provenance>
            </div>
          </Card>
        </RevealBlock>
      )}

      {/* n8n is the door: everything with a public interface is reached through
          it, so its real state belongs on the page that offers the connections. */}
      <RevealBlock>
        <Card>
          <CardHead title="n8n — باب الوصل">
            <StatusPill tone={n8nTone}>{n8nLabel}</StatusPill>
          </CardHead>
          <p className="max-w-prose text-body leading-relaxed text-ink-600">
            أي أداة تتيح واجهة برمجية يمكن وصلها بخط الإنتاج من خلال n8n: عقدة HTTP داخل مسار العمل نفسه، لا وصل جاهز
            داخل هذا التطبيق. المنصات التي ينشر إليها النظام تُدار من صفحة الاتصال.
          </p>

          <dl className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-3">
            <Stat
              k="آخر نبضة"
              v={n8n.lastPulse === null ? '—' : since(n8n.lastPulse, locale)}
              d={n8n.lastPulse === null ? 'لم تصل أي نبضة بعد' : 'من خادم n8n'}
              tight
            />
            <Stat
              k="تشغيلات فاشلة"
              v={group(n8n.failedRuns, locale)}
              d="في آخر سجل قُرئ"
              tone={n8n.failedRuns > 0 ? 'warn' : undefined}
              tight
            />
            <Stat k="مسار العمل" v={n8n.workflowInstalled ? 'مثبَّت' : 'غير مثبَّت'} d="داخل خادم n8n" tight />
          </dl>

          <div className="mt-4 flex flex-wrap items-center gap-2">
            {automation.primaryAction.repair ? (
              <ButtonLink
                href={automation.primaryAction.href}
                variant="solid"
                icon="link"
                className="border-warning-ink bg-warning-ink text-white hover:bg-warning-ink/90"
              >
                {t(automation.primaryAction.labelKey)}
              </ButtonLink>
            ) : (
              <ButtonLink href="/connections" variant="outline" icon="link">
                {t('action.openConnections')}
              </ButtonLink>
            )}
          </div>
        </Card>
      </RevealBlock>

      {tools.length > 0 ? (
        <RevealBlock className="flex flex-wrap items-center gap-3">
          <Segmented<'all' | IntegrationKind>
            label="تصفية حسب نوع الوصل"
            grow={false}
            value={kind}
            onChange={setKind}
            items={[
              { key: 'all', label: `الكل ${tools.length}` },
              /* A tab that can only ever return nothing is a control that lies
                 about the data, so a kind with no rows gets no tab. */
              ...KINDS.filter((k) => kindCounts[k] > 0).map((k) => ({
                key: k,
                label: `${KIND_LABEL[k]} ${kindCounts[k]}`,
              })),
            ]}
          />

          <label className="relative ms-auto min-w-[220px] flex-1 sm:max-w-[300px]">
            <span className="sr-only">بحث في الأدوات</span>
            <Icon
              name="search"
              size={14}
              className="pointer-events-none absolute top-1/2 -translate-y-1/2 text-ink-500 start-3"
            />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="ابحث بالاسم أو الغرض أو البديل…"
              className={cn(inputClass, 'ps-8')}
            />
          </label>
        </RevealBlock>
      ) : null}

      {tools.length === 0 ? (
        <RevealBlock>
          <Card>
            <CardHead title="الكتالوج" />
            {/* Not "no data yet": `tools` is a required read, so an empty list
                means the catalogue was never seeded. The fix is in the database. */}
            <Empty
              icon="tool"
              headline="لا توجد أدوات في الكتالوج"
              body="جدول tools فارغ — طبّق ملف الـseed أو أضف الصفوف من قاعدة البيانات. لا توجد شاشة لإضافة أداة من الواجهة."
            />
          </Card>
        </RevealBlock>
      ) : rows.length === 0 ? (
        <RevealBlock>
          <Card>
            <Empty
              icon="tool"
              headline={query.trim() ? `لا توجد أداة تطابق «${query.trim()}»` : 'لا توجد أداة في هذا التصنيف'}
              body={
                query.trim()
                  ? 'البحث يشمل الاسم والمجال والغرض وموضع الحاجة والبدائل. جرّب كلمة أقصر.'
                  : 'أزل التصفية لعرض الكتالوج كاملًا.'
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
                  {list.map((tool) => (
                    <ToolTile key={tool.id} tool={tool} price={priceOf(tool)} />
                  ))}
                </div>
              </section>
            </RevealItem>
          ))}
        </RevealGroup>
      )}

      {/* ── the money, demoted to a planning reference ────────────────────── */}

      {tools.length === 0 ? null : costState === 'loading' ? (
        <RevealBlock>
          <Loading label="مرجع التكلفة">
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
            <CardHead title="مرجع التكلفة" sub="للتخطيط فقط" />
            <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
              <Stat k="إجمالي الأدوات" v={group(tools.length, locale)} d="كل الصفوف المسجّلة" />
              <Stat
                k="أدوات مجانية"
                v={group(freeCount, locale)}
                d="سعرها صفر في الحدّين"
                tone={freeCount > 0 ? 'ok' : undefined}
              />
              <Stat k="عدد المجالات" v={group(categoryCount, locale)} d="مقسّمة في الأعلى" />
              <Stat
                k="نطاق الأسعار"
                v={`${money0(cheapestUsd)} – ${money0(dearestUsd)}`}
                d="من أرخص حدّ أدنى إلى أعلى سقف"
                tight
              />
            </dl>
            <div className="mt-4">
              <Callout icon="info" tone="info" title="لا توجد تكلفة فعلية محسوبة">
                هذه أرقام كتالوج للتخطيط، وليست فاتورة: لا يشتري هذا النظام أداة ولا يفعّلها ولا يقيس استهلاكها. عمود{' '}
                <code className="ltr-num font-mono">tools.in_use</code> وجدول{' '}
                <code className="ltr-num font-mono">usage_lines</code> يصلان مع هجرة{' '}
                <span className="ltr-num font-mono">0010</span>
                {degraded.includes('usage_lines') ? ' — وهي غير مطبّقة على قاعدة البيانات هذه' : ''}، ولا تكتب أي شاشة
                فيهما اليوم.
              </Callout>
            </div>
          </Card>
        </RevealBlock>
      ) : (
        <RevealBlock>
          <Card>
            <CardHead title="مرجع التكلفة" sub={`${group(cost.inUse.length, locale)} أداة معلَّمة في قاعدة البيانات`} />
            <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
              <Stat
                k="معلَّمة كمستخدمة"
                v={group(cost.inUse.length, locale)}
                d={`من ${group(tools.length, locale)} — من عمود in_use`}
              />
              <Stat k={t('tools.stat.floor')} v={money0(cost.floorUsd)} d="مجموع الحدود الدنيا" tight />
              <Stat k={t('tools.stat.ceiling')} v={money0(cost.ceilingUsd)} d="مجموع السقوف" tight />
              {/* Green only when there is something to be green about — a bold
                  zero in the success colour teaches the reader to stop trusting
                  the colours. */}
              <Stat
                k="الفعلي هذا الشهر"
                v={money0(cost.actualUsd)}
                d="من الاستهلاك المقيس"
                tone={cost.actualUsd > 0 ? 'ok' : undefined}
                tight
              />
            </dl>
            <div className="mt-4">
              <Provenance>
                «معلَّمة كمستخدمة» تُقرأ من عمود <code className="ltr-num font-mono">tools.in_use</code>، ولا توجد شاشة
                في هذا التطبيق تكتب فيه — فهو وصف لقاعدة البيانات، لا حالة تشغيل.
                {view.data.usage.length === 0
                  ? ' و«الفعلي» صفر لأنه لا يوجد استهلاك مقيس بعد.'
                  : ''}
              </Provenance>
            </div>
          </Card>
        </RevealBlock>
      )}

      <RevealBlock>
        <Card>
          <CardHead title={t('tools.scenarios')} sub={`${group(scenarios.length, locale)} سيناريو`} />
          {scenarios.length === 0 ? (
            <Empty
              icon="tool"
              headline="لا توجد سيناريوهات ميزانية"
              body="جدول cost_scenarios فارغ. تُضبط السيناريوهات من قاعدة البيانات — لا توجد شاشة لإضافتها من الواجهة."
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
                      <div className="mt-3">
                        <Provenance>
                          بنود هذا السيناريو محفوظة كأسطر بأسعارها في{' '}
                          <code className="ltr-num font-mono">cost_scenarios.items</code> وغير مربوطة بصفوف الأدوات، فلا
                          توجد روابط أدوات هنا.
                        </Provenance>
                      </div>
                    )}
                  </div>

                  <div className="shrink-0 text-start sm:text-end">
                    <p className="eyebrow">سقف شهري</p>
                    <p className="mt-1 text-kpi font-bold tabular-nums">{money0(active.monthlyUsd)}</p>
                    {activeIsDearest ? (
                      <p className="mt-2 max-w-[190px] text-xs leading-relaxed text-warning-ink">
                        أغلى سيناريو معروض — يزيد {money0(active.monthlyUsd - scenarioFloorUsd)} عن أرخصها.
                      </p>
                    ) : null}
                  </div>
                </div>
              ) : null}
            </div>
          )}
        </Card>
      </RevealBlock>
    </>
  );
}
