'use client';

import type { ReactElement } from 'react';

import { cn } from '@/lib/cn';
import { money } from '@/lib/format';
import { useLabels, usePrefs, useT } from '@/lib/prefs';
import { platformBg } from '@/lib/series';
import { useStudio } from '@/lib/studio/provider';
import type { Idea } from '@/lib/types';
import { RevealGroup, RevealItem } from '@/components/motion/Reveal';
import { PageHeader } from '@/components/shell/PageHeader';
import { Card, CardHead, LinkCard } from '@/components/ui/Card';
import { Icon } from '@/components/ui/Icon';
import { Tag } from '@/components/ui/Pill';
import { Empty, ErrorState, Loading, SkelBlock } from '@/components/ui/States';

/**
 * The ideas library — read-only by construction.
 *
 * Every row comes from the one request-scoped snapshot the dashboard layout
 * loads, so this page fetches nothing: `ideas` and `idea_platforms` are already
 * mapped, org-scoped and contract-checked by `loadStudioData`. A second query
 * here would be the same rows again, one round trip later, with a second chance
 * to disagree with the overview's ideas card.
 *
 * There is no create/edit action anywhere in the product, so this page ships no
 * form and no button that pretends there is one — the provenance card at the
 * bottom says where ideas actually come from instead.
 */
export default function IdeasPage(): ReactElement {
  const { view, stateOf, retry } = useStudio();
  const t = useT();
  const L = useLabels();
  const { currency, fx, locale } = usePrefs();

  const ideas = view.data.ideas;
  const state = stateOf('ideas');
  const fmt = (usd: number): string => money(fx(usd), currency, locale);

  return (
    <>
      <PageHeader
        title={t('ideas.title')}
        lede={t('ideas.lede')}
        actions={ideas.length > 0 ? <Tag>{ideas.length} فكرة</Tag> : undefined}
      />

      {state === 'loading' ? (
        <Loading label={t('ideas.title')}>
          <div className="grid gap-4 lg:grid-cols-2">
            <SkelBlock className="h-[196px] w-full" />
            <SkelBlock className="h-[196px] w-full" />
            <SkelBlock className="h-[196px] w-full" />
            <SkelBlock className="h-[196px] w-full" />
          </div>
        </Loading>
      ) : state === 'error' ? (
        <ErrorState
          headline={t('ideas.title')}
          cause="مقدرناش نقرأ جدول الأفكار من قاعدة البيانات."
          onRetry={retry}
        />
      ) : state === 'empty' ? (
        <Empty
          icon="ideas"
          headline={t('ideas.empty')}
          body={t('ideas.emptyBody')}
          action={{ label: t('action.openProfile'), href: '/profile' }}
        />
      ) : (
        <RevealGroup className="grid gap-4 lg:grid-cols-2">
          {ideas.map((idea) => (
            <RevealItem key={idea.id} className="flex">
              {/* the whole card is the link, so there is no second target to
                  miss — see the note on LinkCard */}
              <LinkCard href={`/ideas/${idea.id}`} label={idea.title} className="gap-3">
                <span className="flex items-start justify-between gap-3">
                  <span className="min-w-0">
                    <span className="block text-card font-semibold">{idea.title}</span>
                    {idea.hook ? <span className="mt-1 block text-body text-ink-600">{idea.hook}</span> : null}
                  </span>
                  {/* a chevron is a physical glyph, so it is rotated for LTR
                      rather than swapped for a different icon */}
                  <Icon
                    name="chevron-left"
                    size={14}
                    className="mt-1 shrink-0 text-ink-500 group-hover/card:text-brand-600 ltr:rotate-180"
                  />
                </span>

                {idea.summary ? (
                  <span className="line-clamp-2 text-xs leading-relaxed text-ink-500">{idea.summary}</span>
                ) : null}

                <span className="mt-auto flex flex-wrap items-center gap-2 pt-2">
                  {idea.platforms.map((p) => (
                    <span
                      key={p.platform}
                      className="flex items-center gap-[5px] rounded-sm border border-ink-150 bg-ink-50 px-[6px] py-[2px] text-xs text-ink-600"
                    >
                      <span aria-hidden className={cn('h-[6px] w-[6px] rounded-full', platformBg(p.platform))} />
                      {L.platform(p.platform)}
                      {/* the share is only printed when the row carries one — a
                          chip reading "· 0%" is the mapper's default, not a fact */}
                      {p.share > 0 ? (
                        <span className="ltr-num font-mono text-mono-sm tabular-nums">{p.share}%</span>
                      ) : null}
                    </span>
                  ))}
                </span>

                <span className="flex flex-wrap items-center gap-2 border-t border-ink-150 pt-3">
                  {idea.bestWindow ? <Tag>{idea.bestWindow}</Tag> : null}
                  <span className="ms-auto flex items-center">
                    <Cost idea={idea} fmt={fmt} />
                  </span>
                </span>
              </LinkCard>
            </RevealItem>
          ))}
        </RevealGroup>
      )}

      {/* Renders in every state on purpose: when the list is short or empty, the
          reason is the first thing worth reading. */}
      <Card>
        <CardHead title="من فين بتيجي الأفكار" sub="قراءة فقط" />
        <p className="max-w-prose text-body leading-relaxed text-ink-600">
          الأفكار بتتقري من جدولين في قاعدة البيانات — <code className="ltr-num font-mono">ideas</code> و
          <code className="ltr-num font-mono">idea_platforms</code> — ومفيش إجراء في الواجهة بيضيف فكرة أو
          بيعدّلها. لما الإجراء ده يتنفّذ، الزر هيظهر هنا.
        </p>
        <p className="mt-3 flex max-w-prose items-start gap-2 text-xs leading-relaxed text-ink-500">
          <Icon name="info" size={13} className="mt-[2px] shrink-0" />
          <span>
            الفكرة اللي ملهاش ولا صف منصة واحد مبتتعرضش هنا — فكرة مالهاش منصة تتنشر عليها مفيش منها تنفيذ. فالعدد
            فوق ممكن يطلع أقل من عدد الصفوف في الجدول، وده مقصود.
          </span>
        </p>
      </Card>
    </>
  );
}

/**
 * The monthly cost.
 *
 * Free is a word, not `$0` — and when the two ends of the range agree it prints
 * once, because "$20 – $20" reads as a bug in the formatter.
 */
function Cost({ idea, fmt }: { idea: Idea; fmt: (usd: number) => string }): ReactElement {
  if (idea.costMaxUsd === 0) return <span className="text-xs text-ink-600">مجاني</span>;

  const single = idea.costMinUsd === idea.costMaxUsd;
  return (
    <span className="ltr-num font-mono text-mono-lg text-ink-700 tabular-nums">
      {single ? fmt(idea.costMaxUsd) : `${fmt(idea.costMinUsd)} – ${fmt(idea.costMaxUsd)}`}
    </span>
  );
}
