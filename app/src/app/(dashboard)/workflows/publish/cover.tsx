'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';

import { cn } from '@/lib/cn';
import { duration } from '@/lib/format';
import type { MessageKey } from '@/lib/messages';
import { useT } from '@/lib/prefs';
import { useSteadyId } from '@/lib/steady-id';
import type { PublishingPlatform } from '@/types/db';
import { Button } from '@/components/ui/Button';
import { Icon, type IconName } from '@/components/ui/Icon';
import { PlatformLogo, platformNameOf } from '@/components/ui/PlatformLogo';

import { ChoiceCards } from './choice-cards';
import { CinematicMaker, type Cinematic } from './cinematic';
import type { PreviewHandle } from './clip-preview';
import {
  AUTO_COVER,
  coverSaying,
  coverTaking,
  isCoverPlatform,
  latestSeconds,
  ownModes,
  sharedModes,
  type CoverMeans,
  type CoverPick,
  type CoverPlatform,
  type Covers,
  type CoverSaying,
} from './cover-model';
import type { DraftAccount } from '@/lib/publishing/draft';
import { coverFromFile } from './image';
import { Rise } from './motion';
import { useObjectUrl } from './object-url';

/**
 * ── A clip's cover: one for the clip, as far as each platform takes it (ADR-117, ADR-118, redrawn by ADR-122) ──
 *
 * The cover is the clip's, chosen once (`cover-model.ts`): each platform chooses its own, the cinematic cover the
 * editor paints from the moment the speaker smiles (`cinematic.tsx`, ADR-151, offered while the editor is there), a
 * moment of the clip, or a picture of the person's. A moment is chosen on a strip of the clip's own frames, and the
 * window's standing preview shows it as it is chosen; a picture is dropped on its slot or picked. Under the choice, one
 * line for each account the clip goes to says what its platform is given, and why where it is not the clip's cover:
 * TikTok takes a moment and never a picture (the smile's moment, for a cinematic cover), a Pin is refused without a
 * cover, a TikTok draft's is chosen in TikTok where it is finished (ADR-126), and Snapchat's and X's APIs take none.
 * Folded under "A cover of its own", one platform can be given a different cover while the others keep the clip's.
 * Nothing is drawn as a control that does nothing (ADR-058).
 */

type Mode = CoverPick['mode'];

/** How long the strip rests before its frame is kept and drawn. */
const SETTLE_MS = 250;
/** How many small pictures a strip shows. */
const STRIP_FRAMES = 8;

const MODE_ICON: Record<Mode, IconName> = { auto: 'sparkles', frame: 'film', upload: 'upload', cinematic: 'wand' };
const MODE_WORDS: Record<Mode, { readonly title: MessageKey; readonly hint: MessageKey }> = {
  auto: { title: 'pub.cover.mode.auto', hint: 'pub.cover.mode.auto.hint' },
  frame: { title: 'pub.cover.mode.frame', hint: 'pub.cover.mode.frame.hint' },
  upload: { title: 'pub.cover.mode.upload', hint: 'pub.cover.mode.upload.hint' },
  cinematic: { title: 'pub.cover.mode.cinematic', hint: 'pub.cover.mode.cinematic.hint' },
};

/** The words for what a platform is given, by the model's word for it. */
const SAYINGS: Record<CoverSaying, MessageKey> = {
  'own.auto': 'pub.f.cover.auto',
  'own.frame': 'pub.cover.mode.frame',
  'own.upload': 'pub.cover.mode.upload',
  'own.cinematic': 'pub.cover.mode.cinematic',
  'shared.auto': 'pub.f.cover.auto',
  'shared.frame': 'pub.cover.mode.frame',
  'shared.upload': 'pub.cover.mode.upload',
  'shared.cinematic': 'pub.cover.mode.cinematic',
  firstFrame: 'pub.cover.say.firstFrame',
  needsPicture: 'pub.cover.say.needsPicture',
  momentOnly: 'pub.cover.say.momentOnly',
  smileMoment: 'pub.cover.say.smileMoment',
  inApp: 'pub.cover.say.inApp',
  soon: 'pub.f.cover.soon',
  none: 'pub.f.cover.none',
};

/**
 * A cover as chosen for the first time: nothing, a moment at the clip's start, a picture not picked yet, or the
 * cinematic cover, the one made already when there is one.
 */
function freshPick(mode: Mode, made: Cinematic['made'] = null): CoverPick {
  if (mode === 'auto') return AUTO_COVER;
  if (mode === 'frame') return { mode, atMs: 0, image: null };
  if (mode === 'cinematic') return { mode, atMs: made?.atMs ?? 0, image: made?.image ?? null };
  return { mode, image: null };
}

/** The ways a cover can be chosen, as cards (`ChoiceCards`). */
function ModeCards({ legend, modes, value, onChange, small = false }: { legend: string; modes: readonly Mode[]; value: Mode; onChange: (next: Mode) => void; small?: boolean }) {
  const t = useT();
  return (
    <ChoiceCards
      legend={legend}
      options={modes.map((mode) => ({ value: mode, icon: MODE_ICON[mode], title: t(MODE_WORDS[mode].title), hint: t(MODE_WORDS[mode].hint) }))}
      value={value}
      onChange={onChange}
      small={small}
    />
  );
}

/**
 * A moment of the clip, chosen on a strip of its own frames. The strip's pictures are drawn from the window's one
 * video (`PreviewHandle.strip`), the window's preview holds on the moment as the slider moves, and once the slider
 * rests the moment is kept, with its frame as a picture when one is wanted. A frame drawn for a moment already left
 * behind is dropped.
 */
function MomentPicker({
  preview,
  latest,
  atMs,
  wantsPicture,
  onChange,
}: {
  preview: { readonly current: PreviewHandle | null };
  /** the latest moment that may be chosen, in seconds */
  latest: number;
  atMs: number;
  /** whether the frame is wanted as a picture too (a platform takes one) */
  wantsPicture: boolean;
  onChange: (atMs: number, image: Blob | null) => void;
}) {
  const t = useT();
  const id = useSteadyId();
  const turn = useRef(0);
  const report = useRef(onChange);
  useEffect(() => {
    report.current = onChange;
  });
  const [at, setAt] = useState(atMs / 1000);
  const [frames, setFrames] = useState<readonly string[] | null>(null);
  const limit = Math.max(0, latest);

  useEffect(() => {
    let live = true;
    const handle = preview.current;
    // a clip with no small copy has no frames: the slider alone chooses its moment
    if (!handle) setFrames([]);
    else
      void handle.strip(STRIP_FRAMES).then((made) => {
        if (live) setFrames(made);
      });
    return () => {
      live = false;
    };
  }, [preview]);

  useEffect(() => {
    // not until the strip is drawn: the strip moves the same video along the clip
    if (frames === null) return undefined;
    const mine = ++turn.current;
    const timer = setTimeout(() => {
      void (async () => {
        // the moment is shown either way; its frame is drawn too where a platform takes a picture
        const image = wantsPicture ? ((await preview.current?.frameAt(at)) ?? null) : null;
        if (!wantsPicture) await preview.current?.hold(at);
        if (mine === turn.current) report.current(Math.round(at * 1000), image);
      })();
    }, SETTLE_MS);
    return () => clearTimeout(timer);
  }, [at, frames, preview, wantsPicture]);

  const share = limit === 0 ? 0 : Math.min(1, at / limit);
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between gap-3">
        <label htmlFor={id} className="eyebrow">
          {t('pub.f.cover.frameLabel')}
        </label>
        <span className="ltr-num font-mono text-mono-sm tabular-nums text-ink-700">{t('pub.f.cover.at', { time: duration(at) })}</span>
      </div>
      {/* the strip runs with the page's direction, as the slider over it does */}
      <div className="relative h-16 overflow-clip rounded-in border border-ink-150 bg-ink-50 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-brand-500/40">
        <div aria-hidden className="flex size-full">
          {Array.from({ length: STRIP_FRAMES }, (_, index) => {
            const src = frames?.[index];
            return src ? (
              // eslint-disable-next-line @next/next/no-img-element -- reason: a frame drawn in the page, kept as a data address
              <img key={index} src={src} alt="" draggable={false} className="h-full min-w-0 flex-1 object-cover" />
            ) : (
              <span key={index} className={cn('h-full min-w-0 flex-1', frames === null && 'skeleton')} />
            );
          })}
        </div>
        {/* the moment chosen: a white line the width of a finger's aim, ringed so it shows on any frame */}
        <span
          aria-hidden
          className="pointer-events-none absolute inset-y-0 w-1 -translate-x-1/2 rounded-full bg-white shadow-[0_0_0_1.5px_var(--ink-900)] rtl:translate-x-1/2"
          style={{ insetInlineStart: `${share * 100}%` }}
        />
        <input
          id={id}
          type="range"
          min={0}
          max={limit}
          step={0.1}
          value={Math.min(at, limit)}
          disabled={limit === 0}
          onChange={(event) => setAt(Number(event.target.value))}
          aria-valuetext={duration(at)}
          className="absolute inset-0 size-full cursor-ew-resize opacity-0"
        />
      </div>
    </div>
  );
}

/** A picture of the person's: dropped on its slot or picked, read and made small enough here, or refused with why. */
export function PictureSlot({ image, onChange, legend }: { image: Blob | null; onChange: (image: Blob | null) => void; legend?: string }) {
  const t = useT();
  const statusId = useSteadyId();
  const url = useObjectUrl(image);
  const [failed, setFailed] = useState(false);
  const [reading, setReading] = useState(false);
  const [over, setOver] = useState(false);

  /** the person's latest word: a picture still being read for an earlier one is let go */
  const turn = useRef(0);
  // a slot that leaves is the person's latest word too: its report would choose "upload" again
  useEffect(
    () => () => {
      turn.current += 1;
    },
    [],
  );

  const take = (file: File | undefined): void => {
    if (!file) return;
    const mine = ++turn.current;
    setReading(true);
    void coverFromFile(file).then((made) => {
      if (mine !== turn.current) return;
      setReading(false);
      setFailed(made === null);
      if (made) onChange(made);
    });
  };

  return (
    <div className="flex flex-col gap-1.5">
      {legend ? <span className="eyebrow">{legend}</span> : null}
      <div
        onDragOver={(event) => {
          event.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(event) => {
          event.preventDefault();
          setOver(false);
          take(event.dataTransfer.files[0]);
        }}
        className={cn(
          'flex items-center gap-3 rounded-in border p-3 transition-colors duration-150 ease-brand',
          // an empty slot waits for a file: the one place a dashed edge belongs beside the Soon mark
          url ? 'border-ink-150 bg-white' : 'border-dashed border-ink-300 bg-ink-50',
          over && 'border-ink-900 bg-white',
        )}
      >
        {url ? (
          // eslint-disable-next-line @next/next/no-img-element -- reason: a picture the person picked, read from memory by its object address
          <img src={url} alt={t('pub.f.cover.alt')} className="aspect-[9/16] w-12 shrink-0 rounded-md object-cover ring-1 ring-ink-150" />
        ) : (
          <span aria-hidden className="grid aspect-[9/16] w-12 shrink-0 place-items-center rounded-md bg-white text-ink-500 ring-1 ring-ink-150">
            <Icon name={reading ? 'spinner' : 'thumbnail'} size={18} className={reading ? 'animate-spin motion-reduce:animate-none' : undefined} />
          </span>
        )}
        <div className="flex min-w-0 flex-1 flex-col items-start gap-2">
          <p className="text-sm text-ink-700">{url ? t('pub.f.cover.uploadHint') : t('pub.cover.drop')}</p>
          <div className="flex flex-wrap items-center gap-2">
            <label className="relative inline-flex h-[30px] cursor-pointer items-center gap-1.5 rounded-full border border-ink-200 bg-white px-3 text-sm font-medium text-ink-800 transition-colors duration-150 ease-brand hover:border-ink-300 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-brand-500/40">
              <input
                type="file"
                accept="image/jpeg,image/png"
                aria-describedby={statusId}
                className="absolute inset-0 cursor-pointer opacity-0"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  // the same file chosen twice still answers
                  event.target.value = '';
                  take(file);
                }}
              />
              <Icon name="upload" size={13} />
              {url ? t('pub.cover.replace') : t('pub.f.cover.pick')}
            </label>
            {url ? (
              <Button
                size="sm"
                variant="ghost"
                icon="trash"
                onClick={() => {
                  turn.current += 1;
                  setReading(false);
                  setFailed(false);
                  onChange(null);
                }}
              >
                {t('pub.cover.remove')}
              </Button>
            ) : null}
          </div>
        </div>
      </div>
      <p id={statusId} role="status" className="text-xs text-critical-ink">
        {failed ? t('pub.f.cover.failed') : ''}
      </p>
    </div>
  );
}

/** One way to choose a cover, with what it needs under it: nothing, a moment, a picture, or the cinematic cover's maker. */
function CoverChoice({
  legend,
  modes,
  value,
  onChange,
  preview,
  latest,
  wantsPicture,
  cinematic = null,
  small = false,
}: {
  legend: string;
  modes: readonly Mode[];
  value: CoverPick;
  onChange: (next: CoverPick) => void;
  preview: { readonly current: PreviewHandle | null };
  latest: number;
  wantsPicture: boolean;
  /** the clip's cinematic cover, where it can be made: the shared cover alone offers it */
  cinematic?: Cinematic | null;
  small?: boolean;
}) {
  return (
    <div className="flex flex-col gap-3">
      <ModeCards legend={legend} modes={modes} value={value.mode} onChange={(mode) => onChange(freshPick(mode, cinematic?.made ?? null))} small={small} />
      {value.mode === 'frame' ? (
        <MomentPicker preview={preview} latest={latest} atMs={value.atMs} wantsPicture={wantsPicture} onChange={(atMs, image) => onChange({ mode: 'frame', atMs, image })} />
      ) : null}
      {value.mode === 'upload' ? <PictureSlot image={value.image} onChange={(image) => onChange({ mode: 'upload', image })} /> : null}
      {value.mode === 'cinematic' && cinematic ? (
        // a frame that will not do as a cinematic cover can still be the cover itself: the moment it was painted from
        <CinematicMaker cinematic={cinematic} onUseMoment={(atMs) => onChange({ mode: 'frame', atMs, image: null })} />
      ) : null}
    </div>
  );
}

/** A line of the list: a part that says something beside the platform, and what may be done about it. */
function Line({ logo, name, children, end }: { logo: ReactNode; name: string; children: ReactNode; end?: ReactNode }) {
  return (
    <div className="flex items-start gap-3">
      {logo}
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold text-ink-900">
          <bdi>{name}</bdi>
        </p>
        <p className="text-xs leading-relaxed text-ink-600">{children}</p>
      </div>
      {end}
    </div>
  );
}

export function CoverStep({
  accounts,
  covers,
  onCovers,
  seconds,
  hasPreview,
  preview,
  inApp,
  cinematic,
}: {
  /** the accounts the clip goes to */
  accounts: readonly DraftAccount[];
  covers: Covers;
  onCovers: (next: Covers) => void;
  /** the clip's length, as its run reported it */
  seconds: number | null;
  /** whether the clip's run kept a small copy: a moment is chosen on it */
  hasPreview: boolean;
  /** the window's standing preview, which shows and draws a moment */
  preview: { readonly current: PreviewHandle | null };
  /** the platforms whose post is finished in their own app this time: their cover is chosen there (ADR-126) */
  inApp: readonly PublishingPlatform[];
  /** the clip's cinematic cover, while the editor is there to paint one (ADR-151); null otherwise */
  cinematic: Cinematic | null;
}) {
  const t = useT();
  const customId = useSteadyId();
  const [custom, setCustom] = useState<CoverPlatform | null>(null);
  // one line a platform: two accounts of one platform are given the same cover
  const platforms = [...new Set(accounts.map((account) => account.platform))];
  const customisable = platforms.filter(isCoverPlatform).filter((platform) => !inApp.includes(platform));
  const means = { hasPreview, canPaint: cinematic !== null };
  const setOwn = (platform: CoverPlatform, pick: CoverPick | null): void => {
    const others: Covers['own'] = Object.fromEntries(Object.entries(covers.own).filter(([key]) => key !== platform));
    onCovers({ ...covers, own: pick ? { ...others, [platform]: pick } : others });
  };

  return (
    <div className="flex flex-col gap-5">
      <Rise index={0}>
        <div>
          <h3 className="text-sub font-semibold text-ink-900">{t('pub.cover.title')}</h3>
          <p className="mt-1 text-body text-ink-600">{t('pub.cover.lede')}</p>
        </div>
      </Rise>
      <Rise index={1}>
        <CoverChoice
          legend={t('pub.cover.mode')}
          modes={sharedModes(means)}
          value={covers.shared}
          onChange={(shared) => onCovers({ ...covers, shared })}
          preview={preview}
          latest={seconds ?? 0}
          // drawn whenever a moment is chosen: a platform that takes a picture may be turned on later
          wantsPicture
          cinematic={cinematic}
        />
        {hasPreview ? null : <p className="mt-2 text-xs text-ink-600">{t('pub.f.cover.noFrame')}</p>}
      </Rise>
      {platforms.length > 0 ? (
        <Rise index={2}>
          <section className="flex flex-col gap-2">
            <h4 className="eyebrow">{t('pub.cover.where')}</h4>
            <ul className="sheet-tile flex flex-col px-3.5">
              {platforms.map((platform) => {
                const name = platformNameOf(platform);
                const finished = inApp.includes(platform);
                const saying = coverSaying(platform, covers, hasPreview, finished);
                const own = !finished && isCoverPlatform(platform) && covers.own[platform] !== undefined;
                return (
                  <li key={platform} className="rule-dotted py-3">
                    <Line
                      logo={<PlatformLogo id={platform} box="size-8 shrink-0 rounded-full ring-1 ring-ink-150" />}
                      name={name}
                      end={
                        own ? (
                          <span className="shrink-0 rounded-full border border-ink-200 bg-ink-50 px-2.5 py-[3px] text-xs font-medium text-ink-700">{t('pub.cover.own')}</span>
                        ) : null
                      }
                    >
                      {t(SAYINGS[saying], { platform: name })}
                    </Line>
                  </li>
                );
              })}
            </ul>
          </section>
        </Rise>
      ) : null}
      {customisable.length > 0 ? (
        <Rise index={3}>
          <div className="sheet-tile">
            <button
              type="button"
              aria-expanded={custom !== null}
              aria-controls={customId}
              onClick={() => setCustom((now) => (now === null ? (customisable[0] ?? null) : null))}
              className="group flex w-full items-center gap-3 rounded-in px-3.5 py-3 text-start transition-colors duration-150 ease-brand hover:bg-ink-50"
            >
              <span aria-hidden className="grid size-8 shrink-0 place-items-center rounded-full bg-ink-50 text-ink-700 ring-1 ring-ink-150">
                <Icon name="sliders" size={15} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-body font-semibold text-ink-900">{t('pub.cover.custom')}</span>
                <span className="block text-xs text-ink-600">{t('pub.cover.custom.hint')}</span>
              </span>
              <Icon name="chevron-down" size={16} className={cn('shrink-0 text-ink-600 transition-transform duration-300 ease-brand', custom !== null && 'rotate-180')} />
            </button>
            <div id={customId} className="collapse-rows" data-open={custom !== null}>
              <div className="min-h-0 overflow-hidden" inert={custom === null}>
                <div className="flex flex-col gap-4 border-t border-ink-150 px-3.5 pb-4 pt-3.5">
                  <div role="group" aria-label={t('pub.cover.custom')} className="flex flex-wrap gap-1.5">
                    {customisable.map((platform) => {
                      const on = custom === platform;
                      return (
                        <button
                          key={platform}
                          type="button"
                          aria-pressed={on}
                          onClick={() => setCustom(platform)}
                          className={cn(
                            'inline-flex h-[32px] items-center gap-1.5 rounded-full border ps-1 pe-3 text-sm font-medium transition-colors duration-150 ease-brand',
                            on ? 'border-ink-900 bg-white text-ink-900' : 'border-ink-200 bg-white text-ink-600 hover:text-ink-900',
                          )}
                        >
                          <PlatformLogo id={platform} box="size-6 rounded-full" />
                          <bdi>{platformNameOf(platform)}</bdi>
                          {covers.own[platform] !== undefined ? <span aria-hidden className="size-1.5 rounded-full bg-ink-900" /> : null}
                        </button>
                      );
                    })}
                  </div>
                  {custom ? (
                    <OwnCover
                      key={custom}
                      platform={custom}
                      pick={covers.own[custom] ?? null}
                      onPick={(pick) => setOwn(custom, pick)}
                      means={means}
                      seconds={seconds}
                      preview={preview}
                    />
                  ) : null}
                </div>
              </div>
            </div>
          </div>
        </Rise>
      ) : null}
      <Rise index={4}>
        <p className="flex items-center gap-1.5 text-xs text-ink-600">
          <Icon name="info" size={13} className="shrink-0" />
          {t('pub.cover.kept')}
        </p>
      </Rise>
    </div>
  );
}

/** One platform's own cover: the ways its API takes one, and the way back to the clip's. */
function OwnCover({
  platform,
  pick,
  onPick,
  means,
  seconds,
  preview,
}: {
  platform: CoverPlatform;
  /** the cover given to this platform alone; null while it follows the clip's */
  pick: CoverPick | null;
  onPick: (next: CoverPick | null) => void;
  means: CoverMeans;
  seconds: number | null;
  preview: { readonly current: PreviewHandle | null };
}) {
  const t = useT();
  const modes = ownModes(platform, means);
  const name = platformNameOf(platform);
  if (pick === null) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="min-w-0 flex-1 text-sm text-ink-700">{t('pub.cover.customFor', { platform: name })}</p>
        <Button size="sm" variant="paper" icon="plus" onClick={() => onPick(freshPick(modes[0] ?? 'auto'))}>
          {t('pub.cover.custom')}
          <span className="sr-only"> — {name}</span>
        </Button>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-3">
      <CoverChoice
        legend={t('pub.cover.customFor', { platform: name })}
        modes={modes}
        value={pick}
        onChange={onPick}
        preview={preview}
        latest={latestSeconds(platform, seconds)}
        wantsPicture={coverTaking(platform) === 'picture'}
        small
      />
      <div>
        <Button size="sm" variant="ghost" icon="refresh" onClick={() => onPick(null)}>
          {t('pub.cover.shared')}
          <span className="sr-only"> — {name}</span>
        </Button>
      </div>
    </div>
  );
}
