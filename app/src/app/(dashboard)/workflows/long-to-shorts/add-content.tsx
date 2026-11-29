'use client';

import { useEffect, useId, useState, type FormEvent, type RefObject } from 'react';

import Image from 'next/image';

import { cn } from '@/lib/cn';
import { ENGINE_REGISTRY } from '@/lib/engines/registry';
import type { MessageKey } from '@/lib/messages';
import { useRole } from '@/lib/org/role-context';
import { can } from '@/lib/org/types';
import { PLATFORM_IDS, PLATFORMS } from '@/lib/platforms/brand';
import { useT } from '@/lib/prefs';
import { isolate } from '@/lib/text';
import { MAX_LINK_LENGTH, youtubeVideoId } from '@/lib/templates/content-repost/link';
import type { RunFormat } from '@/lib/templates/content-repost/stories';
import { useWorkspace } from '@/lib/workspace/provider';
import type { EngineConnection } from '@/lib/workspace/types';
import { PlatformMark, usePlatformCycle } from '@/components/platforms/PlatformTheme';
import { Button } from '@/components/ui/Button';
import { Icon, type IconName } from '@/components/ui/Icon';
import { tallInputClass } from '@/components/ui/Modal';
import { Segmented } from '@/components/ui/Segmented';
import { TemplateSoonBadge } from '@/components/ui/SoonBadge';
import { SpringSelect } from '@/components/ui/SpringSelect';
import { Empty } from '@/components/ui/States';

import { clipsInstallOf, isSetUp } from '../clips-model';
import { ClipsSetUp, ClipsTarget } from '../clips-set-up';
import { ScreenArt, StackArt } from './art';
import { FullStoryXControls } from './full-storyx';
import { ModeSwap, StoryBars } from './storyx-bands';

/**
 * ── Add content (ADR-114 #3 and #4; the owner's frame-14 design, 2026-11-16) ──
 *
 * The design's three bands, in its order and shape: full automation, drawn in its place and locked (its plates in
 * the page's colour, the platform's own logo on them); one video by its link, which is what works today and holds
 * the page's one ink control; and how a video goes, with the way to the tour.
 */

/**
 * What a video was asked to be processed with: the install it goes through, the connection that holds it, and what
 * it becomes, clips or StoryX's stories, as the tab its link was typed in (ADR-141).
 */
export type ProcessRequest = {
  readonly installId: string;
  readonly connectionId: string;
  readonly label: string;
  readonly link: string;
  readonly format: RunFormat;
};

/** A band's two tabs, clips or StoryX: the same workflow, the band's words and choices for each. */
type BandTab = { readonly key: RunFormat; readonly label: MessageKey; readonly icon: IconName };

/**
 * What full automation does, in the order a video goes: picked up from YouTube (its own icon), cut, voiced and
 * captioned, published to the platform the page shows now (that platform's own logo) and read back. Each line
 * under a step names the platform shown, so the five steps read as that platform's.
 */
type FeatureTile = { readonly kind: 'source' } | { readonly kind: 'platform' } | { readonly kind: 'icon'; readonly icon: IconName };
const AUTO_FEATURES = [
  { title: 'lts.auto.f.import', detail: 'lts.auto.d.import', tile: { kind: 'source' } },
  { title: 'lts.auto.f.process', detail: 'lts.auto.d.process', tile: { kind: 'icon', icon: 'scissors' } },
  { title: 'lts.auto.f.language', detail: 'lts.auto.d.language', tile: { kind: 'icon', icon: 'captions' } },
  { title: 'lts.auto.f.publish', detail: 'lts.auto.d.publish', tile: { kind: 'platform' } },
  { title: 'lts.auto.f.insights', detail: 'lts.auto.d.insights', tile: { kind: 'icon', icon: 'trending-up' } },
] as const satisfies readonly { title: MessageKey; detail: MessageKey; tile: FeatureTile }[];

/** What Full StoryX will do, in the order a video goes: noticed, its moments chosen, a hook for each, out as stories. */
const STORYX_FEATURES = [
  { title: 'lts.fullstoryx.f.import', detail: 'lts.fullstoryx.d.import', tile: { kind: 'source' } },
  { title: 'lts.fullstoryx.f.pick', detail: 'lts.fullstoryx.d.pick', tile: { kind: 'icon', icon: 'scissors' } },
  { title: 'lts.fullstoryx.f.hook', detail: 'lts.fullstoryx.d.hook', tile: { kind: 'icon', icon: 'wand' } },
  { title: 'lts.fullstoryx.f.publish', detail: 'lts.fullstoryx.d.publish', tile: { kind: 'icon', icon: 'film' } },
] as const satisfies readonly { title: MessageKey; detail: MessageKey; tile: FeatureTile }[];

const AUTO_TABS: readonly BandTab[] = [
  { key: 'clips', label: 'lts.auto.mode.clips', icon: 'zap' },
  { key: 'stories', label: 'lts.auto.mode.storyx', icon: 'film' },
];

const MANUAL_TABS: readonly BandTab[] = [
  { key: 'clips', label: 'lts.mode.clips', icon: 'layers' },
  { key: 'stories', label: 'lts.mode.storyx', icon: 'film' },
];

/** A band's tabs, at its top: each names its panel, which names itself by the tab that is open (the ARIA tabs pattern). */
function BandTabs({
  tabs,
  value,
  onChange,
  label,
  panelId,
}: {
  tabs: readonly BandTab[];
  value: RunFormat;
  onChange: (next: RunFormat) => void;
  label: MessageKey;
  panelId: string;
}) {
  const t = useT();
  return (
    <Segmented
      look="page"
      size="sm"
      grow={false}
      label={t(label)}
      value={value}
      onChange={onChange}
      items={tabs.map((tab) => ({ key: tab.key, label: t(tab.label), icon: tab.icon }))}
      panel={{ id: panelId, tabId: (key) => `${panelId}-${key}` }}
      className="mb-5 w-fit"
    />
  );
}

const HOW_STEPS = [
  { title: 'lts.how.1', icon: 'link' },
  { title: 'lts.how.2', icon: 'layers' },
  { title: 'lts.how.3', icon: 'send' },
] as const satisfies readonly { title: MessageKey; icon: IconName }[];

/** A band of the page: the paper, the design's large radius, its padding. */
const BAND = 'surface-paper rounded-shell p-5 sm:p-6 lg:p-7';

/** The tile an icon sits in beside a band's title: white lit faintly in the platform's colour, flat, no shadow. */
function TitleTile({ icon }: { icon: IconName }) {
  return (
    <span aria-hidden className="platform-chip grid h-12 w-12 shrink-0 place-items-center rounded-xl text-[color:var(--platform-ink)]">
      <Icon name={icon} size={20} />
    </span>
  );
}

/** YouTube's own icon, untouched, where a part of the page is YouTube's: its source and its links. */
function YouTubeIcon({ width }: { width: number }) {
  const brand = PLATFORMS.youtube;
  return <Image src={brand.logo} alt="" aria-hidden width={brand.width} height={brand.height} unoptimized style={{ width, height: 'auto' }} className="shrink-0" />;
}

/** A step's tile: YouTube's icon for the source, the shown platform's logo on its ground, or a glyph on its grade. */
function StepTile({ tile }: { tile: FeatureTile }) {
  const shape = 'relative z-[1] grid h-12 w-12 shrink-0 place-items-center rounded-xl';
  if (tile.kind === 'source') {
    return (
      <span aria-hidden className={cn(shape, 'platform-chip')}>
        <YouTubeIcon width={26} />
      </span>
    );
  }
  if (tile.kind === 'platform') {
    return (
      <span aria-hidden className={cn(shape, 'bg-[color:var(--platform-ground)] ring-1 ring-inset ring-[color:var(--platform-line)]')}>
        <PlatformMark size={26} />
      </span>
    );
  }
  return (
    <span aria-hidden className={cn(shape, 'platform-tile')}>
      <Icon name={tile.icon} size={20} />
    </span>
  );
}

/**
 * A line in the shown platform's words. Every platform's line waits in the same cell, so the step keeps its
 * height as they swap, and only the one shown is read out.
 */
function PlatformLine({ words }: { words: MessageKey }) {
  const t = useT();
  const { current } = usePlatformCycle();
  return (
    <span className="grid">
      {PLATFORM_IDS.map((id) => (
        <span
          key={id}
          aria-hidden={id !== current}
          className={cn('[grid-area:1/1] transition-opacity duration-500 ease-brand', id === current ? 'opacity-100' : 'opacity-0')}
        >
          {t(words, { platform: isolate(PLATFORMS[id].name) })}
        </span>
      ))}
    </span>
  );
}

/** Where the tour finds the parts of this tab it speaks of. */
export const TOUR_PARTS = { link: 'lts-link', go: 'lts-go', publish: 'lts-how-3' } as const;

export function AddContent({
  connections,
  linkField,
  onProcess,
  onTour,
  onChannel,
}: {
  connections: readonly EngineConnection[];
  /** the link field, so the page can hand it back to the person after a run starts */
  linkField: RefObject<HTMLInputElement | null>;
  onProcess: (request: ProcessRequest) => void;
  onTour: () => void;
  /** opens the channel's videos tab */
  onChannel: () => void;
}) {
  const { view } = useWorkspace();
  // the install full automation runs on: the first connection where the workflow is set up
  const installId = connections.map((connection) => clipsInstallOf(view.data.installs, connection.id)).find((install) => isSetUp(install))?.id ?? null;
  return (
    <div className="flex flex-col gap-6 lg:gap-8">
      <FullAutomation installId={installId} onChannel={onChannel} />
      <OneVideo connections={connections} linkField={linkField} onProcess={onProcess} />
      <HowItWorks onTour={onTour} />
    </div>
  );
}

/**
 * Full automation and Full StoryX in their place. Full automation of clips is still drawn and locked: its two
 * controls stand as they will and are offered to nobody. Full StoryX works (ADR-139, ADR-141): its switch, its
 * channel, its last videos and its settings are the real controls (`full-storyx.tsx`). On a phone only the name and
 * the sentence of the locked one are kept, so the link field under it is not a screen away.
 */
function FullAutomation({ installId, onChannel }: { installId: string | null; onChannel: () => void }) {
  const t = useT();
  const titleId = useId();
  const panelId = useId();
  const [mode, setMode] = useState<RunFormat>('clips');
  const stories = mode === 'stories';
  const features = stories ? STORYX_FEATURES : AUTO_FEATURES;
  return (
    <section
      aria-labelledby={titleId}
      className={cn(
        BAND,
        // the platform's light from the side the picture stands on: the start, which is the right in Arabic
        'border-[color:var(--platform-line)] bg-[linear-gradient(100deg,var(--platform-wash)_0%,rgba(255,255,255,0)_62%)] rtl:bg-[linear-gradient(260deg,var(--platform-wash)_0%,rgba(255,255,255,0)_62%)]',
      )}
    >
      <BandTabs tabs={AUTO_TABS} value={mode} onChange={setMode} label="lts.auto.tabs" panelId={panelId} />
      {/* wide: the picture down the start, the name and the two controls side by side, the steps across under both.
          Narrower: the picture beside one column of the name, the steps and the controls, in that order */}
      <div id={panelId} role="tabpanel" aria-labelledby={`${panelId}-${mode}`}>
      <div
        role="group"
        aria-labelledby={titleId}
        aria-disabled={stories ? undefined : 'true'}
        className="grid items-center gap-6 lg:grid-cols-[180px_minmax(0,1fr)] lg:gap-x-7 min-[1400px]:grid-cols-[210px_minmax(0,1fr)_minmax(0,310px)]"
      >
        <StackArt className="hidden w-full lg:col-start-1 lg:row-span-3 lg:row-start-1 lg:block min-[1400px]:row-span-2 min-[1400px]:row-start-1" />
        <div className="min-w-0 lg:col-start-2 lg:row-start-1">
          <ModeSwap mode={mode}>
            <div className="flex items-center gap-4">
              <TitleTile icon={stories ? 'film' : 'zap'} />
              <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5">
                <h2 id={titleId} className="text-tile font-bold tracking-tight text-ink-900 sm:text-hero">
                  {t(stories ? 'lts.fullstoryx.title' : 'lts.auto.title')}
                </h2>
                {stories ? null : <TemplateSoonBadge id="content-repost" />}
              </div>
            </div>
            <p className="mt-3 max-w-prose text-sub leading-relaxed text-ink-600">{t(stories ? 'lts.fullstoryx.body' : 'lts.auto.body')}</p>
          </ModeSwap>
        </div>
        <ol
          aria-label={t(stories ? 'lts.fullstoryx.features' : 'lts.auto.features')}
          className={cn(
            'hidden grid-cols-3 gap-x-4 gap-y-5 sm:grid lg:col-start-2 lg:row-start-2 lg:border-t lg:border-[color:var(--paper-line)] lg:pt-6 min-[1400px]:col-span-2 min-[1400px]:col-start-2',
            stories ? 'min-[1400px]:grid-cols-4' : 'min-[1400px]:grid-cols-5',
          )}
        >
          {features.map((feature, i) => (
            <li
              key={feature.title}
              className={cn(
                'relative flex flex-col items-center gap-2.5 text-center',
                // the way a video goes: a hairline in the platform's grade from each step's tile to the next, when the
                // steps sit in a row
                i < features.length - 1 &&
                  'min-[1400px]:after:absolute min-[1400px]:after:top-6 min-[1400px]:after:start-[calc(50%+32px)] min-[1400px]:after:end-[calc(-50%+16px)] min-[1400px]:after:h-px min-[1400px]:after:bg-[linear-gradient(90deg,var(--platform-1),var(--platform-4))] min-[1400px]:after:opacity-50',
              )}
            >
              <StepTile tile={feature.tile} />
              <span className="min-w-0 text-sm font-semibold leading-snug text-ink-900">{t(feature.title)}</span>
              <span className="min-w-0 text-xs leading-snug text-ink-600">
                {/* a story goes to two platforms, named as they are; a clip's step names the platform shown */}
                {stories ? t(feature.detail) : <PlatformLine words={feature.detail} />}
              </span>
            </li>
          ))}
        </ol>
        {stories ? (
          <div className="flex flex-col gap-4 lg:col-start-2 lg:row-start-3 lg:border-t lg:border-[color:var(--paper-line)] lg:pt-6 min-[1400px]:col-start-3 min-[1400px]:row-start-1 min-[1400px]:border-s min-[1400px]:border-t-0 min-[1400px]:pt-0 min-[1400px]:ps-7">
            <FullStoryXControls installId={installId} onChannel={onChannel} />
          </div>
        ) : (
        <div className="hidden flex-col gap-4 sm:flex lg:col-start-2 lg:row-start-3 lg:border-t lg:border-[color:var(--paper-line)] lg:pt-6 min-[1400px]:col-start-3 min-[1400px]:row-start-1 min-[1400px]:border-s min-[1400px]:border-t-0 min-[1400px]:pt-0 min-[1400px]:ps-7">
          <div className="flex items-center justify-between gap-3">
            <span className="text-sub font-semibold text-ink-900">{t('lts.auto.enable')}</span>
            {/* a switch as it will stand, off: drawn, never a control */}
            <span aria-hidden className="relative h-[30px] w-[52px] shrink-0 rounded-full bg-ink-150 ring-1 ring-ink-200">
              <span className="absolute start-[3px] top-[3px] h-6 w-6 rounded-full bg-white ring-1 ring-ink-200" />
            </span>
          </div>
          <div>
            <span className="mb-2 block text-card font-semibold text-ink-900">{t('lts.auto.channel')}</span>
            <span className="flex h-12 items-center gap-3 rounded-in bg-white px-3.5 text-body text-ink-700 ring-1 ring-ink-150">
              <YouTubeIcon width={24} />
              <span className="min-w-0 flex-1 truncate">{t('lts.auto.channel.pick')}</span>
              <Icon name="chevron-down" size={15} className="shrink-0 text-ink-500" />
            </span>
          </div>
          <p className="flex items-start gap-2 text-xs leading-relaxed text-ink-600">
            <Icon name="info" size={13} className="mt-[2px] shrink-0" />
            {t('lts.auto.note')}
          </p>
        </div>
        )}
      </div>
      </div>
    </section>
  );
}

/**
 * One video, by its link, on one of the connections clips can be made on: the engine is chosen first when there
 * are several. Set up, it is the link field and "Process video"; otherwise what the server would say and the
 * control that sets it up.
 */
function OneVideo({
  connections,
  linkField,
  onProcess,
}: {
  connections: readonly EngineConnection[];
  linkField: RefObject<HTMLInputElement | null>;
  onProcess: (request: ProcessRequest) => void;
}) {
  const t = useT();
  const titleId = useId();
  const engineId = useId();
  const panelId = useId();
  const [chosen, setChosen] = useState<string>(connections[0]?.id ?? '');
  const [justSetUp, setJustSetUp] = useState(false);
  // what the link becomes: clips, or StoryX's stories (ADR-141); the same field and the same workflow
  const [mode, setMode] = useState<RunFormat>('clips');
  const stories = mode === 'stories';
  const connection = connections.find((c) => c.id === chosen) ?? connections[0];

  // just set up: the field the person came for takes the focus the vanished button had
  useEffect(() => {
    if (justSetUp) linkField.current?.focus();
  }, [justSetUp, linkField]);

  return (
    <section
      aria-labelledby={titleId}
      className={cn(
        BAND,
        // the other end of the platform's grade, so the two bands read as one platform without repeating each other
        'border-[color:var(--platform-line)] bg-[linear-gradient(100deg,var(--platform-wash-2)_0%,rgba(255,255,255,0)_58%)] rtl:bg-[linear-gradient(260deg,var(--platform-wash-2)_0%,rgba(255,255,255,0)_58%)]',
      )}
    >
      <div className="grid items-center gap-6 lg:grid-cols-[180px_minmax(0,1fr)] xl:grid-cols-[210px_minmax(0,1fr)]">
        <ScreenArt className="hidden w-full lg:block" />
        <div className="min-w-0">
          <BandTabs tabs={MANUAL_TABS} value={mode} onChange={setMode} label="lts.mode.tabs" panelId={panelId} />
          <div id={panelId} role="tabpanel" aria-labelledby={`${panelId}-${mode}`}>
          <ModeSwap mode={mode}>
            <div className="flex items-center gap-4">
              <TitleTile icon={stories ? 'film' : 'link'} />
              <h2 id={titleId} className="text-tile font-bold tracking-tight text-ink-900 sm:text-hero">
                {t(stories ? 'lts.storyx.title' : 'lts.manual.title')}
              </h2>
            </div>
            <p className="mt-3 max-w-prose text-sub leading-relaxed text-ink-600">{t(stories ? 'lts.storyx.body' : 'lts.manual.body')}</p>
            {stories ? <StoryBars className="mt-4" /> : null}
          </ModeSwap>
          <div className="mt-5">
            {!connection ? (
              <Empty icon="server" headline={t('clips.err.notInstalled')} action={{ label: t('nav.engines'), href: '/engines' }} compact />
            ) : (
              <div className="flex flex-col gap-3">
                {connections.length > 1 ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <label htmlFor={engineId} className="text-xs font-medium text-ink-600">
                      {t('clips.add.engine')}
                    </label>
                    <SpringSelect
                      id={engineId}
                      float
                      size="sm"
                      className="w-auto"
                      value={connection.id}
                      onChange={setChosen}
                      options={connections.map((c) => ({ value: c.id, label: c.label || ENGINE_REGISTRY[c.engine].name }))}
                    />
                  </div>
                ) : null}
                <OnConnection connection={connection} format={mode} linkField={linkField} onSetUp={() => setJustSetUp(true)} onProcess={onProcess} />
              </div>
            )}
          </div>
          </div>
        </div>
      </div>
    </section>
  );
}

/** What one connection offers: the link form where clips are set up on it, the control that sets them up where they are not. */
function OnConnection({
  connection,
  format,
  linkField,
  onSetUp,
  onProcess,
}: {
  connection: EngineConnection;
  /** what the link becomes: the band's open tab */
  format: RunFormat;
  linkField: RefObject<HTMLInputElement | null>;
  onSetUp: () => void;
  onProcess: (request: ProcessRequest) => void;
}) {
  const { view } = useWorkspace();
  const install = clipsInstallOf(view.data.installs, connection.id);
  const label = connection.label || ENGINE_REGISTRY[connection.engine].name;
  return (
    <ClipsTarget connectionId={connection.id} label={label}>
      {isSetUp(install) ? (
        <LinkForm linkField={linkField} onProcess={(link) => onProcess({ installId: install.id, connectionId: connection.id, label, link, format })} />
      ) : (
        <ClipsSetUp again={install !== null} onSetUp={onSetUp} />
      )}
    </ClipsTarget>
  );
}

/**
 * The link field and "Process video". The link is checked as it is typed, by the rule the server and the media
 * service use, and the button waits for a video's link: until then it is the quiet capsule and does nothing,
 * then it is the page's one filled control. It opens the setup window; nothing starts here. The field is
 * emptied by the page once a run has started (the form is mounted afresh), never by the opening itself.
 *
 * The button is held back with `aria-disabled`, never `disabled`: a disabled `Button` fades to 45% and its words
 * with it, and a button that disables itself under the finger drops focus to the page.
 */
function LinkForm({ linkField, onProcess }: { linkField: RefObject<HTMLInputElement | null>; onProcess: (link: string) => void }) {
  const t = useT();
  const mayMake = can(useRole(), 'workflows.manage');
  const [link, setLink] = useState('');
  const fieldId = useId();
  const hintId = useId();

  if (!mayMake) {
    return (
      <p className="flex items-start gap-1.5 text-xs text-ink-600">
        <Icon name="lock" size={12} className="mt-[2px] shrink-0" />
        {t('clips.readOnly')}
      </p>
    );
  }

  // read as pasted: `youtubeVideoId` takes off the spaces the media service takes off, and no others
  const isVideo = youtubeVideoId(link) !== null;
  const wrong = link.trim() !== '' && !isVideo;

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!isVideo) return;
    // the link stays in the field: a window closed without a start leaves the person where they were
    onProcess(link);
  };

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-2">
      <label htmlFor={fieldId} className="sr-only">
        {t('clips.link.label')}
      </label>
      <div className="flex flex-col gap-3 sm:flex-row">
        <div className="relative min-w-0 flex-1">
          <span className="pointer-events-none absolute inset-y-0 start-4 grid place-items-center">
            <YouTubeIcon width={26} />
          </span>
          <input
            ref={linkField}
            id={fieldId}
            data-tour={TOUR_PARTS.link}
            value={link}
            onChange={(event) => setLink(event.target.value)}
            // text, not url: a link pasted without its https:// is still a video's link
            type="text"
            inputMode="url"
            // a link reads left to right; the empty field keeps the page's direction, so its hint does too
            dir={link ? 'ltr' : undefined}
            autoComplete="off"
            spellCheck={false}
            maxLength={MAX_LINK_LENGTH}
            placeholder={t('lts.manual.placeholder')}
            aria-invalid={wrong || undefined}
            aria-describedby={hintId}
            className={cn(tallInputClass, 'ps-14')}
          />
        </div>
        <Button
          type="submit"
          data-tour={TOUR_PARTS.go}
          variant="platform"
          size="xl"
          shape="tile"
          icon="sparkles"
          aria-disabled={!isVideo || undefined}
          className="shrink-0 aria-disabled:cursor-not-allowed aria-disabled:[--edge-face:theme(colors.ink.600)]"
        >
          {t('lts.manual.go')}
        </Button>
      </div>
      <p id={hintId} className={cn('text-xs', wrong ? 'text-critical-ink' : 'sr-only')}>
        {wrong ? t('clips.link.invalid') : t('clips.link.hint')}
      </p>
    </form>
  );
}

/** How a video goes, in the design's three steps, and the way to the tour that shows it on the page itself. */
function HowItWorks({ onTour }: { onTour: () => void }) {
  const t = useT();
  const titleId = useId();
  return (
    // one row when the window holds the title, the three steps and the tour side by side; otherwise the title and
    // the tour on top and the steps under them across the band, so a step never wraps word by word
    <section
      aria-labelledby={titleId}
      className="surface-paper grid items-center gap-x-8 gap-y-4 rounded-shell px-5 py-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:px-6 min-[1400px]:grid-cols-[auto_minmax(0,1fr)_auto]"
    >
      <h2 id={titleId} className="flex items-center gap-2.5 text-card font-bold text-ink-900 sm:col-start-1 sm:row-start-1">
        <Icon name="info" size={18} className="shrink-0 text-ink-600" />
        {t('clips.how.title')}
      </h2>
      <ol className="flex flex-col gap-3 sm:col-span-2 sm:row-start-2 sm:flex-row sm:items-center sm:gap-4 min-[1400px]:col-span-1 min-[1400px]:col-start-2 min-[1400px]:row-start-1">
        {HOW_STEPS.map((step, i) => (
          <li key={step.title} className="flex flex-1 items-center gap-4">
            <div data-tour={i === HOW_STEPS.length - 1 ? TOUR_PARTS.publish : undefined} className="flex min-w-0 items-center gap-3 rounded-in">
              <span aria-hidden className="platform-chip grid h-11 w-11 shrink-0 place-items-center rounded-full text-[color:var(--platform-ink)]">
                <Icon name={step.icon} size={18} />
              </span>
              <span className="min-w-0 text-body font-medium text-ink-900">
                {/* plain text on purpose: in Arabic the point lands on the number's left and is read after it, as an
                    Arabic list writes "1."; an isolated left-to-right run would put it first (ISSUES ME-124) */}
                <span className="tnum">{i + 1}.</span> {t(step.title)}
              </span>
            </div>
            {i < HOW_STEPS.length - 1 ? <Icon name="arrow-right" size={16} className="ms-auto hidden shrink-0 text-ink-500 sm:block rtl:rotate-180" /> : null}
          </li>
        ))}
      </ol>
      <Button icon="play" shape="tile" onClick={onTour} className="justify-self-start sm:col-start-2 sm:row-start-1 sm:justify-self-end min-[1400px]:col-start-3">
        {t('lts.how.tour')}
      </Button>
    </section>
  );
}
