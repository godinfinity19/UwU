'use client';

import { useCallback, useEffect, useId, useRef, useState } from 'react';

import type { ChannelPage } from '@/lib/automation/channel-page';
import type { SourceVideo } from '@/lib/automation/sources';
import { duration, fullDate } from '@/lib/format';
import type { MessageKey } from '@/lib/messages';
import { lastAsked } from '@/lib/net/lanes';
import { useRole } from '@/lib/org/role-context';
import { can } from '@/lib/org/types';
import { useLocale, useT } from '@/lib/prefs';
import { isolate } from '@/lib/text';
import type { RunFormat } from '@/lib/templates/content-repost/stories';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { ChannelFaceLink, channelOptions } from '@/components/ui/ChannelIdentity';
import { Icon } from '@/components/ui/Icon';
import { Segmented } from '@/components/ui/Segmented';
import { SpringSelect } from '@/components/ui/SpringSelect';
import { Empty } from '@/components/ui/States';

import { useClipsSource } from '../clips-source';
import type { ProcessRequest } from './add-content';
import { filterCounts, filterVideos, isNewSince, joinPages, rowStateOf, watchLink, type ChannelFilter, type NotMadeWhy } from './channel-model';

/**
 * ── The channel's videos: a tab of their own (the owner's critiques of 2026-11-29 and 2026-12-04) ──
 *
 * Every video of the channel full automation watches (or the one chosen), newest first, fifty at a time, as a grid of
 * cards the way a video site lays out a channel: the picture with its length on it and a "New" mark on each one that
 * came out after full automation was turned on, the title, when it came out, and under them what the video offers:
 * the clips made of it, the two ways to make them (clips or stories, each opening the setup window with its link
 * filled), or why it cannot be made. One filter above the grid, and nothing else: the format is chosen on the video,
 * not as a mode of the page (the owner read the page's "Make: Clips | Stories" switch as one control too many). The list
 * is kept by the control plane (`readChannelVideos`), so opening the tab asks YouTube nothing it was asked in the last
 * six hours, and a picture comes through the control plane by its row.
 */

/** Where a video is processed: the install and connection full automation runs on; null where none is set up. */
export type ProcessTarget = { readonly installId: string; readonly connectionId: string; readonly label: string };

const WHY_KEY: Record<NotMadeWhy, MessageKey> = {
  short: 'lts.channel.why.short',
  live: 'lts.channel.why.live',
  'not-public': 'lts.channel.why.notPublic',
  'not-ready': 'lts.channel.why.notReady',
  gone: 'lts.channel.why.gone',
};

const FILTER_KEY: Record<ChannelFilter, MessageKey> = { all: 'lts.channel.f.all', new: 'lts.channel.f.new', unmade: 'lts.channel.f.unmade' };

/** The grid's columns: one on a phone, then as many cards of about 16rem as the card holds, up to four. */
const GRID = 'grid grid-cols-1 gap-3 p-3 sm:grid-cols-2 sm:p-4 lg:grid-cols-3 min-[1500px]:grid-cols-4';

export function ChannelVideos({
  target,
  onProcess,
  onOpen,
}: {
  target: ProcessTarget | null;
  onProcess: (request: ProcessRequest) => void;
  onOpen: (runId: string) => void;
}) {
  const t = useT();
  const { channel } = useClipsSource();
  const mayMake = can(useRole(), 'workflows.manage');
  const [page, setPage] = useState<ChannelPage | null>(null);
  const [problem, setProblem] = useState<MessageKey | null>(null);
  const [asked, setAsked] = useState<string | null>(null);
  const [turn, setTurn] = useState(0);
  const [loadingMore, setLoadingMore] = useState(false);
  const [latest] = useState(lastAsked);
  const [filter, setFilter] = useState<ChannelFilter>('all');
  const titleId = useId();
  const panelId = useId();
  const tabsId = useId();
  const footId = useId();
  /** the first video the last page brought, while the focus is owed to it (the button that loaded it went away) */
  const owed = useRef<string | null>(null);

  // the last page loaded: "Show 50 more" leaves under the focus, which goes to the first video it brought (or, where
  // a filter hides that one, to the line saying the list is whole) instead of falling to the page
  useEffect(() => {
    const id = owed.current;
    if (id === null || page?.more !== false) return;
    owed.current = null;
    const target = document.getElementById(`${panelId}-${id}`) ?? document.getElementById(footId);
    target?.focus({ preventScroll: true });
  }, [page, panelId, footId]);

  // the channel asked for (null: the one full automation watches), read again when it changes or on "Try again";
  // whoever asks again empties what is shown first, so the effect only reads. The reads go side by side: only the
  // last ask's answer is taken, or a page of the channel left behind would land in the one chosen after it
  useEffect(() => {
    let live = true;
    void latest(() => channel.read({ accountId: asked, after: null })).then((answer) => {
      if (!live || answer === null) return;
      if (answer.ok) setPage(answer.value);
      else setProblem(answer.key);
    });
    return () => {
      live = false;
    };
  }, [channel, latest, asked, turn]);

  const loadMore = useCallback(async () => {
    if (!page?.cursor || loadingMore) return;
    setLoadingMore(true);
    const answer = await latest(() => channel.read({ accountId: page.accountId, after: page.cursor }));
    // another channel was chosen meanwhile, and what is shown is its own
    if (answer === null) return;
    setLoadingMore(false);
    if (!answer.ok) {
      setProblem(answer.key);
      return;
    }
    setProblem(null);
    const known = new Set(page.videos.map((video) => video.id));
    owed.current = answer.value.videos.find((video) => !known.has(video.id))?.id ?? null;
    setPage((before) => (before ? { ...answer.value, videos: joinPages(before.videos, answer.value.videos) } : answer.value));
  }, [channel, latest, page, loadingMore]);

  const shown = page?.channels.find((c) => c.id === page.accountId) ?? null;
  const counts = page ? filterCounts(page.videos, page.watchedSince) : { all: 0, new: 0, unmade: 0 };
  const rows = page ? filterVideos(page.videos, filter, page.watchedSince) : [];
  const process = mayMake && target ? (video: SourceVideo, format: RunFormat) => onProcess({ ...target, link: watchLink(video.videoId), format }) : null;

  if (page && page.channels.length === 0) {
    return (
      <Card>
        <Empty icon="platforms" headline={t('lts.channel.none')} action={{ label: t('lts.channel.connect'), href: '/publishing' }} />
      </Card>
    );
  }

  return (
    <Card flush>
      <section aria-labelledby={titleId}>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ink-900/[0.07] px-5 py-4">
          <div className="flex min-w-[min(100%,16rem)] flex-1 items-center gap-3">
            {/* the channel's face as YouTube shows it, opening the channel on YouTube */}
            {shown ? <ChannelFaceLink channel={shown} /> : null}
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-baseline gap-x-2">
                <h2 id={titleId} className="text-card font-semibold text-ink-900">
                  {shown ? t('lts.channel.titleOf', { channel: isolate(shown.name) }) : t('lts.channel.title')}
                </h2>
                {shown?.handle ? (
                  <span className="text-xs text-ink-600">
                    <bdi dir="auto">{shown.handle}</bdi>
                  </span>
                ) : null}
              </div>
              <p className="mt-0.5 max-w-prose text-xs leading-relaxed text-ink-600">{t('lts.channel.sub')}</p>
            </div>
          </div>
          {page && page.channels.length > 1 ? (
            <SpringSelect
              float
              size="sm"
              className="w-auto"
              aria-label={t('lts.channel.pick')}
              value={page.accountId ?? ''}
              onChange={(accountId) => {
                setFilter('all');
                setPage(null);
                setProblem(null);
                setLoadingMore(false);
                setAsked(accountId);
              }}
              options={channelOptions(page.channels)}
            />
          ) : null}
        </div>

        {page ? (
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ink-900/[0.07] px-5 py-2.5">
            <Segmented
              size="sm"
              grow={false}
              value={filter}
              onChange={setFilter}
              label={t('lts.channel.f.label')}
              items={(['all', 'new', 'unmade'] as const).map((key) => ({ key, label: t(FILTER_KEY[key], { n: String(counts[key]) }) }))}
              panel={{ id: panelId, tabId: (key) => `${tabsId}-${key}` }}
            />
            {!process && mayMake ? <p className="text-xs text-ink-600">{t('lts.channel.notSetUp')}</p> : null}
          </div>
        ) : null}

        <div role={page ? 'tabpanel' : undefined} id={page ? panelId : undefined} aria-labelledby={page ? `${tabsId}-${filter}` : undefined}>
          {problem && !page ? (
            <Failed
              words={t(problem)}
              onRetry={() => {
                setProblem(null);
                setTurn((n) => n + 1);
              }}
            />
          ) : !page ? (
            <Loading />
          ) : page.videos.length === 0 ? (
            <p className="px-5 py-10 text-center text-body text-ink-600">{t('lts.channel.empty')}</p>
          ) : rows.length === 0 ? (
            <p className="px-5 py-10 text-center text-body text-ink-600">{t('lts.channel.empty.filter')}</p>
          ) : (
            <ul className={GRID}>
              {rows.map((video) => (
                <VideoTile key={video.id} domId={`${panelId}-${video.id}`} video={video} isNew={isNewSince(video, page.watchedSince)} onProcess={process} onOpen={onOpen} />
              ))}
            </ul>
          )}
        </div>

        {page && page.videos.length > 0 ? (
          <div className="flex flex-col items-center gap-2 border-t border-ink-900/[0.07] px-5 py-3">
            {problem ? (
              <p role="alert" className="text-xs text-critical-ink">
                {t(problem)}
              </p>
            ) : null}
            {page.more ? (
              // held back with aria-disabled, never disabled: a disabled button fades its words and drops the focus
              <Button size="sm" icon="refresh" aria-disabled={loadingMore || undefined} onClick={() => void loadMore()}>
                {t(loadingMore ? 'lts.channel.loading' : 'lts.channel.more')}
              </Button>
            ) : (
              <p id={footId} tabIndex={-1} className="text-xs text-ink-600 focus:outline-none">
                {t('lts.channel.all')}
              </p>
            )}
          </div>
        ) : null}
      </section>
    </Card>
  );
}

/**
 * One video as a card: its picture with its length and the "New" mark on it, its title, when it came out, and what it
 * offers: the clips made of it, the two ways to make them, or why it cannot be made. The two ways are one group named
 * by its word and the video's title, so a screen reader hears "Make, <title>" before "Clips" and "Stories".
 */
function VideoTile({
  domId,
  video,
  isNew,
  onProcess,
  onOpen,
}: {
  /** the card's id, where the focus goes when it is the first video a last page brought */
  domId: string;
  video: SourceVideo;
  isNew: boolean;
  onProcess: ((video: SourceVideo, format: RunFormat) => void) | null;
  onOpen: (runId: string) => void;
}) {
  const t = useT();
  const locale = useLocale();
  const state = rowStateOf(video);
  const name = video.title || t('lts.channel.untitled');
  const titleId = `${domId}-title`;
  const makeId = `${domId}-make`;

  return (
    <li
      id={domId}
      tabIndex={-1}
      className="glass-tile flex min-w-0 flex-col overflow-clip rounded-in outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-600"
    >
      <div className="relative">
        <ChannelPicture video={video} />
        {isNew ? (
          <span className="absolute start-2 top-2 inline-flex items-center gap-1.5 rounded-full bg-white/95 px-2 py-0.5 text-xs font-semibold text-ink-900 shadow-hair">
            <span aria-hidden className="bg-brand-mark size-1.5 rounded-full" />
            {t('lts.channel.new')}
          </span>
        ) : null}
        {video.seconds !== null ? (
          // over the picture, so on a scrim of its own
          <span className="ltr-num tnum absolute bottom-2 end-2 rounded-sm bg-ink-900/80 px-1.5 py-0.5 font-mono text-mono-xs text-white">{duration(video.seconds)}</span>
        ) : null}
      </div>
      <div className="flex flex-1 flex-col gap-1 p-3">
        <p id={titleId} dir="auto" className="align-page line-clamp-2 text-body font-semibold leading-snug text-ink-900">
          {name}
        </p>
        <p className="text-xs text-ink-600">{fullDate(video.publishedAt, locale)}</p>
        <div className="mt-auto pt-2.5">
          {state.kind === 'made' ? (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-success-ink">
                <Icon name="check-circle" size={14} className="shrink-0" />
                {t('lts.channel.made')}
              </span>
              <Button size="sm" variant="tonal" icon="play" onClick={() => onOpen(state.runId)}>
                {t('lts.channel.view')}
                <span className="sr-only">
                  {' — '}
                  <bdi>{name}</bdi>
                </span>
              </Button>
            </div>
          ) : state.kind === 'not' ? (
            <p className="inline-flex items-center gap-1.5 text-xs text-ink-600">
              <Icon name="info" size={13} className="shrink-0" />
              {t(WHY_KEY[state.why])}
            </p>
          ) : onProcess ? (
            <div role="group" aria-labelledby={`${makeId} ${titleId}`} className="flex flex-wrap items-center gap-2">
              <span id={makeId} className="text-xs font-medium text-ink-600">
                {t('lts.channel.make.label')}
              </span>
              <Button size="sm" variant="paper" icon="scissors" onClick={() => onProcess(video, 'clips')}>
                {t('lts.channel.make.clips')}
              </Button>
              <Button size="sm" variant="paper" icon="film" onClick={() => onProcess(video, 'stories')}>
                {t('lts.channel.make.stories')}
              </Button>
            </div>
          ) : null}
        </div>
      </div>
    </li>
  );
}

const PICTURE = 'aspect-video w-full';

/** A video's picture, read through the control plane by its row; one that cannot be read falls back to a quiet frame. */
function ChannelPicture({ video }: { video: SourceVideo }) {
  const { channel } = useClipsSource();
  const [missing, setMissing] = useState(false);
  if (missing) {
    return (
      <span aria-hidden className={`${PICTURE} grid place-items-center bg-white/70 text-ink-500`}>
        <Icon name="film" size={22} />
      </span>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element -- reason: a picture served as it is by the channel route; `/_next/image` returns the original file on Workers
    <img
      src={channel.picture(video.id)}
      alt=""
      width={320}
      height={180}
      loading="lazy"
      decoding="async"
      onError={() => setMissing(true)}
      className={`${PICTURE} block h-auto bg-ink-50 object-cover`}
    />
  );
}

function Loading() {
  const t = useT();
  return (
    // a status, not a list: its cards are shapes, read as the one line it is named by
    <div role="status" aria-label={t('lts.channel.loading')} className={GRID}>
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className="glass-tile flex flex-col overflow-clip rounded-in">
          <div className="skeleton aspect-video w-full" />
          <div className="flex flex-col gap-2 p-3">
            <div className="skeleton h-3.5 w-3/4 rounded-sm" />
            <div className="skeleton h-3 w-1/3 rounded-sm" />
          </div>
        </div>
      ))}
    </div>
  );
}

function Failed({ words, onRetry }: { words: string; onRetry: () => void }) {
  const t = useT();
  return (
    <div className="flex flex-col items-center gap-3 px-5 py-10 text-center">
      <p role="alert" className="max-w-prose text-body text-critical-ink">
        {words}
      </p>
      <Button size="sm" icon="refresh" onClick={onRetry}>
        {t('action.retry')}
      </Button>
    </div>
  );
}
