'use client';

import type { ChangeEvent, Ref } from 'react';

import { useT } from '@/lib/prefs';
import { useSteadyId } from '@/lib/steady-id';
import type { DoorId } from '@/lib/templates/content-repost/doors';
import { DoorSoonBadge } from '@/components/ui/SoonBadge';

import { isGivenWhole } from './field-intake';
import { InnerButton, PHONE_WORDS, Rolling, WAY_WORDS } from './source-field-faces';
import type { FieldState } from './source-field-model';

/**
 * ── The field while it waits for a video: its text, and the button that chooses a file ───
 *
 * The text is the whole of the row and has no edge of its own, so the field stays one field. While it is empty the
 * words over it say what it takes, or name the way whose face passes; a click goes through them to the text. The button
 * at its end chooses a file, and checks the link while there is text nobody has judged yet.
 */
export function LinkRow({
  view,
  draft,
  passing,
  noChannel,
  describedBy,
  input,
  onType,
  onLink,
  onFile,
}: {
  view: FieldState;
  draft: string;
  /** the way whose words pass over the empty text; null where the field rests */
  passing: DoorId | null;
  noChannel: boolean;
  /** the ids of what is said about the text */
  describedBy: string;
  input: Ref<HTMLInputElement>;
  onType: (text: string) => void;
  onLink: (text: string) => void;
  onFile: () => void;
}) {
  const t = useT();
  const id = useSteadyId();
  const reading = view.kind === 'reading';
  const unjudged = reading || (view.kind !== 'refused' && draft.trim() !== '');
  const onChange = (event: ChangeEvent<HTMLInputElement>): void => {
    const text = event.target.value;
    const { inputType = '' } = event.nativeEvent as InputEvent;
    if (isGivenWhole(draft, text, inputType)) onLink(text);
    else onType(text);
  };
  return (
    <div className="flex h-full items-center gap-2 pe-1.5">
      <div className="relative h-full min-w-0 flex-1">
        <label htmlFor={id} className="sr-only">
          {t('lts.field.link')}
        </label>
        <input
          ref={input}
          id={id}
          type="text"
          inputMode="url"
          enterKeyHint="go"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          dir="ltr"
          value={draft}
          disabled={noChannel}
          aria-describedby={describedBy}
          aria-invalid={view.kind === 'refused' && draft !== '' ? true : undefined}
          onChange={onChange}
          onKeyDown={(event) => {
            // Enter ends a word of a composing keyboard first
            if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
            event.preventDefault();
            onLink(draft);
          }}
          // a phone zooms the page into a text smaller than 16 px
          className="align-page h-full w-full rounded-none bg-transparent text-body text-ink-900 outline-none disabled:cursor-not-allowed max-sm:text-lead"
        />
        {draft === '' ? <Invite passing={passing} /> : null}
      </div>
      <InnerButton icon={unjudged ? 'link' : 'upload'} live={!noChannel && !reading} busy={reading} onPress={unjudged ? () => onLink(draft) : onFile}>
        {t(unjudged ? 'lts.field.linkCheck' : 'lts.field.file')}
      </InnerButton>
    </div>
  );
}

/** What the empty text says. A narrow field has room for what it takes and nothing that passes. */
function Invite({ passing }: { passing: DoorId | null }) {
  const t = useT();
  const words = passing ?? 'upload';
  return (
    <span aria-hidden className="pointer-events-none absolute inset-0 grid items-center overflow-hidden text-ink-600">
      <span className="line-clamp-2 text-body leading-tight [@container(min-width:460px)]:hidden">{t(PHONE_WORDS.face)}</span>
      <span className="hidden [@container(min-width:460px)]:grid">
        <Rolling id={words} className="flex items-center gap-2.5">
          <span className="truncate text-sub leading-tight">{t(WAY_WORDS[words].face)}</span>
          <DoorSoonBadge id={words} />
        </Rolling>
      </span>
    </span>
  );
}
