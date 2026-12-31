'use client';

import { AnimatePresence, motion } from 'framer-motion';
import Image from 'next/image';
import type { ReactNode } from 'react';

import { cn } from '@/lib/cn';
import { duration, fileSize } from '@/lib/format';
import type { MessageKey } from '@/lib/messages';
import { SPRING, springOf } from '@/lib/motion';
import { PLATFORMS } from '@/lib/platforms/brand';
import { useLocale, useT } from '@/lib/prefs';
import type { DoorId } from '@/lib/templates/content-repost/doors';
import { useDoorOpen } from '@/lib/templates/content-repost/open-doors';
import { useReduce } from '@/components/motion/reduce';
import { Icon, type IconName } from '@/components/ui/Icon';
import { DoorSoonBadge } from '@/components/ui/SoonBadge';

import type { SampleVideo } from './source-field';
import { chosenOf, type FieldState } from './source-field-model';
import { ArchiveIcon, CloudIcon, ComputerIcon, PhoneIcon } from './source-icons';

/**
 * ── The faces of the one field (`source-field.tsx`) ──────────────────────────
 *
 * The words and marks of the ways, a way's own row, and a video. The row a link is pasted in is `link-row.tsx`.
 */

const ROLL = springOf(340, 26);

export const WAY_WORDS = {
  automatic: { face: 'lts.field.way.automatic.face', name: 'lts.field.way.automatic.name', body: 'lts.field.way.automatic.body' },
  upload: { face: 'lts.field.way.upload.face', name: 'lts.field.way.upload.name', body: 'lts.field.way.upload.body' },
  'cloud-folder': { face: 'lts.field.way.cloud.face', name: 'lts.field.way.cloud.name', body: 'lts.field.way.cloud.body' },
  takeout: { face: 'lts.field.way.takeout.face', name: 'lts.field.way.takeout.name', body: 'lts.field.way.takeout.body' },
} as const satisfies Record<DoorId, Readonly<Record<'face' | 'name' | 'body', MessageKey>>>;

/** What a phone says of the upload instead: there the file is on the phone, and nothing can be dropped. */
export const PHONE_WORDS = {
  face: 'lts.field.way.phone.face',
  name: 'lts.field.way.phone.name',
  body: 'lts.field.way.phone.body',
} as const;

const CLOUD_SERVICES = ['OneDrive', 'Dropbox', 'Google Drive'] as const;

export function WayIcon({ id }: { id: DoorId }) {
  if (id === 'automatic') {
    const brand = PLATFORMS.youtube;
    return <Image src={brand.logo} alt="" aria-hidden width={brand.width} height={brand.height} unoptimized className="h-auto w-[34px] shrink-0" />;
  }
  if (id === 'upload') {
    return (
      <>
        <span className="max-sm:hidden">
          <ComputerIcon />
        </span>
        <span className="sm:hidden">
          <PhoneIcon />
        </span>
      </>
    );
  }
  return id === 'cloud-folder' ? <CloudIcon /> : <ArchiveIcon />;
}

/** One thing rolling up out of its window as the next one rolls in under it. */
export function Rolling({ id, children, className }: { id: string; children: ReactNode; className?: string }) {
  const reduce = useReduce();
  return (
    <AnimatePresence initial={false}>
      <motion.span
        key={id}
        aria-hidden
        className={cn('[grid-area:1/1]', className)}
        initial={reduce ? false : { y: '110%', opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        exit={reduce ? { opacity: 0, transition: { duration: 0 } } : { y: '-110%', opacity: 0 }}
        transition={ROLL}
      >
        {children}
      </motion.span>
    </AnimatePresence>
  );
}

/** Words that differ on a phone, chosen by the window's width so the server and the browser agree. */
export function Said({ wide, phone }: { wide: string; phone: string | null }) {
  if (phone === null) return wide;
  return (
    <>
      <span className="max-sm:hidden">{wide}</span>
      <span className="sm:hidden">{phone}</span>
    </>
  );
}

/** The button inside the field: 44 high, hugging the field's corner. */
const INNER_BUTTON =
  'inline-flex h-11 shrink-0 items-center gap-2 rounded-md border px-4 text-body font-semibold outline-none transition-[background-color,border-color,transform] duration-150 ease-brand focus-visible:ring-2 focus-visible:ring-brand-500/30';
const INNER_LIVE = 'border-brand-200 bg-brand-50 text-brand-700 hover:border-brand-300 hover:bg-brand-100 active:scale-[0.97]';
const INNER_LOCKED = 'cursor-not-allowed border-ink-200 bg-ink-50 text-ink-500';
const INNER_BUSY = 'cursor-progress border-brand-200 bg-brand-50 text-brand-700';

/** Locked, it stays in the keyboard's reach and says so; busy, it keeps its colours. */
export function InnerButton({
  icon,
  live,
  busy = false,
  marks,
  onPress,
  children,
}: {
  icon: IconName;
  live: boolean;
  busy?: boolean;
  /** `file` marks the button of a file that is waited for (`focusField`) */
  marks?: 'file';
  onPress: () => void;
  children: ReactNode;
}) {
  return (
    <motion.button
      type="button"
      data-field-button={marks}
      aria-disabled={!live || undefined}
      aria-busy={busy || undefined}
      onClick={live ? onPress : undefined}
      initial={{ opacity: 0, scaleX: 0.72, x: 18 }}
      animate={{ opacity: 1, scaleX: 1, x: 0 }}
      transition={SPRING.morph}
      className={cn(INNER_BUTTON, busy ? INNER_BUSY : live ? INNER_LIVE : INNER_LOCKED)}
    >
      <Icon name={busy ? 'spinner' : icon} size={15} strokeWidth={2} className={busy ? 'animate-spin motion-reduce:animate-none' : undefined} />
      {children}
    </motion.button>
  );
}

/** A way with a row of its own; the upload's is the row a link is pasted in. */
export type OwnRow = Exclude<DoorId, 'upload'>;

export function WayFace({ way, noChannel, onArchive, onChannel }: { way: OwnRow; noChannel: boolean; onArchive: () => void; onChannel: () => void }) {
  if (way === 'cloud-folder') return <CloudRow />;
  return <WayRow way={way} noChannel={noChannel} onPress={way === 'automatic' ? onChannel : onArchive} />;
}

/** A way's own line and button; an unbuilt way's are shown locked (ADR-058). */
function WayRow({ way, noChannel, onPress }: { way: Exclude<OwnRow, 'cloud-folder'>; noChannel: boolean; onPress: () => void }) {
  const t = useT();
  const built = useDoorOpen()(way);
  const archive = way === 'takeout';
  return (
    <div className="flex h-full items-center gap-3 pe-1.5">
      {/* a narrow field keeps the badge and the button: the words are in the list the way was picked from */}
      <span
        className={cn(
          'line-clamp-2 min-w-0 flex-1 text-body leading-tight text-ink-600 [@container(min-width:330px)]:line-clamp-1 [@container(min-width:330px)]:text-sub',
          !built && 'hidden [@container(min-width:400px)]:block [@container(min-width:400px)]:truncate',
        )}
      >
        {/* a phone has nothing to drop: it says which file the button is for */}
        <Said wide={t(archive ? 'lts.field.archiveDrop' : 'lts.field.channelLine')} phone={archive ? t('lts.field.archivePhone') : null} />
      </span>
      <DoorSoonBadge id={way} className="me-auto [@container(min-width:400px)]:me-0" />
      <InnerButton icon={archive ? 'upload' : 'play'} live={built && !noChannel} onPress={onPress}>
        {t(archive ? 'lts.field.archive' : 'lts.field.channel')}
      </InnerButton>
    </div>
  );
}

/** The cloud services, by name: each locked until the way is built. A narrow field says them as one line. */
function CloudRow() {
  const t = useT();
  return (
    <div role="group" aria-label={t('lts.field.cloudRow')} className="flex h-full items-center gap-2 pe-1.5">
      <span className="line-clamp-2 min-w-0 flex-1 text-body leading-tight text-ink-600 [@container(min-width:420px)]:hidden">{t(WAY_WORDS['cloud-folder'].body)}</span>
      {CLOUD_SERVICES.map((service, index) => (
        <motion.button
          key={service}
          type="button"
          aria-disabled
          initial={{ opacity: 0, scale: 0.86, x: -6 }}
          animate={{ opacity: 1, scale: 1, x: 0 }}
          transition={{ ...SPRING.settle, delay: 0.05 + index * 0.06 }}
          className={cn(INNER_BUTTON, 'hidden cursor-not-allowed border-ink-200 bg-white px-3 font-medium text-ink-700 [@container(min-width:420px)]:inline-flex')}
        >
          <bdi>{service}</bdi>
        </motion.button>
      ))}
      <DoorSoonBadge id="cloud-folder" className="ms-auto" />
    </div>
  );
}

/** What the field says of the video it holds: its name, its picture and length where they are known, and where it stands. */
type Shown = { readonly title: string; readonly picture: string | null; readonly seconds: number | null; readonly bytes: number | null; readonly stands: MessageKey; readonly settled: boolean };

function shownOf(view: FieldState, sample: SampleVideo | null, t: (key: MessageKey) => string): Shown {
  const chosen = chosenOf(view);
  const named = (title: string): string => title || t('lts.channel.untitled');
  if (view.kind === 'found') {
    const { facts, video } = view;
    return { title: video.title || facts.name, picture: video.picture, seconds: facts.durationMs === null ? null : facts.durationMs / 1000, bytes: facts.sizeBytes, stands: 'lts.field.found', settled: true };
  }
  if (view.kind === 'picked') return { ...view.video, title: named(view.video.title), bytes: null, stands: 'lts.field.picked', settled: true };
  if (view.kind === 'sample' && sample) return { title: sample.title || sample.fileName, picture: sample.picture, seconds: null, bytes: null, stands: 'lts.field.sample', settled: true };
  // named and known to be theirs, whether its file is still to come or is being held to it
  if (chosen) return { ...chosen, title: named(chosen.title), bytes: null, stands: 'lts.field.found', settled: true };
  return { title: view.kind === 'looking' ? view.name : '', picture: null, seconds: null, bytes: null, stands: 'lts.field.looking', settled: false };
}

/**
 * A video the field holds, or the file whose video is being looked for. One named first keeps the button that takes its
 * file, whether it waits for that file or Google may hand it over.
 */
export function VideoFace({ view, sample, onFile, onRemove }: { view: FieldState; sample: SampleVideo | null; onFile: () => void; onRemove: () => void }) {
  const t = useT();
  const locale = useLocale();
  const { title, picture, seconds, bytes, stands, settled } = shownOf(view, sample, t);
  const isNamed = view.kind === 'chosen' || view.kind === 'picked';
  const takesOwn = isNamed || (view.kind === 'looking' && view.chosen !== undefined);
  // one Google hands over waits for no file until one that was brought was not it
  const waitsForFile = view.kind !== 'picked' || view.failure !== null;
  const remove = t(isNamed ? 'lts.field.removePicked' : 'lts.field.remove');
  return (
    <div className={cn('flex h-full items-center gap-3 pe-1.5', takesOwn && '[@container(max-width:419px)]:gap-2')}>
      <span className="relative h-10 w-[60px] shrink-0 overflow-hidden rounded-sm bg-ink-100 outline outline-1 -outline-offset-1 outline-black/10 [@container(max-width:300px)]:hidden">
        <motion.span className="absolute inset-0 grid place-items-center text-ink-500" initial={false} animate={{ opacity: settled ? 1 : 0, scale: settled ? 1 : 1.08 }} transition={SPRING.settle}>
          {picture ? <Image src={picture} alt="" fill unoptimized className="object-cover" /> : <Icon name="film" size={16} />}
        </motion.span>
      </span>
      <span className="min-w-0 flex-1">
        <span dir="auto" className="align-page block truncate text-body font-semibold text-ink-900">
          {title}
        </span>
        <span className="tnum flex items-center gap-1.5 overflow-hidden whitespace-nowrap text-xs text-ink-600">
          {settled ? (
            <motion.span initial={{ opacity: 0, scale: 0.6 }} animate={{ opacity: 1, scale: 1 }} transition={SPRING.pop} className="inline-flex min-w-0 items-center gap-1 font-medium text-success-ink">
              <Icon name="check" size={12} strokeWidth={2.6} className="shrink-0" />
              {/* a narrow field has room for the check and the length beside the button; the words stay heard */}
              <span className={cn('truncate', takesOwn && '[@container(max-width:419px)]:sr-only')}>{t(stands)}</span>
            </motion.span>
          ) : (
            <span className="truncate">{t(stands)}</span>
          )}
          {seconds !== null ? (
            <>
              <span aria-hidden className={cn(takesOwn && '[@container(max-width:419px)]:hidden')}>
                ·
              </span>
              <bdi dir="ltr">{duration(seconds)}</bdi>
            </>
          ) : null}
          {bytes !== null ? (
            <span className="hidden items-center gap-1.5 [@container(min-width:360px)]:inline-flex">
              <span aria-hidden>·</span>
              <bdi>{fileSize(bytes, locale)}</bdi>
            </span>
          ) : null}
        </span>
      </span>
      {takesOwn ? (
        <InnerButton icon="upload" marks={waitsForFile ? 'file' : undefined} live={isNamed} busy={view.kind === 'looking'} onPress={onFile}>
          <span className="[@container(max-width:419px)]:sr-only">{t('lts.field.file')}</span>
          <span aria-hidden className="hidden [@container(max-width:419px)]:inline">
            {t('lts.field.fileShort')}
          </span>
        </InnerButton>
      ) : null}
      <button
        type="button"
        onClick={onRemove}
        aria-label={remove}
        title={remove}
        className="grid size-10 shrink-0 place-items-center rounded-md text-ink-500 outline-none transition-[background-color,color] duration-150 hover:bg-ink-100 hover:text-ink-900 focus-visible:ring-2 focus-visible:ring-brand-500/30"
      >
        <Icon name="close" size={14} strokeWidth={2} />
      </button>
    </div>
  );
}
