'use client';

import { useT } from '@/lib/prefs';
import { PINTEREST } from '@/lib/publishing/options/limits';
import type { PinterestOptions } from '@/lib/publishing/options/types';

import { Advanced } from './advanced';
import { pinterestCount } from '@/lib/publishing/draft';
import { CountedField, FieldGroup, FieldNotes, LinkField, SelectField, SwitchField, TagsField } from './fields';
import { Rise } from './motion';
import type { BoardsRead } from './pinterest-boards';

/**
 * ── A video Pin: what Pinterest's API v5 takes (ADR-121) ─────────────────────
 *
 * In front, the board this account's Pin goes on (read from the account as the window opened), the Pin's title, and
 * its description with its hashtags, counted to Pinterest's 800. Folded under "Advanced": a link a viewer opens from
 * the Pin, the words a screen reader says for it, and whether it was made or modified with AI. The cover is chosen in
 * the cover step; a Pin goes now, never later, since its cover is never kept.
 */

/** The board a Pinterest account's Pin goes on: what was chosen, or nothing until the person chooses. */
type Board = { readonly accountId: string; readonly boards: BoardsRead };
type Options = { options: PinterestOptions; onChange: (next: PinterestOptions) => void };

const NO_BOARD = '';

export function PinterestWords({ options, onChange, board }: Options & { board: Board }) {
  const t = useT();
  const listed = board.boards.status === 'ready' ? board.boards.value : [];
  const chosen = options.boards[board.accountId] ?? NO_BOARD;
  const choose = (boardId: string): void => {
    const { [board.accountId]: _left, ...others } = options.boards;
    onChange({ ...options, boards: boardId === NO_BOARD ? others : { ...others, [board.accountId]: boardId } });
  };
  return (
    <FieldGroup>
      <Rise index={0}>
        <SelectField<string>
          label={t('pub.f.pinterestBoard')}
          hint={board.boards.status === 'reading' ? t('pub.pinterest.reading') : undefined}
          value={chosen}
          onChange={choose}
          options={[{ value: NO_BOARD, label: t('pub.f.pinterestBoardChoose') }, ...listed.map((item) => ({ value: item.id, label: item.name }))]}
        />
      </Rise>
      <Rise index={1}>
        <CountedField label={t('pub.f.title')} value={options.title} onChange={(title) => onChange({ ...options, title })} max={PINTEREST.titleMax} />
      </Rise>
      <Rise index={2}>
        <CountedField
          label={t('pub.f.description')}
          value={options.description}
          onChange={(description) => onChange({ ...options, description })}
          max={PINTEREST.descriptionMax}
          count={pinterestCount(options)}
          multiline
          rows={3}
        />
      </Rise>
      <Rise index={3}>
        <TagsField
          label={t('pub.f.hashtags')}
          placeholder={t('pub.f.hashtagsAdd')}
          kind="hashtag"
          values={options.hashtags}
          onChange={(hashtags) => onChange({ ...options, hashtags })}
          max={PINTEREST.hashtagsMax}
        />
      </Rise>
    </FieldGroup>
  );
}

/** What a Pin can also be set to, folded until it is wanted. */
export function PinterestAdvanced({ options, onChange }: Options) {
  const t = useT();
  return (
    <Advanced hint={t('pub.window.advancedHint.pinterest')}>
      <FieldGroup>
        <LinkField label={t('pub.f.link')} hint={t('pub.f.linkHint')} value={options.link} onChange={(link) => onChange({ ...options, link })} max={PINTEREST.linkMax} />
        <CountedField
          label={t('pub.f.altText')}
          hint={t('pub.f.altTextHint')}
          value={options.altText}
          onChange={(altText) => onChange({ ...options, altText })}
          max={PINTEREST.altTextMax}
          multiline
          rows={2}
        />
        <SwitchField
          label={t('pub.f.aiLabel')}
          hint={t('pub.f.aiLabelHint', { platform: 'Pinterest' })}
          checked={options.aiModified}
          onChange={(aiModified) => onChange({ ...options, aiModified })}
        />
      </FieldGroup>
      <FieldNotes platform="pinterest" />
    </Advanced>
  );
}
