'use client';

import { notFound, useParams } from 'next/navigation';
import type { ReactElement, ReactNode } from 'react';

import { cn } from '@/lib/cn';
import { money } from '@/lib/format';
import { useLabels, usePrefs, useT } from '@/lib/prefs';
import { platformBg } from '@/lib/series';
import { useStudio } from '@/lib/studio/provider';
import { RevealBlock, RevealGroup, RevealItem } from '@/components/motion/Reveal';
import { PageHeader } from '@/components/shell/PageHeader';
import { Button } from '@/components/ui/Button';
import { Callout } from '@/components/ui/Callout';
import { Card, CardHead } from '@/components/ui/Card';
import { Icon } from '@/components/ui/Icon';
import { Tag } from '@/components/ui/Pill';

/**
 * The free-text half of `idea_platforms.details`, keyed by platform.
 *
 * These three strings are the reason this route still reads the table: the studio
 * snapshot's `Idea.platforms` carries `lengthSec` and `bestHour` as NUMBERS, and
 * the rows store prose ("أقل من 60 ثانية", "7–9 مساءً"), so the mapper falls back
 * to its defaults — 60 and 20 — for every row. Rendering those would print the
 * same two invented values on every platform. The words are the data.
 */
export type PlatformNote = {
  length: string | null;
  quota: string | null;
  bestTime: string | null;
};

/**
 * One idea.
 *
 * Everything except the notes above comes from the request-scoped snapshot, so an
 * id that is not in it — deleted, another org's, or past the loader's cap — is a
 * 404 rather than an empty page pretending the idea exists.
 *
 * The only control is the production dialog, and it is the real one: the same
 * overlay the header's production actions open, which calls `startClipJob`. It is
 * labelled as what it does, because nothing in the schema links a clip job back to
 * an idea and a button implying otherwise would be a lie the UI tells.
 */
export function IdeaDetail({ notes }: { notes: Record<string, PlatformNote> }): ReactElement {
  const params = useParams<{ id: string }>();
  const { view, openOverlay } = useStudio();
  const t = useT();
  const L = useLabels();
  const { currency, fx, locale } = usePrefs();

  const idea = view.data.ideas.find((i) => i.id === params.id);
  if (!idea) notFound();

  const fmt = (usd: number): string => money(fx(usd), currency, locale);
  /* Share is optional in `details`, so the whole column is dropped when no row
     carries one — bars at 0% across every platform is a wall of zeroes, not data. */
  const hasShares = idea.platforms.some((p) => p.share > 0);

  return (
    <>
      {/* `back` and `eyebrow` are mutually exclusive in PageHeader — the back link
          wins — so the idea's tag rides in the actions row instead of being passed
          as an eyebrow and silently dropped. */}
      <PageHeader
        title={idea.title}
        back={{ href: '/ideas', label: t('ideas.title') }}
        lede={idea.summary || undefined}
        actions={
          <>
            {idea.hook ? <Tag>{idea.hook}</Tag> : null}
            <Button variant="solid" icon="wand" onClick={() => openOverlay({ kind: 'manualUrl' })}>
              {t('action.startProduction')}
            </Button>
          </>
        }
      />

      {idea.benefit ? (
        <RevealBlock>
          <Callout icon="trending-up" tone="ok" title={t('ideas.benefit')}>
            {idea.benefit}
          </Callout>
        </RevealBlock>
      ) : null}

      <RevealGroup className="grid gap-4 lg:grid-cols-12">
        <RevealItem className="flex lg:col-span-8">
          <Card>
            <CardHead title={t('ideas.perPlatform')} sub={`${idea.platforms.length} منصة`} />
            {/* Rows inside a card are separated by a dotted rule, not boxed — the
                card already is a box. */}
            <ul className="-mt-1 flex flex-col">
              {idea.platforms.map((p) => {
                const note = notes[p.platform];
                const hasNote = note != null && (note.length ?? note.quota ?? note.bestTime) != null;

                return (
                  <li key={p.platform} className="rule-dotted py-[11px]">
                    <div className="flex flex-wrap items-center gap-3">
                      <span
                        aria-hidden
                        className={cn('h-[9px] w-[9px] shrink-0 rounded-full', platformBg(p.platform))}
                      />
                      <span className="shrink-0 text-body font-medium">{L.platform(p.platform)}</span>
                      <Tag>{p.format}</Tag>
                      {hasShares ? (
                        <span className="ms-auto flex min-w-[110px] items-center gap-2">
                          <span className="h-[6px] flex-1 overflow-hidden rounded-full bg-ink-100">
                            <span
                              className={cn('block h-full rounded-full', platformBg(p.platform))}
                              style={{ width: `${p.share}%` }}
                            />
                          </span>
                          <span className="w-[34px] shrink-0 text-end font-mono text-mono-lg text-ink-700 tabular-nums">
                            {p.share}%
                          </span>
                        </span>
                      ) : null}
                    </div>

                    {hasNote ? (
                      <dl className="mt-2 grid grid-cols-2 gap-x-6 gap-y-2 sm:grid-cols-3">
                        {note.length ? <Note k="المدة" v={note.length} /> : null}
                        {note.quota ? <Note k="الكمية" v={note.quota} /> : null}
                        {note.bestTime ? <Note k="أفضل وقت" v={note.bestTime} /> : null}
                      </dl>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          </Card>
        </RevealItem>

        <RevealItem className="flex lg:col-span-4">
          <Card>
            <CardHead title={t('ideas.timingCost')} />
            <dl>
              <KV k={t('ideas.bestWindow')} v={idea.bestWindow || '—'} />
              <KV
                k="التكلفة الشهرية"
                v={
                  /* free is a word, not `$0` — and a range whose ends agree prints once */
                  idea.costMaxUsd === 0 ? (
                    'مجاني'
                  ) : (
                    <span className="ltr-num">
                      {idea.costMinUsd === idea.costMaxUsd
                        ? fmt(idea.costMaxUsd)
                        : `${fmt(idea.costMinUsd)} – ${fmt(idea.costMaxUsd)}`}
                    </span>
                  )
                }
                mono={idea.costMaxUsd !== 0}
              />
              <KV k={t('ideas.platformCount')} v={idea.platforms.length} mono />
            </dl>

            <p className="mt-4 flex items-start gap-2 text-xs leading-relaxed text-ink-500">
              <Icon name="info" size={13} className="mt-[2px] shrink-0" />
              <span>
                هذه الفكرة قراءة فقط — لا يوجد إجراء في الواجهة يعدّلها. و«{t('action.startProduction')}» يفتح نافذة معالجة
                رابط، فالفيديو الذي سيُقطّع لا يُربط بهذه الفكرة في قاعدة البيانات.
              </span>
            </p>
          </Card>
        </RevealItem>
      </RevealGroup>
    </>
  );
}

/** one of the per-platform notes — label above, the row's own words below */
function Note({ k, v }: { k: string; v: string }): ReactElement {
  return (
    <div className="min-w-0">
      <dt className="eyebrow">{k}</dt>
      <dd className="mt-[3px] text-xs leading-relaxed text-ink-700">{v}</dd>
    </div>
  );
}

/** a labelled line inside a card — the dotted rule is the separator, not a box */
function KV({ k, v, mono = false }: { k: string; v: ReactNode; mono?: boolean }): ReactElement {
  return (
    <div className="rule-dotted flex items-baseline justify-between gap-4 py-[7px]">
      <dt className="shrink-0 text-xs text-ink-500">{k}</dt>
      <dd className={cn('min-w-0 truncate text-xs font-medium text-ink-900', mono && 'font-mono tabular-nums')}>{v}</dd>
    </div>
  );
}
