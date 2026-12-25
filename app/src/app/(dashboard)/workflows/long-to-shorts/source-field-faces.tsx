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
import { Icon } from '@/components/ui/Icon';
import { DoorSoonBadge } from '@/components/ui/SoonBadge';

import type { SampleVideo } from './source-field';
import type { FieldState } from './source-field-model';
import { ArchiveIcon, CloudIcon, ComputerIcon, PhoneIcon } from './source-icons';

/**
 * ── The faces of the one field (`source-field.tsx`) ──────────────────────────
 *
 * What the field holds: the faces that roll until a way is chosen, a way's own row, or a video.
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
  line: 'lts.field.way.phone.line',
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

/** What the field holds: the faces that roll, a way's own row, or a video. */
export type Held = DoorId | 'idle' | 'video';

export function Holds({
  holds,
  shown,
  view,
  sample,
  noChannel,
  onShow,
  onFile,
  onArchive,
  onChannel,
  onRemove,
}: {
  holds: Held;
  shown: DoorId;
  view: FieldState;
  sample: SampleVideo | null;
  noChannel: boolean;
  onShow: () => void;
  onFile: () => void;
  onArchive: () => void;
  onChannel: () => void;
  onRemove: () => void;
}) {
  if (holds === 'idle') return <Faces shown={shown} onPress={shown === 'upload' && !noChannel ? onFile : onShow} />;
  if (holds === 'video') return <Video view={view} sample={sample} onRemove={onRemove} />;
  if (holds === 'cloud-folder') return <CloudRow />;
  return <WayRow way={holds} noChannel={noChannel} onPress={holds === 'automatic' ? onChannel : holds === 'takeout' ? onArchive : onFile} />;
}

/** The faces that roll until a way is chosen. A pointer's shortcut: a keyboard and a screen reader use the chooser. */
function Faces({ shown, onPress }: { shown: DoorId; onPress: () => void }) {
  const t = useT();
  return (
    <button type="button" tabIndex={-1} aria-hidden onClick={onPress} className="grid h-full w-full items-center overflow-hidden pe-3 text-start outline-none">
      <Rolling id={shown} className="flex items-center gap-2.5">
        <span className="line-clamp-2 min-w-0 text-body leading-tight text-ink-700 [@container(min-width:330px)]:line-clamp-1 [@container(min-width:330px)]:text-sub">
          <Said wide={t(WAY_WORDS[shown].face)} phone={shown === 'upload' ? t(PHONE_WORDS.face) : null} />
        </span>
        <DoorSoonBadge id={shown} />
      </Rolling>
    </button>
  );
}

/** A way's own line and button; an unbuilt way's are shown locked (ADR-058). */
function WayRow({ way, noChannel, onPress }: { way: Exclude<DoorId, 'cloud-folder'>; noChannel: boolean; onPress: () => void }) {
  const t = useT();
  const built = useDoorOpen()(way);
  const live = built && !noChannel;
  const line = way === 'upload' ? 'lts.field.drop' : way === 'takeout' ? 'lts.field.archiveDrop' : 'lts.field.channelLine';
  const action = way === 'upload' ? 'lts.field.file' : way === 'takeout' ? 'lts.field.archive' : 'lts.field.channel';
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
        <Said wide={t(line)} phone={way === 'upload' ? t(PHONE_WORDS.line) : way === 'takeout' ? t('lts.field.archivePhone') : null} />
      </span>
      <DoorSoonBadge id={way} className="me-auto [@container(min-width:400px)]:me-0" />
      <motion.button
        type="button"
        aria-disabled={!live || undefined}
        onClick={live ? onPress : undefined}
        initial={{ opacity: 0, scaleX: 0.72, x: 18 }}
        animate={{ opacity: 1, scaleX: 1, x: 0 }}
        transition={SPRING.morph}
        className={cn(INNER_BUTTON, live ? INNER_LIVE : INNER_LOCKED)}
      >
        <Icon name={way === 'automatic' ? 'play' : 'upload'} size={15} strokeWidth={2} />
        {t(action)}
      </motion.button>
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

/** A file being looked for, the video it was found to be, one picked from the channel, or the sample. */
function Video({ view, sample, onRemove }: { view: FieldState; sample: SampleVideo | null; onRemove: () => void }) {
  const t = useT();
  const locale = useLocale();
  const found = view.kind === 'found' ? view : null;
  const picked = view.kind === 'picked' ? view.video : null;
  const offered = view.kind === 'sample' ? sample : null;
  const title = picked
    ? picked.title || t('lts.channel.untitled')
    : found
      ? found.video.title || found.facts.name
      : offered
        ? offered.title || offered.fileName
        : view.kind === 'looking'
          ? view.name
          : '';
  const picture = (found?.video ?? picked ?? offered)?.picture ?? null;
  const settled = found !== null || picked !== null || offered !== null;
  const seconds = picked ? picked.seconds : found && found.facts.durationMs !== null ? found.facts.durationMs / 1000 : null;
  const remove = t(picked ? 'lts.field.removePicked' : 'lts.field.remove');
  return (
    <div className="flex h-full items-center gap-3 pe-1.5">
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
              <span className="truncate">{t(offered ? 'lts.field.sample' : picked ? 'lts.field.picked' : 'lts.field.found')}</span>
            </motion.span>
          ) : (
            <span className="truncate">{t('lts.field.looking')}</span>
          )}
          {seconds !== null ? (
            <>
              <span aria-hidden>·</span>
              <bdi dir="ltr">{duration(seconds)}</bdi>
            </>
          ) : null}
          {found ? (
            <span className="hidden items-center gap-1.5 [@container(min-width:360px)]:inline-flex">
              <span aria-hidden>·</span>
              <bdi>{fileSize(found.facts.sizeBytes, locale)}</bdi>
            </span>
          ) : null}
        </span>
      </span>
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
