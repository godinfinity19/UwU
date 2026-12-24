'use client';

import { useState } from 'react';

import type { ActionResult } from '@/lib/action-result';
import type { HeldInstall, Holding } from '@/lib/entitlements/holdings';
import { fullDate } from '@/lib/format';
import type { Locale } from '@/lib/i18n';
import { useRole } from '@/lib/org/role-context';
import { can } from '@/lib/org/types';
import { useLocale, useT } from '@/lib/prefs';
import type { TemplateId } from '@/lib/templates/catalog';
import { useWork } from '@/lib/use-work';
import { Callout } from '@/components/ui/Callout';
import { Card, CardHead } from '@/components/ui/Card';
import { StatusPill } from '@/components/ui/Pill';
import { UndoButton } from '@/components/ui/UndoButton';

import { removeHeldWorkflow } from './actions';
import type { RightsShown } from './rights';

/**
 * What the organization holds, and what is about to change in it (W-222 (h)). Everyone on the team reads it; only who
 * manages billing is offered to remove a workflow, by the rule the action refuses by. It never says a price: what was
 * paid is the payment source's to say, and none exists.
 */
export function RightsSection({ rights }: { rights: Exclude<RightsShown, null> }) {
  const t = useT();
  const mayChoose = can(useRole(), 'billing.manage');
  const [result, setResult] = useState<ActionResult | null>(null);
  const [, start] = useWork();
  const remove: Remove = (id, onRefused) =>
    start(async () => {
      const answer = await removeHeldWorkflow(id);
      setResult(answer);
      if (!answer.ok) onRefused();
    });

  return (
    <Card>
      <CardHead title={t('bill.rights.title')} />
      <div role="status">
        {result === null ? null : (
          <div className="mb-3">
            <Callout tone={result.ok ? 'ok' : 'bad'} icon={result.ok ? 'check' : 'alert'}>
              {t(result.key, result.params)}
            </Callout>
          </div>
        )}
      </div>
      <div className="flex flex-col gap-3">
        {rights === 'unread' ? (
          <Callout tone="warn" icon="alert">
            {t('bill.rights.unread')}
          </Callout>
        ) : (
          rights.map((holding) => <HoldingTile key={holding.grant} holding={holding} onRemove={mayChoose ? remove : null} />)
        )}
      </div>
    </Card>
  );
}

type Remove = (id: string, onRefused: () => void) => void;
/** `null` for a role that may not remove a workflow, which is then offered nothing */
type Removable = { readonly onRemove: Remove | null };

const dateOf = (at: number, locale: Locale): string => fullDate(new Date(at).toISOString(), locale);

function useProductNames(): (products: readonly TemplateId[]) => string {
  const t = useT();
  const locale = useLocale();
  return (products) => new Intl.ListFormat(locale, { style: 'long', type: 'conjunction' }).format(products.map((product) => t(`tpl.${product}.name`)));
}

function HoldingTile({ holding, onRemove }: { holding: Holding } & Removable) {
  const t = useT();
  const locale = useLocale();
  const namesOf = useProductNames();
  const { allowance, products, endsAt, used, installs, coming } = holding;
  return (
    <article className="glass-tile flex flex-col gap-3 rounded-in p-4">
      <header className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h3 className="text-body font-semibold text-ink-900">{t(allowance === null ? 'bill.rights.products' : 'bill.rights.package')}</h3>
        <p className="text-xs text-ink-600">{endsAt === null ? t('bill.rights.noEnd') : t('bill.rights.until', { date: dateOf(endsAt, locale) })}</p>
      </header>
      <div className="flex flex-col gap-1 text-xs text-ink-600">
        {products.length > 0 ? <p>{t('bill.rights.gives', { products: namesOf(products) })}</p> : null}
        {allowance === null ? null : <p>{t('bill.rights.tier', { tier: t(`bill.tier.${allowance.ceiling}`) })}</p>}
        <p>
          {t('bill.rights.reference')} <span className="ltr-num break-all font-mono text-mono-sm">{holding.grant}</span>
        </p>
      </div>
      {allowance === null ? null : <UnitsMeter used={used} units={allowance.units} />}
      {coming === null ? null : <ComingChange holding={holding} coming={coming} mayChoose={onRemove !== null} />}
      <HeldWorkflows installs={installs} pausesAt={coming?.at ?? null} onRemove={onRemove} />
    </article>
  );
}

function UnitsMeter({ used, units }: { used: number; units: number }) {
  const t = useT();
  const words = t('bill.rights.used', { used, units });
  // paused workflows keep their units, so a smaller package can hold more than it has
  const share = units === 0 ? 100 : Math.min(100, (used / units) * 100);
  return (
    <div className="flex flex-col gap-1.5">
      <p className="text-xs font-medium text-ink-800">{words}</p>
      <div aria-hidden className="h-1.5 overflow-hidden rounded-full bg-ink-900/10">
        <div className="h-full rounded-full bg-brand-mark" style={{ inlineSize: `${share}%` }} />
      </div>
    </div>
  );
}

function ComingChange({ holding, coming, mayChoose }: { holding: Holding; coming: NonNullable<Holding['coming']>; mayChoose: boolean }) {
  const t = useT();
  const locale = useLocale();
  const namesOf = useProductNames();
  const mustChoose = holding.installs.some((install) => install.pauses);
  const namesProducts = holding.products.length > 0 || coming.products.length > 0;
  return (
    <Callout tone={mustChoose ? 'warn' : 'info'} icon="clock" title={t('bill.rights.changes', { date: dateOf(coming.at, locale) })}>
      {holding.allowance === null && coming.allowance === null ? null : (
        <p>{t('bill.rights.changes.units', { units: coming.allowance?.units ?? 0 })}</p>
      )}
      {coming.allowance === null ? null : <p>{t('bill.rights.changes.tier', { tier: t(`bill.tier.${coming.allowance.ceiling}`) })}</p>}
      {namesProducts ? (
        <p>{t('bill.rights.changes.products', { products: coming.products.length > 0 ? namesOf(coming.products) : t('bill.rights.none') })}</p>
      ) : null}
      {mustChoose ? <p className="mt-1">{t('bill.rights.choose')}</p> : null}
      {mustChoose && !mayChoose ? <p className="mt-1">{t('bill.rights.choose.other')}</p> : null}
    </Callout>
  );
}

function HeldWorkflows({ installs, pausesAt, onRemove }: { installs: readonly HeldInstall[]; pausesAt: number | null } & Removable) {
  const t = useT();
  if (installs.length === 0) return <p className="text-xs text-ink-600">{t('bill.rights.noWorkflows')}</p>;
  return (
    <>
      <ul aria-label={t('bill.rights.workflows')} className="flex flex-col">
        {installs.map((install) => (
          <HeldWorkflow key={install.id} install={install} pausesAt={pausesAt} onRemove={onRemove} />
        ))}
      </ul>
      {installs.some((install) => !install.runs) ? <p className="text-xs leading-relaxed text-ink-600">{t('bill.rights.pausedMeans')}</p> : null}
    </>
  );
}

function HeldWorkflow({ install, pausesAt, onRemove }: { install: HeldInstall; pausesAt: number | null } & Removable) {
  const t = useT();
  // a button that waited out its undo says "Removed" from then on, so a refusal puts a new one in its place
  const [refusals, setRefusals] = useState(0);
  const name = t(`tpl.${install.product}.name`);
  return (
    <li className="rule-dotted flex flex-wrap items-center gap-x-3 gap-y-2 py-3">
      {/* a line of its own on a phone: a long state beside it would leave the name a letter wide */}
      <div className="min-w-0 basis-full sm:flex-1 sm:basis-0">
        <p className="break-words text-body font-medium text-ink-900">{name}</p>
        {install.units > 0 ? <p className="text-xs text-ink-600">{t('bill.rights.holds', { units: install.units })}</p> : null}
      </div>
      <InstallState install={install} pausesAt={pausesAt} />
      {onRemove === null ? null : (
        <UndoButton
          key={refusals}
          label={t('action.remove')}
          doneLabel={t('undo.removed')}
          icon="trash"
          tone="danger"
          context={name}
          onCommit={() => onRemove(install.id, () => setRefusals((n) => n + 1))}
        />
      )}
    </li>
  );
}

function InstallState({ install, pausesAt }: { install: HeldInstall; pausesAt: number | null }) {
  const t = useT();
  const locale = useLocale();
  if (!install.runs) return <StatusPill tone="muted">{t('bill.rights.paused')}</StatusPill>;
  if (install.pauses && pausesAt !== null) {
    return (
      <StatusPill tone="warn" icon="clock">
        {t('bill.rights.pauses', { date: dateOf(pausesAt, locale) })}
      </StatusPill>
    );
  }
  return <StatusPill tone="ok">{t('bill.rights.active')}</StatusPill>;
}
