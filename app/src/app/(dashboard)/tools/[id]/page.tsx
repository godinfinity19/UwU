'use client';

import Link from 'next/link';
import { notFound, useParams } from 'next/navigation';
import type { ReactElement } from 'react';

import { cn } from '@/lib/cn';
import { money } from '@/lib/format';
import { usePrefs, useT } from '@/lib/prefs';
import { useStudio } from '@/lib/studio/provider';
import { RevealBlock, RevealGroup, RevealItem } from '@/components/motion/Reveal';
import { PageHeader } from '@/components/shell/PageHeader';
import { ButtonLink } from '@/components/ui/Button';
import { Callout } from '@/components/ui/Callout';
import { CapabilityNote } from '@/components/ui/Capability';
import { Card, CardHead } from '@/components/ui/Card';
import { Icon } from '@/components/ui/Icon';
import { IntegrationBadge, KIND_SUB, Provenance, integrationOf } from '../tools-client';

/**
 * One tool: what it does for this system, what could be built with it, and —
 * last — what to budget for it.
 *
 * The order is the argument. This page used to open on the price as a KPI,
 * which turned a research row into a product listing; the catalogue's job is
 * build-vs-buy research, and nothing in this product purchases, activates or
 * meters a tool. So the integration story leads, and the price sits in a card
 * of its own labelled as a planning reference.
 *
 * `tools.in_use` is rendered nowhere on this page. The column has no writer —
 * no screen sets it and migration 0010 is what adds it — so a pill reading it
 * would report a database default as a fact about the stack. The one place it
 * survives is the cost reference on the index page, where it is labelled as a
 * flag, not a state.
 *
 * A client route because the row comes from the request-level snapshot the
 * dashboard layout already loaded — reading `tools` again on the server would
 * be a second source of truth for the same row. `tools` is a *required* read,
 * so it never degrades to empty the way `plans` and `goals` do: an id that is
 * not in the snapshot is a genuinely wrong address, and a bare 404 is the
 * correct answer.
 *
 * Nothing here writes. The only actions are real navigations: the app route
 * where the wiring is managed, and the tool's own website.
 */
export default function ToolPage(): ReactElement {
  const params = useParams<{ id: string }>();
  const { view } = useStudio();
  const { currency, fx, locale } = usePrefs();
  const t = useT();

  const tool = view.data.tools.find((x) => x.id === params.id);
  if (!tool) notFound();

  const integration = integrationOf(tool);
  const free = tool.priceMinUsd === 0 && tool.priceMaxUsd === 0;
  const isRange = !free && tool.priceMinUsd !== tool.priceMaxUsd;
  const money0 = (usd: number): string => money(fx(usd), currency, locale);

  /* Wired rows carry the route where their wiring lives; a connectable row
     without one still gets a real door, because n8n — managed from the
     connections page — is how every public interface is reached. A reference
     row gets no link at all: there is nothing in this app to open for it. */
  const wiringHref =
    integration.href ?? (integration.kind === 'connectable' ? '/connections' : undefined);
  const wiringLabel = integration.hrefLabel ?? t('action.openConnections');

  /* Real once `cost_scenarios.items` carries tool ids; today it holds priced line
     objects, so this resolves to nothing and the panel simply does not render —
     which is the point of computing it rather than hard-coding a box. */
  const inScenarios = view.data.scenarios.filter((s) => s.toolIds.includes(tool.id));

  return (
    <>
      <PageHeader
        title={tool.name}
        back={{ href: '/tools', label: 'الأدوات والتكامل' }}
        eyebrow={tool.category}
        lede={tool.purpose || undefined}
        actions={<IntegrationBadge kind={integration.kind} />}
      />

      <RevealGroup className="grid gap-4 lg:grid-cols-12">
        <RevealItem className="flex lg:col-span-7">
          <Card>
            <CardHead title="موقعها من هذا النظام" sub={KIND_SUB[integration.kind]} />

            <p className="max-w-prose text-body leading-relaxed text-ink-700">{integration.role}</p>

            {/* The connection claim made concrete: the door is a workflow node,
                not a switch in this app — saying so here keeps the link honest. */}
            {integration.kind === 'connectable' ? (
              <p className="mt-3 max-w-prose text-body leading-relaxed text-ink-600">
                طريق الوصل هو n8n: عقدة HTTP داخل مسار العمل تستدعي واجهة الأداة مباشرة. لا يوجد زر تفعيل في هذا التطبيق
                — الوصل خطوة تُبنى في المسار.
              </p>
            ) : null}

            {tool.whenNeeded ? (
              <div className="mt-4">
                <p className="eyebrow">متى تحتاجها</p>
                <p className="mt-2 max-w-prose text-body leading-relaxed text-ink-600">{tool.whenNeeded}</p>
              </div>
            ) : null}

            {tool.note ? (
              <div className="mt-4">
                <Callout icon="info" tone="info">
                  {tool.note}
                </Callout>
              </div>
            ) : null}

            {/* For the AI providers the wiring claim is not a judgement call:
                the capability registry — the same source the settings page
                reads — states how finished it is, so its text renders here. */}
            {integration.capabilityId ? (
              <div className="mt-4">
                <CapabilityNote id={integration.capabilityId} />
              </div>
            ) : null}

            {wiringHref ? (
              <div className="mt-4">
                <ButtonLink href={wiringHref} variant="outline" icon="link">
                  {wiringLabel}
                </ButtonLink>
              </div>
            ) : null}

            <div className="mt-4">
              <Provenance>
                تصنيف الوصل مكتوب في شفرة هذه الصفحات ومطابَق باسم الأداة، إذ لا يحمل جدول{' '}
                <code className="ltr-num font-mono">tools</code> عمودًا يصف الوصل — والاسم غير المعروف يُعرض كمرجع بدل أن
                يُدّعى عنه شيء.
              </Provenance>
            </div>
          </Card>
        </RevealItem>

        <RevealItem className="flex lg:col-span-5">
          <Card>
            <CardHead title="سعر مرجعي" sub="للتخطيط فقط" />
            <p className={cn('text-stat font-bold tabular-nums', free && 'text-success-ink')}>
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
                <span>
                  الحد الأدنى هو الطبقة المجانية أو أرخص خطة، والحد الأعلى هو الاستخدام الجاد — الرقم الفعلي يقع بينهما
                  حسب الحجم.
                </span>
              </p>
            ) : null}

            <div className="mt-3">
              <Provenance>
                رقم كتالوج للموازنة، لا فاتورة — لا يشتري هذا النظام الأداة ولا يفعّلها من هذه الصفحة.
              </Provenance>
            </div>

            {/* The one external action on the page, and it is a real one. Not a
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
            <p className="mt-3 text-xs leading-relaxed text-ink-500">
              تُذكر البدائل لإبقاء قرار «نبني أم نشتري» مفتوحًا — قائمة مقارنة، لا عرض شراء.
            </p>
          </Card>
        </RevealBlock>
      ) : null}

      {inScenarios.length > 0 ? (
        <RevealBlock>
          <Card>
            <CardHead title="ضمن سيناريوهات الميزانية" sub={String(inScenarios.length)} />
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
            <p className="mt-3 text-xs leading-relaxed text-ink-500">الرقم أمام كل سيناريو هو سقفه الشهري.</p>
          </Card>
        </RevealBlock>
      ) : null}
    </>
  );
}
