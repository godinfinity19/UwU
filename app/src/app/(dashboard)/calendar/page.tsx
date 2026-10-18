'use client';

import { useMemo, useState, type ReactElement, type ReactNode } from 'react';

import { cn } from '@/lib/cn';
import { clock, fullDate, monthTitle, weekdayLabels } from '@/lib/format';
import { nowInstant } from '@/lib/now';
import { usePrefs, useLabels, useT } from '@/lib/prefs';
import { platformBg } from '@/lib/series';
import type { CalendarEntry } from '@/lib/studio/derive';
import { useStudio } from '@/lib/studio/provider';
import { PLATFORMS, type Platform } from '@/lib/types';
import { RevealBlock } from '@/components/motion/Reveal';
import { PageHeader } from '@/components/shell/PageHeader';
import { Button, ButtonLink, IconButton } from '@/components/ui/Button';
import { Calendar, type CalendarView } from '@/components/ui/Calendar';
import { Card, CardHead } from '@/components/ui/Card';
import { Drawer, DrawerSection } from '@/components/ui/Drawer';
import { Icon } from '@/components/ui/Icon';
import { StatusPill } from '@/components/ui/Pill';
import { Segmented } from '@/components/ui/Segmented';
import { Empty, ErrorState, SkelBlock } from '@/components/ui/States';

/**
 * The calendar.
 *
 * The scheduling half of the product is real: the publish sheet writes a
 * `scheduled` post row, and the n8n schedule trigger POSTs `/api/cron/publish-due`
 * which fires every row whose moment has come. This page is the missing view onto
 * that queue.
 *
 * Two rules it obeys that a generic calendar does not:
 *
 *  · **A slot whose moment has passed says so.** A missed publish that still
 *    renders as "pending" is the calendar lying about the state of the queue — and
 *    the cause is almost always that the schedule tick never arrived, so the notice
 *    routes to where that is fixed.
 *  · **It never claims a write it cannot perform.** Moving a scheduled post to
 *    another day needs a server action that does not exist yet, so the drag reports
 *    honestly that nothing moved and the detail panel shows the date as a reading,
 *    not as an editable field that would discard what you typed.
 */
export default function CalendarPage(): ReactElement {
  const { view, stateOf, retry, toast } = useStudio();
  const L = useLabels();
  const t = useT();
  const { locale } = usePrefs();

  const [mode, setMode] = useState<CalendarView>('month');
  const [offset, setOffset] = useState(0);
  const [filter, setFilter] = useState<Platform[]>([]);
  const [open, setOpen] = useState<CalendarEntry | null>(null);

  const state = stateOf('calendar');

  /* One anchor drives both views: whole months in month mode, whole weeks in week
     mode — stepping a week at a time through a month grid would be meaningless. */
  const anchor = useMemo(() => {
    const d = new Date(nowInstant());
    if (mode === 'month') d.setUTCMonth(d.getUTCMonth() + offset, 1);
    else d.setUTCDate(d.getUTCDate() + offset * 7);
    return d;
  }, [mode, offset]);

  const labels = weekdayLabels(locale);
  const scheduled = view.data.posts.filter((p) => p.status === 'scheduled');
  const overdue = view.publishing.overdue;

  const toggle = (p: Platform) =>
    setFilter((f) => (f.includes(p) ? f.filter((x) => x !== p) : [...f, p]));

  return (
    <>
      <PageHeader
        title={t('nav.calendar')}
        lede="Every scheduled post in its time slot, in Cairo Time."
        actions={
          /* The reference had a button here that toasted "suggesting times…" and
             suggested nothing. The best-hour ranking is real — it is computed in
             `deriveBestTime` — so this goes to where it is shown. */
          <ButtonLink href="/analytics" variant="outline" icon="gauge">
            Best Time to Post
          </ButtonLink>
        }
      />

      {overdue.length > 0 ? (
        <RevealBlock>
          <div className="flex flex-wrap items-center gap-3 rounded-card border border-critical-line bg-critical-wash/60 p-4">
            <Icon name="alert" size={16} className="shrink-0 text-critical-ink" />
            <p className="min-w-0 flex-1 text-body leading-relaxed text-ink-900">
              <strong className="font-semibold">{overdue.length} overdue scheduled post(s).</strong> The queue advances
              when an n8n schedule tick reaches the dashboard; if the tick has not arrived, rows remain queued.
            </p>
            <ButtonLink href="/connections" size="sm" variant="outline" icon="link" className="shrink-0">
              {t('action.fix')}
            </ButtonLink>
          </div>
        </RevealBlock>
      ) : null}

      <div className="flex flex-wrap items-center gap-3">
        <Segmented<CalendarView>
          label="View Mode"
          grow={false}
          value={mode}
          onChange={(m) => {
            setMode(m);
            setOffset(0);
          }}
          items={[
            { key: 'month', label: 'Monthly' },
            { key: 'week', label: 'Weekly' },
          ]}
        />

        <div className="flex items-center gap-1">
          {/* A chevron is a physical glyph: "previous" is the right-hand direction
              in Arabic and the left-hand one in English, so it is rotated rather
              than swapped for a different icon. */}
          <IconButton
            name="chevron-right"
            label="Previous"
            size={30}
            className="ltr:rotate-180"
            onClick={() => setOffset((m) => m - 1)}
          />
          <span className="min-w-[130px] text-center text-body font-medium">{monthTitle(anchor, locale)}</span>
          <IconButton
            name="chevron-left"
            label="Next"
            size={30}
            className="ltr:rotate-180"
            onClick={() => setOffset((m) => m + 1)}
          />
          {offset !== 0 ? (
            <Button size="sm" variant="ghost" onClick={() => setOffset(0)}>
              Today
            </Button>
          ) : null}
        </div>

        <div role="group" aria-label="Filter by platform" className="ms-auto flex flex-wrap items-center gap-1">
          {PLATFORMS.map((p) => {
            const on = filter.length === 0 || filter.includes(p);
            return (
              <button
                key={p}
                type="button"
                aria-pressed={filter.includes(p)}
                onClick={() => toggle(p)}
                className={cn(
                  'flex items-center gap-[6px] rounded-full border px-[9px] py-[4px] text-xs transition-colors duration-150 ease-brand',
                  filter.includes(p)
                    ? 'border-ink-900 bg-ink-900 text-white'
                    : 'border-ink-200 bg-white text-ink-600 hover:border-ink-300',
                  !on && 'opacity-45',
                )}
              >
                <span aria-hidden className={cn('h-[7px] w-[7px] rounded-full', platformBg(p))} />
                {L.platform(p)}
              </button>
            );
          })}
        </div>
      </div>

      {state === 'loading' ? (
        <SkelBlock className="h-[560px] w-full rounded-card" />
      ) : state === 'error' ? (
        <ErrorState cause="Could not load scheduled post rows." onRetry={retry} />
      ) : state === 'empty' ? (
        <Card>
          <CardHead title={t('nav.calendar')} />
          <Empty
            icon="calendar"
            headline="Nothing scheduled yet"
            body="From the Pipeline, open the publish sheet for any clip and choose Schedule — the entry will appear here in its slot."
            action={{ label: 'Open Pipeline', href: '/pipeline' }}
          />
        </Card>
      ) : (
        <>
          <RevealBlock>
            <Calendar
              view={mode}
              anchor={anchor}
              entries={view.calendar}
              platformFilter={filter}
              /**
               * Honest, not silent, and not a fake success.
               *
               * The reference toasted `Moved to <day>` and moved nothing. There is
               * no server action that rewrites `posts.scheduled_at` yet, so a drop
               * reports exactly that instead of leaving the reader believing the
               * queue changed. The chips stay draggable because the affordance
               * lives in the shared grid component, so the answer has to come from
               * here — see `needsSharedChange`.
               */
              onReschedule={() =>
                toast('info', 'Drag-to-reschedule is not implemented yet — nothing changed. Schedule from the publish modal.')
              }
              onOpen={setOpen}
            />
          </RevealBlock>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-ink-500">
            <span className="flex items-center gap-2">
              <Icon name="info" size={13} className="shrink-0" />
              {scheduled.length} scheduled · {view.publishing.publishedPosts} already published
            </span>
            <span className="flex items-center gap-2">
              <Icon name="lock" size={13} className="shrink-0" />
              Drag-to-reschedule is not implemented yet — schedule posts from the publish modal in the Pipeline.
            </span>
          </div>
        </>
      )}

      {/* the keyboard route — a grid cell is not the only way to read an entry */}
      <Drawer
        open={open !== null}
        onClose={() => setOpen(null)}
        title={open?.clip?.caption ?? open?.clip?.title ?? 'Post'}
        sub={open ? L.platform(open.post.platform) : undefined}
        footer={
          <>
            <Button variant="ghost" onClick={() => setOpen(null)}>
              Close
            </Button>
            {/* the only real destination for this entry: the clip's own controls */}
            <ButtonLink href="/pipeline" variant="solid" icon="scissors">
              Open Pipeline
            </ButtonLink>
          </>
        }
      >
        {open ? (
          <>
            {open.overdue ? (
              <div className="mb-4 flex items-start gap-2 rounded-in border border-critical-line bg-critical-wash/70 px-3 py-2 text-xs leading-relaxed text-critical-ink">
                <Icon name="alert" size={13} className="mt-[2px] shrink-0" />
                This scheduled slot has passed and the post is still waiting in the queue.
              </div>
            ) : null}

            <DrawerSection title="Scheduled Time" hint="In Cairo Time.">
              <p className="ltr-num rounded-in border border-ink-150 bg-ink-50 px-3 py-2 font-mono text-mono-lg text-ink-900 tabular-nums">
                {open.post.scheduledAt ?? open.post.publishedAt
                  ? `${open.dayKey} · ${clock((open.post.scheduledAt ?? open.post.publishedAt) as string, locale)}`
                  : '—'}
              </p>
              {/* NOT an input: a datetime field with no save path discards what you
                  type, which is worse than not offering it. */}
              <p className="mt-2 flex items-start gap-2 text-xs leading-relaxed text-ink-500">
                <Icon name="info" size={13} className="mt-[2px] shrink-0" />
                Editing a scheduled slot in place is not implemented yet. Cancel on the platform if needed, then reschedule from the publish modal.
              </p>
            </DrawerSection>

            <DrawerSection title="Details">
              <dl>
                <KV k="Platform" v={L.platform(open.post.platform)} />
                <KV
                  k="Status"
                  v={
                    <StatusPill
                      tone={open.post.status === 'published' ? 'ok' : open.overdue ? 'bad' : 'warn'}
                    >
                      {L.status(open.post.status)}
                    </StatusPill>
                  }
                />
                {/*
                  `weekdayLabels()` is Saturday-first (the week starts Saturday
                  everywhere in this product) while `getDay()` is Sunday-first, so
                  the index needs the same `+1 % 7` shift the month grid and the
                  heat map already apply. `getUTCDay()` because `dayKey` is a bare
                  date, which parses as UTC midnight — `getDay()` would additionally
                  report the previous day for any viewer west of UTC.
                */}
                <KV
                  k="Day"
                  v={`${labels[(new Date(open.dayKey).getUTCDay() + 1) % 7]} · ${fullDate(`${open.dayKey}T12:00:00.000Z`, locale)}`}
                />
                <KV k="Clip" v={open.clip?.title ?? '—'} />
                {open.post.error ? <KV k="Error" v={open.post.error} /> : null}
              </dl>
            </DrawerSection>
          </>
        ) : null}
      </Drawer>
    </>
  );
}

/* ── local pieces ─────────────────────────────────────────────────────────────
   The reference imported `KV` from a shared `Bits` module this repo never landed.
   It is a two-line presentational atom used by this page only, so it lives next
   to it — the same call `/goals` made. */

function KV({ k, v }: { k: string; v: ReactNode }): ReactElement {
  return (
    <div className="rule-dotted flex items-baseline justify-between gap-4 py-[7px]">
      <dt className="shrink-0 text-xs text-ink-500">{k}</dt>
      <dd className="min-w-0 truncate font-mono text-xs font-medium tabular-nums text-ink-900">{v}</dd>
    </div>
  );
}
