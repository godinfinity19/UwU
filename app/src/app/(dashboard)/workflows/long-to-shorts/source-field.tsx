'use client';

import { useEffect, useRef, type FocusEvent, type ReactNode, type RefObject } from 'react';

import type { Failure } from '@/lib/action-result';
import { cn } from '@/lib/cn';
import { useT } from '@/lib/prefs';
import { useSteadyId } from '@/lib/steady-id';
import type { DoorId } from '@/lib/templates/content-repost/doors';
import { useDoorOpen } from '@/lib/templates/content-repost/open-doors';
import { Button } from '@/components/ui/Button';

import { SentenceSlot, Swap } from './field-parts';
import { LinkRow } from './link-row';
import { VideoFace, WayFace, type OwnRow } from './source-field-faces';
import { controlOf, isSettled, sentenceOf, takesFile, wayOf, type FieldState, type Made } from './source-field-model';
import { ArchiveInput, areArchives } from './takeout/field-face';
import { useField, type FieldAsks } from './use-field';
import { useIntake } from './use-intake';
import { useWayChooser } from './use-way-chooser';
import { WayButton, WayList } from './way-list';

/**
 * ── The one field a video comes in by (ADR-173; the owner's design, 2026-12-23) ─
 *
 * Its start is the chooser: the icon of the way shown and a small arrow under it. Until it is used, the icon and the
 * words roll through the ways on the page's own clock. The rest of it takes a video's link or its file, pasted, typed,
 * dropped or chosen. A link only says which video: it is asked about, never fetched, and its video then waits for its
 * file (`named-video.ts`), or needs none where Google hands files over (ADR-253). A file is looked for on the owner's
 * channel as soon as it arrives. Choosing another way changes what the field holds: the cloud services, an archive
 * button. The frame keeps its place and its height, and the sentence above it sits in a slot of its own, so nothing
 * below moves. It sizes by its own width, not the window's. `data-way-face` names the way the face shows, for the
 * browser gate.
 */

/** Where the tour finds the field and its button. */
export const FIELD_PARTS = { field: 'lts-field', go: 'lts-go' } as const;

/** Hands the field to the keyboard: the button of a file it waits for, else its chooser, which it always holds. */
export function focusField(): void {
  const field = document.querySelector<HTMLElement>(`[data-tour="${FIELD_PARTS.field}"]`);
  const next = field?.querySelector<HTMLElement>('[data-field-button="file"]') ?? field?.querySelector<HTMLElement>('[role="combobox"]');
  next?.focus();
}

export type SampleVideo = { readonly title: string; readonly picture: string | null; readonly fileName: string };

export type SourceFieldProps = FieldAsks & {
  /** whether the person is in the countries the automatic way is for */
  readonly inside: boolean;
  /** no channel is connected to find a video on */
  readonly noChannel: boolean;
  /** a video already on the server, offered to start on without a file */
  readonly sample: SampleVideo | null;
  /** what a start would make, for the sentence */
  readonly made: Made;
  /** a refused start */
  readonly failure: Failure | null;
  /** what mends that failure */
  readonly cure?: ReactNode;
  readonly busy: boolean;
  readonly onProcess: () => void;
  readonly onCustomise: () => void;
  readonly onChannel: () => void;
  readonly onConnect: () => void;
  readonly onSampleRemoved: () => void;
  /** the zip files of a Google Takeout export, chosen or dropped, where that way is open */
  readonly onArchive: (files: File[]) => void;
  /** the state to open on: a video named before the field was there, or the design preview's */
  readonly initial?: FieldState;
};

/** What the capsule holds: the row a link is pasted in, another way's own row, or a video. */
type Held = 'link' | OwnRow | 'video';

function heldBy(view: FieldState, choice: DoorId | null): Held {
  if (view.kind === 'reading' || view.kind === 'refused') return 'link';
  if (view.kind !== 'idle') return 'video';
  return choice === null || choice === 'upload' ? 'link' : choice;
}

export function SourceField(props: SourceFieldProps) {
  const { inside, noChannel, sample, find, readLink, checkFile, made, failure, cure, busy, onReady, onKept, initial } = props;
  const t = useT();
  const isOpen = useDoorOpen();
  const own = useSteadyId();
  const [listId, sentenceId, noteId] = [`${own}-list`, `${own}-sentence`, `${own}-note`];
  const field = useRef<HTMLDivElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const text = useRef<HTMLInputElement>(null);
  const files = useRef<HTMLInputElement>(null);
  const archives = useRef<HTMLInputElement>(null);

  const { view, draft, giveLink, giveFile, type, putDown, empty } = useField({ find, readLink, checkFile, onReady, onKept, hasSample: sample !== null, initial });
  const way = wayOf(view);
  const chooser = useWayChooser({ inside, held: way, root });
  const holds = heldBy(view, chooser.choice);
  const takeout = isOpen('takeout');
  const archive = holds === 'takeout' && takeout;
  const takes = !noChannel && (holds === 'link' || archive || takesFile(view, chooser.resting));
  useAnswerFocus(view, field, text);

  const pick = (picked: DoorId): void => {
    chooser.choose(picked);
    // choosing a way puts the sample down, and another way than the one that holds a video puts that one down
    if (view.kind === 'sample') props.onSampleRemoved();
    if (view.kind === 'sample' || picked !== way) empty();
  };
  const takeLink = (link: string): void => {
    if (noChannel) return;
    chooser.choose('upload');
    giveLink(link);
  };
  const takeFile = (file: File): void => {
    chooser.choose('upload');
    giveFile(file);
  };
  const takeArchives = (zips: File[]): void => {
    chooser.choose('takeout');
    empty();
    props.onArchive(zips);
  };
  const typed = (words: string): void => {
    // the face rests from the first letter: its way is the one being used
    if (words !== '') chooser.choose('upload');
    type(words);
  };

  const { dragging, handlers } = useIntake({
    noChannel,
    takesFiles: takes,
    text,
    onLink: takeLink,
    onFiles: (dropped) => {
      const [file] = dropped;
      // on its own face the way takes whatever is dropped, and says why it cannot be read
      if (takeout && (holds === 'takeout' || areArchives(dropped))) takeArchives(dropped);
      else if (file && takes) takeFile(file);
    },
  });
  const onBlur = (event: FocusEvent<HTMLDivElement>): void => {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) chooser.setFocused(false);
  };

  const ready = isSettled(view);
  const mended = cure !== undefined && cure !== null && cure !== false;
  return (
    <div
      ref={field}
      data-tour={FIELD_PARTS.field}
      className={cn('relative flex w-full min-w-0 flex-col gap-2 [container-type:inline-size]', chooser.lifted && 'z-30')}
      {...handlers}
    >
      <SentenceSlot
        id={sentenceId}
        sentence={sentenceOf({ state: view, failure, inside, noChannel, made, archive })}
        control={controlOf({ state: view, noChannel, cured: mended, archive })}
        cure={cure}
        onCustomise={props.onCustomise}
        onConnect={props.onConnect}
      />
      <div className="flex flex-col gap-3 [@container(min-width:520px)]:flex-row">
        <div className="min-w-0 flex-1">
          <div
            ref={root}
            data-way-face={chooser.shown}
            className="relative"
            onPointerEnter={() => chooser.setHovered(true)}
            onPointerLeave={() => chooser.setHovered(false)}
            onFocus={() => chooser.setFocused(true)}
            onBlur={onBlur}
          >
            <div
              className={cn(
                'flex h-14 items-center rounded-in border bg-white text-ink-900 transition-[border-color,box-shadow] duration-150 ease-brand',
                'has-[input[type=text]:focus]:border-brand-500 has-[input[type=text]:focus]:ring-2 has-[input[type=text]:focus]:ring-brand-500/20',
                dragging ? 'border-brand-500 ring-2 ring-brand-500/20' : chooser.open ? 'border-ink-300' : 'border-ink-200 hover:border-ink-300',
              )}
            >
              <WayButton chooser={chooser} listId={listId} onPick={pick} />
              <Swap id={holds}>
                {holds === 'link' ? (
                  <LinkRow
                    view={view}
                    draft={draft}
                    passing={chooser.rests ? null : chooser.shown}
                    noChannel={noChannel}
                    describedBy={`${sentenceId} ${noteId}`}
                    input={text}
                    onType={typed}
                    onLink={takeLink}
                    onFile={() => files.current?.click()}
                  />
                ) : holds === 'video' ? (
                  <VideoFace view={view} sample={sample} onFile={() => files.current?.click()} onRemove={view.kind === 'sample' ? props.onSampleRemoved : putDown} />
                ) : (
                  <WayFace way={holds} noChannel={noChannel} onArchive={() => archives.current?.click()} onChannel={props.onChannel} />
                )}
              </Swap>
              <input
                ref={files}
                type="file"
                accept="video/*"
                tabIndex={-1}
                aria-hidden
                className="sr-only"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  // emptied, so choosing the same file again is a change
                  event.target.value = '';
                  if (file && !noChannel) takeFile(file);
                }}
              />
              {takeout ? <ArchiveInput ref={archives} onFiles={(zips) => !noChannel && takeArchives(zips)} /> : null}
            </div>
            <WayList chooser={chooser} listId={listId} onPick={pick} />
          </div>
          <p id={noteId} className="mt-2 text-xs leading-snug text-ink-600">
            {t('lts.field.linkNote')}
          </p>
        </div>
        <Button
          type="button"
          data-tour={FIELD_PARTS.go}
          variant="platform"
          size="xl"
          shape="tile"
          icon="sparkles"
          aria-disabled={!ready || busy || undefined}
          aria-busy={busy || undefined}
          onClick={() => {
            if (ready && !busy) props.onProcess();
          }}
          className="shrink-0 aria-disabled:cursor-not-allowed aria-disabled:text-ink-500 aria-disabled:[--edge-face:theme(colors.ink.50)]"
        >
          {t('lts.manual.go')}
        </Button>
      </div>
    </div>
  );
}

/**
 * Where the focus goes once an ask is answered: to what a named video leads to (`focusField`), or back to a link that was
 * refused, whole, so the next one takes its place however a keyboard puts it in. Only a focus still in the field, or
 * lost with the control it was on, is moved.
 */
function useAnswerFocus(view: FieldState, field: RefObject<HTMLElement | null>, text: RefObject<HTMLInputElement | null>): void {
  const was = useRef(view);
  useEffect(() => {
    const from = was.current;
    was.current = view;
    if (from === view) return;
    const at = document.activeElement;
    if (at !== document.body && !field.current?.contains(at)) return;
    if (view.kind === 'chosen' || view.kind === 'picked') focusField();
    else if (view.kind === 'refused' && view.link !== undefined) {
      text.current?.focus();
      text.current?.select();
    }
  }, [view, field, text]);
}
