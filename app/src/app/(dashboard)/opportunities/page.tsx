'use client';

import { BUCKET_KEY, IMPACT_KEY, OPPORTUNITY_RULES } from '@/lib/studio/derive';
import { useT } from '@/lib/prefs';
import { useStudio } from '@/lib/studio/provider';
import { RevealGroup, RevealItem } from '@/components/motion/Reveal';
import { PageHeader } from '@/components/shell/PageHeader';
import { Card, CardHead, LinkCard } from '@/components/ui/Card';
import { Icon } from '@/components/ui/Icon';
import { StatusPill } from '@/components/ui/Pill';
import { Empty, ErrorState, Loading, SkelBlock } from '@/components/ui/States';
import { BUCKETS, BUCKET_ICON, BUCKET_TONE, IMPACT_TONE } from './buckets';

/**
 * Opportunities — the output of a rules engine, not a list somebody wrote.
 *
 * Eight independent rules read the same request-scoped snapshot; each fires or
 * stays quiet, and none of them knows about the others. That is what separates
 * this from a recommendations panel: when the underlying condition goes away the
 * card goes away, and nobody has to remember to delete it.
 *
 * Every control on this page is navigation to the screen that can actually fix
 * the condition — `o.href` comes from the rule that fired. There is nothing here
 * that reports success without doing anything, because there is nothing here
 * that acts.
 */
export default function OpportunitiesPage() {
  const { view, stateOf, retry } = useStudio();
  const t = useT();
  const list = view.opportunities;
  const state = stateOf('opportunities');

  return (
    <>
      <PageHeader
        title={t('opps.title')}
        lede={t('opps.lede', { total: OPPORTUNITY_RULES.length, n: list.length })}
      />

      {state === 'loading' ? (
        <Loading label={t('opps.title')}>
          <SkelBlock className="h-[84px] w-full" />
          <SkelBlock className="h-[84px] w-full" />
          <SkelBlock className="h-[84px] w-full" />
        </Loading>
      ) : state === 'error' ? (
        <ErrorState
          headline={t('opps.title')}
          cause="مقدرناش نقرأ بيانات المؤسسة، فمحرّك القواعد مالوش مدخل يشتغل عليه."
          onRetry={retry}
        />
      ) : state === 'empty' ? (
        /* Not a bare zero: every rule being quiet is the good outcome, and the
           copy has to say so or the page reads as broken. */
        <Empty icon="check-circle" headline={t('opps.empty')} body={t('opps.emptyBody')} />
      ) : (
        <RevealGroup className="flex flex-col gap-6">
          {BUCKETS.map((bucket) => {
            const rows = list.filter((o) => o.bucket === bucket);
            if (rows.length === 0) return null;

            return (
              <RevealItem key={bucket}>
                <section>
                  <h2 className="mb-3 flex items-center gap-2">
                    <StatusPill tone={BUCKET_TONE[bucket]} icon={BUCKET_ICON[bucket]}>
                      {t(BUCKET_KEY[bucket])}
                    </StatusPill>
                    <span className="font-mono text-mono-sm tabular-nums text-ink-500">{rows.length}</span>
                  </h2>

                  <ul className="flex flex-col gap-2">
                    {rows.map((o) => (
                      <li key={o.id} className="flex">
                        {/* the whole row is the link, so there is no second
                            target to miss — see the note on LinkCard */}
                        <LinkCard
                          href={o.href}
                          label={t(o.titleKey, o.params)}
                          className="gap-3 sm:flex-row sm:items-center"
                        >
                          <span className="min-w-0 flex-1">
                            <span className="block text-card font-semibold">{t(o.titleKey, o.params)}</span>
                            <span className="mt-1 block text-body leading-relaxed text-ink-600">
                              {t(o.whyKey, o.params)}
                            </span>
                          </span>

                          <span className="flex shrink-0 items-center gap-3">
                            {/* the word already names the level, and the tone's
                                default glyph (info/minus/clock) would say
                                something else entirely */}
                            <StatusPill tone={IMPACT_TONE[o.impact]} icon={false}>
                              {t('opps.impact', { v: t(IMPACT_KEY[o.impact]) })}
                            </StatusPill>
                            <span className="flex items-center gap-1 text-body font-medium group-hover/card:text-brand-600">
                              {t(o.actionKey)}
                              <Icon name="chevron-left" size={12} className="ltr:rotate-180" />
                            </span>
                          </span>
                        </LinkCard>
                      </li>
                    ))}
                  </ul>
                </section>
              </RevealItem>
            );
          })}
        </RevealGroup>
      )}

      <Card>
        <CardHead title={t('opps.how')} sub={t('unit.rule', { n: OPPORTUNITY_RULES.length })} />
        <p className="max-w-prose text-body leading-relaxed text-ink-600">{t('opps.howBody')}</p>
        <p className="mt-3 flex max-w-prose items-start gap-2 text-xs leading-relaxed text-ink-500">
          <Icon name="info" size={13} className="mt-[2px] shrink-0" />
          {t('opps.noDismiss')}
        </p>
      </Card>
    </>
  );
}
