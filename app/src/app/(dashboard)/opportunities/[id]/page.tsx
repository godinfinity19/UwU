'use client';

import { notFound, useParams } from 'next/navigation';
import type { ReactNode } from 'react';

import { cn } from '@/lib/cn';
import { BUCKET_KEY, IMPACT_KEY } from '@/lib/studio/derive';
import { useT } from '@/lib/prefs';
import { useStudio } from '@/lib/studio/provider';
import { PageHeader } from '@/components/shell/PageHeader';
import { ButtonLink } from '@/components/ui/Button';
import { Callout } from '@/components/ui/Callout';
import { Card, CardHead } from '@/components/ui/Card';
import { StatusPill } from '@/components/ui/Pill';
import { BUCKET_ICON, BUCKET_TONE } from '../buckets';

/**
 * One opportunity, read out of the same derived array the list renders.
 *
 * There is no row to fetch: the id addresses a rule *result*, so a card whose
 * condition has since been resolved genuinely no longer exists and 404 is the
 * honest answer — not an empty detail page for a problem that went away.
 */
export default function OpportunityDetailPage() {
  const params = useParams<{ id: string }>();
  const { view } = useStudio();
  const t = useT();

  const op = view.opportunities.find((o) => o.id === params.id);
  if (!op) notFound();

  return (
    <>
      <PageHeader
        title={t(op.titleKey, op.params)}
        back={{ href: '/opportunities', label: t('opps.title') }}
        actions={
          <>
            <StatusPill tone={BUCKET_TONE[op.bucket]} icon={BUCKET_ICON[op.bucket]}>
              {t(BUCKET_KEY[op.bucket])}
            </StatusPill>
            {/* the rule that fired chose this destination — the button is
                navigation to the screen that can end the condition */}
            <ButtonLink href={op.href} variant="solid">
              {t(op.actionKey)}
            </ButtonLink>
          </>
        }
      />

      <Callout icon="info" tone="info" title={t('opps.why')}>
        {t(op.whyKey, op.params)}
      </Callout>

      <Card>
        <CardHead title={t('action.details')} />
        <dl>
          <Row
            k={t('opps.category')}
            v={
              <StatusPill tone={BUCKET_TONE[op.bucket]} icon={BUCKET_ICON[op.bucket]}>
                {t(BUCKET_KEY[op.bucket])}
              </StatusPill>
            }
          />
          <Row k={t('opps.expectedImpact')} v={t(IMPACT_KEY[op.impact])} />
          <Row k={t('opps.theAction')} v={t(op.actionKey)} />
          {/* rule ids are Latin identifiers, so the run is isolated */}
          <Row k={t('opps.id')} v={<span className="ltr">{op.id}</span>} mono />
        </dl>
        <p className="mt-3 max-w-prose text-xs leading-relaxed text-ink-500">{t('opps.noDismiss')}</p>
      </Card>
    </>
  );
}

/** one labelled fact, on the dotted rule every key/value list in the app uses */
function Row({ k, v, mono = false }: { k: string; v: ReactNode; mono?: boolean }) {
  return (
    <div className="rule-dotted flex items-baseline justify-between gap-3 py-[7px]">
      <dt className="text-xs text-ink-500">{k}</dt>
      <dd className={cn('min-w-0 text-end', mono ? 'font-mono text-mono-lg text-ink-700' : 'text-body text-ink-900')}>
        {v}
      </dd>
    </div>
  );
}
