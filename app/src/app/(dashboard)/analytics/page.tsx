'use client';

import { useEffect, useMemo, useState, type ReactElement, type ReactNode } from 'react';

import { ANALYTICS_CAPABILITY, capability } from '@/lib/capability';
import { cn } from '@/lib/cn';
import { compact, duration, group, shortDate, weekdayLabels } from '@/lib/format';
import { usePrefs, useLabels, useT } from '@/lib/prefs';
import { SERIES_HEX, platformBg } from '@/lib/series';
import { useStudio } from '@/lib/studio/provider';
import { PLATFORMS, type Platform } from '@/lib/types';
import { RevealBlock, RevealGroup, RevealItem } from '@/components/motion/Reveal';
import { PageHeader } from '@/components/shell/PageHeader';
import { Card, CardHead } from '@/components/ui/Card';
import { CapabilityBadge, CapabilityNote } from '@/components/ui/Capability';
import { Icon } from '@/components/ui/Icon';
import { StatusPill } from '@/components/ui/Pill';
import { Segmented } from '@/components/ui/Segmented';
import { Empty, ErrorState, SkelBlock } from '@/components/ui/States';
import { Uwu, type UwuState } from '@/components/uwu/Uwu';
import { Heatmap } from '@/components/ui/charts/Heatmap';
import { Sparkline } from '@/components/ui/charts/Sparkline';
import { useSeriesHover } from '@/components/ui/charts/useSeriesHover';

const VIRALITY_BANDS = [
  { label: '0–20', min: 0, max: 20 },
  { label: '20–40', min: 20, max: 40 },
  { label: '40–60', min: 40, max: 60 },
  { label: '60–80', min: 60, max: 80 },
  { label: '80–100', min: 80, max: 101 },
] as const;

const TOP_LIMIT = 5;
const MEASURE_HEX = SERIES_HEX[2];

export default function AnalyticsPage(): ReactElement {
  const { view, stateOf, retry } = useStudio();
  const L = useLabels();
  const t = useT();
  const { locale } = usePrefs();
  const [scope, setScope] = useState<'all' | Platform>('all');
  const [mascotState, setMascotState] = useState<UwuState>('results');

  const state = stateOf('analytics');
  const loading = state === 'loading';

  useEffect(() => {
    setMascotState('results');
    const timer = window.setTimeout(() => {
      setMascotState('welcome');
    }, 4000);
    return () => window.clearTimeout(timer);
  }, [scope]);

  const published = useMemo(() => view.data.posts.filter((p) => p.status === 'published'), [view.data.posts]);
  const posts = useMemo(
    () => (scope === 'all' ? published : published.filter((p) => p.platform === scope)),
    [published, scope],
  );

  const views = posts.reduce((a, p) => a + (p.views ?? 0), 0);
  const likes = posts.reduce((a, p) => a + (p.likes ?? 0), 0);
  const comments = posts.reduce((a, p) => a + (p.comments ?? 0), 0);
  const measured = posts.filter((p) => p.views !== null).length;

  const { ref, index, onPointerMove, onPointerLeave } = useSeriesHover(view.publishing.trend.length);
  const labels = weekdayLabels(locale);
  const dayLabels = view.publishing.trendLabels.map((k) => shortDate(k, locale));

  const top = useMemo(
    () =>
      [...posts]
        .filter((p) => p.likes !== null)
        .sort((a, b) => (b.likes ?? 0) + (b.comments ?? 0) * 3 - ((a.likes ?? 0) + (a.comments ?? 0) * 3))
        .slice(0, TOP_LIMIT),
    [posts],
  );

  const topClips = useMemo(
    () => [...view.clips.all].sort((a, b) => b.viralityScore - a.viralityScore).slice(0, TOP_LIMIT),
    [view.clips.all],
  );

  const avgCutSec = useMemo(() => {
    if (view.clips.total === 0) return 0;
    const total = view.clips.all.reduce((a, c) => a + (c.endSec - c.startSec), 0);
    return Math.round(total / view.clips.total);
  }, [view.clips.all, view.clips.total]);

  const measurable = published.length > 0;
  const scopeCap = scope === 'all' ? null : capability(ANALYTICS_CAPABILITY[scope]);

  if (state === 'error') {
    return (
      <>
        <PageHeader title={t('nav.analytics')} />
        <ErrorState cause="Could not load published post rows and analytics metrics." onRetry={retry} escalated />
      </>
    );
  }

  return (
    <>
      <PageHeader title={t('nav.analytics')} lede="Verified platform metrics — and anything unmeasured is explicitly marked as unmeasured." />

      <RevealBlock>
        <div className="flex flex-col items-center justify-between gap-4 rounded-card border border-ink-150 bg-white p-4 shadow-card sm:flex-row">
          <div className="flex items-center gap-4">
            <div className="shrink-0 rounded-card bg-paper p-2">
              <Uwu
                state={loading ? 'working' : mascotState}
                size={112}
                label="Analytics report ready"
              />
            </div>
            <div>
              <StatusPill tone="ok">Live Performance Report</StatusPill>
              <p className="mt-1.5 text-sub font-bold text-ink-900">
                Unified performance view across published posts and clips
              </p>
              <p className="mt-0.5 text-xs text-ink-600">
                Displays verified metrics returned by connected platforms and highlights measurement coverage per channel.
              </p>
            </div>
          </div>

          <Segmented<'all' | Platform>
            label="Analytics Scope"
            grow={false}
            value={scope}
            onChange={setScope}
            items={[
              { key: 'all' as const, label: 'All Platforms' },
              ...PLATFORMS.map((p) => ({ key: p, label: L.platform(p) })),
            ]}
          />
        </div>
      </RevealBlock>

      {/* a platform whose analytics were never wired says so before its zeroes do */}
      {scope !== 'all' && scopeCap?.state === 'planned' ? (
        <RevealBlock>
          <div className="flex flex-col gap-3 rounded-card border border-dashed border-ink-300 bg-ink-50/70 p-6">
            <span className="grid h-[36px] w-[36px] place-items-center rounded-in border border-ink-200 bg-white text-ink-500">
              <Icon name="gauge" size={17} />
            </span>
            <p className="text-sub font-semibold">{L.platform(scope)} analytics are not connected</p>
            <p className="max-w-prose text-body leading-relaxed text-ink-600">
              {scopeCap.note} Publishing works — but no engagement metrics are returned from this platform yet.
            </p>
            <p className="text-xs text-ink-500">
              Published posts on this platform: <strong className="font-semibold text-ink-900">{posts.length}</strong>
            </p>
          </div>
        </RevealBlock>
      ) : null}

      {measurable ? (
        <RevealBlock>
          <Card>
            <dl className="grid grid-cols-2 gap-4 lg:grid-cols-4">
              <Stat
                k="Views"
                v={measured === 0 ? <NoData /> : compact(views, locale)}
                d={measured === 0 ? 'Platform does not report views' : `From ${measured} measured posts`}
              />
              <Stat
                k="Likes"
                v={likes === 0 && posts.length > 0 ? <NoData /> : compact(likes, locale)}
                d={`${posts.length} posts`}
              />
              <Stat
                k="Comments"
                v={comments === 0 && posts.length > 0 ? <NoData /> : compact(comments, locale)}
                d="Weighted ×3 in ranking"
              />
              <Stat
                k="Measurement Coverage"
                v={<span className="ltr">{posts.length === 0 ? 0 : Math.round((measured / posts.length) * 100)}%</span>}
                d={`${posts.length - measured} posts without view metrics`}
                tone={measured < posts.length / 2 ? 'warn' : undefined}
              />
            </dl>
          </Card>
        </RevealBlock>
      ) : (
        <RevealBlock>
          <Card>
            <CardHead title="Metrics" />
            <Empty
              icon="gauge"
              headline="No published posts on platforms yet"
              body="As soon as a clip is published, platform metrics appear here — views, engagement, and best posting times."
              action={{ label: 'Open Pipeline', href: '/pipeline' }}
            />
          </Card>
        </RevealBlock>
      )}

      {measurable ? (
        <RevealGroup className="grid gap-4 lg:grid-cols-12">
          <RevealItem className="lg:col-span-8">
            <Panel
              title="Best Time to Post"
              sub={view.bestTime.isDefault ? 'Default baseline' : `${view.bestTime.samples} posts`}
            >
              {loading ? (
                <SkelBlock className="h-[220px] w-full" />
              ) : (
                <>
                  {/* the honesty rule of this page: a default is never dressed as a measurement */}
                  {view.bestTime.isDefault ? (
                    <div className="mb-4 flex items-start gap-2 rounded-in border border-warning-line bg-warning-wash/70 px-3 py-2 text-xs leading-relaxed text-warning-ink">
                      <Icon name="alert" size={13} className="mt-[2px] shrink-0" />
                      <span>
                        <strong className="font-semibold">These are default Cairo baseline slots, not computed from your data yet.</strong>{' '}
                        At least 8 published posts with engagement metrics are required for statistical significance — you currently have{' '}
                        {view.bestTime.samples}.
                      </span>
                    </div>
                  ) : null}
                  <Heatmap data={view.bestTime} />
                </>
              )}
            </Panel>
          </RevealItem>

          <RevealItem className="lg:col-span-4">
            <Panel title="Top 5 Posting Windows" sub={view.bestTime.isDefault ? 'Default' : 'Computed'}>
              <ol className="flex flex-col gap-2">
                {view.bestTime.top.map((s, i) => (
                  <li
                    key={`${s.day}-${s.hour}`}
                    className="flex items-center gap-3 rounded-in border border-ink-150 bg-white px-3 py-2"
                  >
                    <span className="grid h-[22px] w-[22px] shrink-0 place-items-center rounded-full bg-ink-100 font-mono text-mono-sm font-semibold text-ink-700 tabular-nums">
                      {i + 1}
                    </span>
                    <span className="min-w-0 flex-1 text-body">{labels[s.day]}</span>
                    <span className="ltr-num shrink-0 font-mono text-mono-lg font-medium text-ink-900 tabular-nums">
                      {String(s.hour).padStart(2, '0')}:00
                    </span>
                    {s.samples > 0 ? (
                      <span className="shrink-0 font-mono text-mono-sm text-ink-500 tabular-nums">
                        {s.samples} {s.samples === 1 ? 'sample' : 'samples'}
                      </span>
                    ) : null}
                  </li>
                ))}
              </ol>
              <p className="mt-3 text-xs leading-relaxed text-ink-500">
                Ranked by mean engagement with <strong className="font-medium text-ink-700">Laplace smoothing</strong> — without it,
                a single lucky post in an empty hour would outrank an hour with twenty solid posts.
              </p>
            </Panel>
          </RevealItem>
        </RevealGroup>
      ) : null}

      <RevealGroup className="grid gap-4 lg:grid-cols-12">
        <RevealItem className="lg:col-span-7">
          <Panel title="Output — 14 Days" sub={`${view.publishing.trend.reduce((a, b) => a + b, 0)} posts`}>
            {loading ? (
              <SkelBlock className="h-[120px] w-full" />
            ) : (
              <div ref={ref} onPointerMove={onPointerMove} onPointerLeave={onPointerLeave}>
                <Sparkline
                  values={view.publishing.trend}
                  hoverIndex={index}
                  height={120}
                  label="Posts over the last 14 days"
                  pointLabels={dayLabels}
                  accent={MEASURE_HEX}
                />
              </div>
            )}
          </Panel>
        </RevealItem>

        <RevealItem className="lg:col-span-5">
          <Panel title="Measurement Status by Platform">
            <ul className="flex flex-col gap-2">
              {PLATFORMS.map((p) => {
                const count = published.filter((x) => x.platform === p).length;
                return (
                  <li
                    key={p}
                    className="flex flex-wrap items-center gap-2 rounded-in border border-ink-150 bg-white px-3 py-2"
                  >
                    <span aria-hidden className={cn('h-[8px] w-[8px] shrink-0 rounded-full', platformBg(p))} />
                    <span className="min-w-0 flex-1 text-body">{L.platform(p)}</span>
                    <span className="font-mono text-mono-lg text-ink-500 tabular-nums">{count}</span>
                    <CapabilityBadge id={ANALYTICS_CAPABILITY[p]} />
                  </li>
                );
              })}
            </ul>
            <CapabilityNote id="analytics.facebook" className="mt-3" />
          </Panel>
        </RevealItem>
      </RevealGroup>

      {measurable ? (
        <RevealBlock>
          <Panel title="Top 5 Posts" sub="By engagement">
            {top.length === 0 ? (
              <Empty
                icon="gauge"
                headline="No posts with engagement numbers"
                body="Currently connected platforms have not returned engagement metrics yet."
              />
            ) : (
              <ul className="flex flex-col gap-2">
                {top.map((p) => {
                  const clip = view.clips.all.find((c) => c.id === p.clipId);
                  return (
                    <li
                      key={p.id}
                      className="flex flex-wrap items-center gap-3 rounded-in border border-ink-150 bg-white px-3 py-[10px]"
                    >
                      <span aria-hidden className={cn('h-[8px] w-[8px] shrink-0 rounded-full', platformBg(p.platform))} />
                      <span className="min-w-0 flex-1 truncate text-body">{clip?.caption ?? clip?.title ?? 'Clip'}</span>
                      <span className="shrink-0 font-mono text-mono-lg text-ink-700 tabular-nums">
                        {p.views === null ? <NoData label="—" /> : group(p.views, locale)}
                      </span>
                      <span className="w-[64px] shrink-0 text-end font-mono text-mono-lg text-ink-700 tabular-nums">
                        ♥ {group(p.likes ?? 0, locale)}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </Panel>
        </RevealBlock>
      ) : null}

      {/* ── the production half: real without a single platform number ──────── */}
      <RevealBlock>
        <Card>
          <CardHead
            title="Production & Virality"
            sub={
              view.clips.total === 0 ? undefined : (
                <>
                  {view.clips.total} clips · avg duration <span className="ltr-num">{duration(avgCutSec)}</span>
                </>
              )
            }
          />
          <dl className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <Stat k="Generated Clips" v={view.clips.total} d="Across all processed videos" />
            <Stat
              k="Avg Virality Score"
              v={<span className="ltr">{view.clips.averageVirality}%</span>}
              d="AI model estimate"
            />
            <Stat
              k="Published Clips"
              v={view.publishing.publishedClips}
              d={`${view.publishing.publishedPosts} platform posts`}
            />
            <Stat
              k="Score 85+"
              v={view.clips.readyHighScore.length}
              d="Ready and awaiting review"
              tone={view.clips.readyHighScore.length > 0 ? 'ok' : undefined}
            />
          </dl>
        </Card>
      </RevealBlock>

      <RevealGroup className="grid gap-4 lg:grid-cols-12">
        <RevealItem className="lg:col-span-7">
          <Panel title="Virality Score Distribution">
            {view.clips.total === 0 ? (
              <Empty
                icon="scissors"
                headline="No clips generated yet"
                body="Run the pipeline on a source video and each generated clip will receive a virality score."
                action={{ label: 'Open Studio', href: '/studio' }}
              />
            ) : (
              <ul className="flex flex-col gap-[7px]">
                {VIRALITY_BANDS.map((band) => {
                  const n = view.clips.all.filter(
                    (c) => c.viralityScore >= band.min && c.viralityScore < band.max,
                  ).length;
                  const share = view.clips.total === 0 ? 0 : (n / view.clips.total) * 100;
                  return (
                    <li key={band.label} className="flex items-center gap-3">
                      <span className="ltr w-[52px] shrink-0 text-xs text-ink-600">{band.label}</span>
                      <span className="h-[7px] flex-1 overflow-hidden rounded-full bg-ink-100">
                        <span
                          className={cn(
                            'block h-full rounded-full transition-[width] duration-620 ease-brand',
                            n === 0 ? 'bg-ink-200' : 'bg-series-2',
                          )}
                          style={{ width: `${Math.max(share, n > 0 ? 3 : 0)}%` }}
                        />
                      </span>
                      <span className="w-[26px] shrink-0 text-end font-mono text-mono-lg text-ink-700 tabular-nums">
                        {n}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </Panel>
        </RevealItem>

        <RevealItem className="lg:col-span-5">
          <Panel title="Highest Virality Clips" sub="Predicted, not measured">
            {topClips.length === 0 ? (
              <Empty icon="scissors" headline="No scored clips yet" />
            ) : (
              <ul className="-mt-1 flex flex-col">
                {topClips.map((c) => (
                  <li key={c.id} className="rule-dotted flex items-center gap-3 py-[9px]">
                    <span
                      className={cn(
                        'grid h-[26px] w-[26px] shrink-0 place-items-center rounded-sm font-mono text-mono-sm font-semibold tabular-nums',
                        c.viralityScore >= 85 ? 'bg-series-2 text-white' : 'bg-ink-100 text-ink-600',
                      )}
                    >
                      {c.viralityScore}
                    </span>
                    <span className="min-w-0 flex-1 truncate text-body text-ink-900">{c.caption || c.title}</span>
                    <StatusPill tone={c.status === 'published' ? 'ok' : c.status === 'failed' ? 'bad' : 'neutral'}>
                      {L.status(c.status)}
                    </StatusPill>
                  </li>
                ))}
              </ul>
            )}
            {/* the honest ceiling on this list: a score is a prediction, and the
                platforms that would settle it mostly report nothing */}
            <p className="mt-3 text-xs leading-relaxed text-ink-500">
              Scores are AI predictions generated at cut time — not post-publish measurements. Comparing predicted
              scores against actual reach requires platforms with live analytics reporting.
            </p>
          </Panel>
        </RevealItem>
      </RevealGroup>

      <RevealBlock>
        <Panel title="Methodology Note">
          <dl>
            <KV k="Engagement Formula" v="Likes + (Comments × 3)" />
            <KV k="Smoothing" v="Laplace, α = 3 toward global mean" />
            <KV k="Minimum Sample" v="8 posts, otherwise baseline default" />
            <KV k="Timezone" v={<span className="ltr">Africa/Cairo</span>} />
            <KV k="Week Starts On" v="Saturday" />
          </dl>
          <p className="mt-3 flex items-start gap-2 text-xs leading-relaxed text-ink-500">
            <Icon name="info" size={13} className="mt-[2px] shrink-0" />
            Facebook returns reactions and comments without view counts, so any &ldquo;engagement rate&rdquo; would divide by
            an unknown denominator. We omit that ratio rather than display a misleading figure.
          </p>
        </Panel>
      </RevealBlock>
    </>
  );
}

/* ── local pieces ────────────────────────────────────────────────────────────
   The reference reached for a shared `Bits` module this repo never landed. All
   four are presentational atoms used by this page only, so they live next to it
   rather than becoming a fifth vocabulary file — the same call `/goals` made. */

function Panel({
  title,
  sub,
  children,
}: {
  title: string;
  sub?: string;
  children: ReactNode;
}): ReactElement {
  return (
    <Card className="h-full">
      <CardHead title={title} sub={sub} />
      {children}
    </Card>
  );
}

function Stat({
  k,
  v,
  d,
  tone,
}: {
  k: string;
  v: ReactNode;
  d?: ReactNode;
  tone?: 'ok' | 'warn' | 'bad';
}): ReactElement {
  return (
    <div className="min-w-0">
      <dt className="eyebrow">{k}</dt>
      <dd>
        <p
          className={cn(
            'mt-2 truncate text-stat font-bold tabular-nums',
            tone === 'ok'
              ? 'text-success-ink'
              : tone === 'warn'
                ? 'text-warning-ink'
                : tone === 'bad'
                  ? 'text-critical-ink'
                  : 'text-ink-900',
          )}
        >
          {v}
        </p>
        {d ? <p className="mt-1 truncate text-xs text-ink-500">{d}</p> : null}
      </dd>
    </div>
  );
}

function KV({ k, v }: { k: string; v: ReactNode }): ReactElement {
  return (
    <div className="rule-dotted flex items-baseline justify-between gap-4 py-[7px]">
      <dt className="shrink-0 text-xs text-ink-500">{k}</dt>
      <dd className="min-w-0 truncate font-mono text-xs font-medium tabular-nums text-ink-900">{v}</dd>
    </div>
  );
}

/**
 * Absent, drawn as absent.
 *
 * A dash in a dotted box is not a styling choice: rendering an unmeasured cell as
 * `0` is the one thing this page exists to refuse.
 */
function NoData({ label = 'Unmeasured' }: { label?: string }): ReactElement {
  return (
    <span
      title="Platform does not return this metric"
      className="inline-flex items-center gap-[5px] rounded-sm border border-dashed border-ink-300 bg-ink-50 px-2 py-[2px] font-mono text-mono-sm font-normal text-ink-500"
    >
      <Icon name="minus" size={11} strokeWidth={2} />
      {label}
    </span>
  );
}
