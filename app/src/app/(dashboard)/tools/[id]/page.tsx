'use client';

import Link from 'next/link';
import { notFound, useParams } from 'next/navigation';
import type { ReactElement, ReactNode } from 'react';

import { cn } from '@/lib/cn';
import { money } from '@/lib/format';
import { usePrefs, useT } from '@/lib/prefs';
import { useStudio } from '@/lib/studio/provider';
import { RevealBlock, RevealGroup, RevealItem } from '@/components/motion/Reveal';
import { PageHeader } from '@/components/shell/PageHeader';
import { Callout } from '@/components/ui/Callout';
import { Card, CardHead } from '@/components/ui/Card';
import { Icon } from '@/components/ui/Icon';
import { StatusPill } from '@/components/ui/Pill';

/**
 * One tool: what it costs, when you need it, and what you would use instead.
 *
 * A client route because the row comes from the request-level snapshot the
 * dashboard layout already loaded — reading `tools` again on the server would be
 * a second source of truth for the same row.
 *
 * `tools` is a *required* read, so it never degrades to empty the way `plans` and
 * `goals` do: an id that is not in the snapshot is a genuinely wrong address, and
 * a bare 404 is the correct answer. (`in_use` is the one column that can be
 * absent — see the note in the details panel.)
 *
 * Everything here is a reading. The only control on the page is the tool's own
 * website, which is a real navigation.
 */
export default function ToolPage(): ReactElement {
  const params = useParams<{ id: string }>();
  const { view } = useStudio();
  const { currency, fx, locale } = usePrefs();
  const t = useT();

  const tool = view.data.tools.find((x) => x.id === params.id);
  if (!tool) notFound();

  const free = tool.priceMinUsd === 0 && tool.priceMaxUsd === 0;
  const isRange = !free && tool.priceMinUsd !== tool.priceMaxUsd;
  const money0 = (usd: number): string => money(fx(usd), currency, locale);

  /* Real once `cost_scenarios.items` carries tool ids; today it holds priced line
     objects, so this resolves to nothing and the panel simply does not render —
     which is the point of computing it rather than hard-coding a box. */
  const inScenarios = view.data.scenarios.filter((s) => s.toolIds.includes(tool.id));

  return (
    <>
      <PageHeader
        title={tool.name}
        back={{ href: '/tools', label: t('tools.title') }}
        eyebrow={tool.category}
        lede={tool.purpose || undefined}
        /* Only the positive claim is made. `in_use` is false for every row until
           migration 0010 adds the column, so stamping "not in use" on every tool
           would be reporting a missing column as a fact about the stack. */
        actions={tool.inUse ? <StatusPill tone="ok">شغّالة في الستاك</StatusPill> : null}
      />

      <RevealGroup className="grid gap-4 lg:grid-cols-12">
        <RevealItem className="flex lg:col-span-5">
          <Card>
            <CardHead title={t('tools.cost')} />
            <p className={cn('text-kpi font-bold tabular-nums', free && 'text-success-ink')}>
              {free
                ? t('status.free')
                : isRange
                  ? `${money0(tool.priceMinUsd)} – ${money0(tool.priceMaxUsd)}`
                  : money0(tool.priceMinUsd)}
            </p>
            <p className="mt-1 text-body text-ink-500">{tool.unit}</p>

            {/* a range is a range; collapsing it to one number is how budgets end
                up built on fiction */}
            {isRange ? (
              <p className="mt-3 flex items-start gap-2 text-xs leading-relaxed text-ink-500">
                <Icon name="info" size={13} className="mt-[2px] shrink-0" />
                <span>{t('tools.rangeNote')}</span>
              </p>
            ) : null}

            {/* The one action on the page, and it is a real one. Not a
                <ButtonLink>: that renders next/link, which has no business
                prefetching a third-party origin. */}
            {tool.url ? (
              <a
                href={tool.url}
                target="_blank"
                rel="noreferrer"
                className="mt-auto inline-flex h-[38px] w-fit items-center gap-2 self-start rounded-full border border-ink-200 bg-white/70 px-5 text-body font-medium text-ink-700 transition-[background-color,border-color,color,transform,box-shadow] duration-150 ease-brand hover:-translate-y-px hover:border-ink-300 hover:text-ink-900 hover:shadow-hair"
              >
                <Icon name="external" size={15} />
                زيارة الموقع
              </a>
            ) : null}
          </Card>
        </RevealItem>

        <RevealItem className="flex lg:col-span-7">
          <Card>
            <CardHead title="التفاصيل" />
            <dl>
              <KV k={t('tools.kv.category')} v={tool.category} />
              <KV k={t('tools.kv.when')} v={tool.whenNeeded || '—'} />
              <KV k="الحالة" v={tool.inUse ? t('tools.kv.inUse') : '—'} />
              <KV k={t('tools.kv.unit')} v={tool.unit} mono />
            </dl>

            {tool.note ? (
              <div className="mt-4">
                <Callout icon="info" tone="info">
                  {tool.note}
                </Callout>
              </div>
            ) : null}

            {!tool.inUse ? (
              <p className="mt-3 flex items-start gap-2 text-xs leading-relaxed text-ink-500">
                <Icon name="info" size={13} className="mt-[2px] shrink-0" />
                <span>
                  «الحالة» بتتقري من عمود <code className="ltr-num font-mono">tools.in_use</code> اللي هجرة{' '}
                  <span className="ltr-num font-mono">0010</span> بتضيفه. لحد ما يتطبّق مفيش أداة بتقدر تتعلّم إنها
                  شغّالة، ومفيش شاشة بتعلّمها — فالخانة سايبة فاضية بدل ما تقول «مش مستخدمة» عن حاجة مش معروفة.
                </span>
              </p>
            ) : null}
          </Card>
        </RevealItem>
      </RevealGroup>

      {tool.alternatives.length > 0 ? (
        <RevealBlock>
          <Card>
            <CardHead title={t('tools.alternatives')} sub={String(tool.alternatives.length)} />
            <ul className="flex flex-wrap gap-2">
              {tool.alternatives.map((alt) => (
                <li
                  key={alt}
                  className="rounded-full border border-ink-200 bg-white px-3 py-[6px] text-body text-ink-700"
                >
                  {alt}
                </li>
              ))}
            </ul>
            <p className="mt-3 text-xs leading-relaxed text-ink-500">{t('tools.altNote')}</p>
          </Card>
        </RevealBlock>
      ) : null}

      {inScenarios.length > 0 ? (
        <RevealBlock>
          <Card>
            <CardHead title={t('tools.inScenarios')} sub={String(inScenarios.length)} />
            <ul className="flex flex-col gap-2">
              {inScenarios.map((s) => (
                <li key={s.id}>
                  {/* the query opens the tools page on this scenario, so the link
                      lands on the row it names instead of the first one */}
                  <Link
                    href={`/tools?scenario=${s.id}`}
                    className="flex items-center gap-3 rounded-in border border-ink-150 bg-white px-3 py-2 transition-colors duration-150 ease-brand hover:border-ink-300"
                  >
                    <span className="min-w-0 flex-1 text-body font-medium">{s.name}</span>
                    <span className="shrink-0 font-mono text-mono-lg text-ink-700 tabular-nums">
                      {money0(s.monthlyUsd)}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </Card>
        </RevealBlock>
      ) : null}
    </>
  );
}

/**
 * A label/value row. The design source imported this from a prototype `Bits`
 * collection that was deliberately not landed, so it matches the one the plans
 * and goals pages draw locally.
 *
 * No `dir="ltr"` on the value: `money()` goes through `Intl`, which already emits
 * the marks the string needs, and `direction: ltr` on a block element is the
 * mistake `globals.css` warns about.
 */
function KV({ k, v, mono = false }: { k: string; v: ReactNode; mono?: boolean }): ReactElement {
  return (
    <div className="rule-dotted flex items-baseline justify-between gap-4 py-[7px]">
      <dt className="shrink-0 text-xs text-ink-500">{k}</dt>
      <dd
        className={cn(
          'min-w-0 text-end leading-relaxed',
          mono ? 'font-mono text-mono-lg text-ink-700 tabular-nums' : 'text-xs font-medium text-ink-900',
        )}
      >
        {v}
      </dd>
    </div>
  );
}
