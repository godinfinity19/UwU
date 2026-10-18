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
        back={{ href: '/tools', label: 'Tools & Integrations' }}
        eyebrow={tool.category}
        lede={tool.purpose || undefined}
        actions={<IntegrationBadge kind={integration.kind} />}
      />

      <RevealGroup className="grid gap-4 lg:grid-cols-12">
        <RevealItem className="flex lg:col-span-7">
          <Card>
            <CardHead title="Role in this system" sub={KIND_SUB[integration.kind]} />

            <p className="max-w-prose text-body leading-relaxed text-ink-700">{integration.role}</p>

            {/* The connection claim made concrete: the door is a workflow node,
                not a switch in this app — saying so here keeps the link honest. */}
            {integration.kind === 'connectable' ? (
              <p className="mt-3 max-w-prose text-body leading-relaxed text-ink-600">
                Integration runs through n8n: an HTTP Request node inside the workflow calls the tool&apos;s API directly. There is no activation toggle in this app — the connection is built as a workflow step.
              </p>
            ) : null}

            {tool.whenNeeded ? (
              <div className="mt-4">
                <p className="eyebrow">When you need it</p>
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
                Integration classifications are defined in code and matched by tool name, since the{' '}
                <code className="ltr-num font-mono">tools</code> table has no column describing connection status — unrecognized names are shown as reference items rather than making an unverified claim.
              </Provenance>
            </div>
          </Card>
        </RevealItem>

        <RevealItem className="flex lg:col-span-5">
          <Card>
            <CardHead title="Reference Price" sub="For planning only" />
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
                  The minimum reflects the free tier or entry plan, and the ceiling reflects production usage — actual cost falls between them based on volume.
                </span>
              </p>
            ) : null}

            <div className="mt-3">
              <Provenance>
                A catalog figure for budgeting, not an invoice — this system neither purchases nor activates the tool from this page.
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
                Visit website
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
              Alternatives are listed to keep build-vs-buy decisions open — a comparison reference, not a store listing.
            </p>
          </Card>
        </RevealBlock>
      ) : null}

      {inScenarios.length > 0 ? (
        <RevealBlock>
          <Card>
            <CardHead title="Included in budget scenarios" sub={String(inScenarios.length)} />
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
            <p className="mt-3 text-xs leading-relaxed text-ink-500">The figure next to each scenario is its monthly ceiling.</p>
          </Card>
        </RevealBlock>
      ) : null}
    </>
  );
}
