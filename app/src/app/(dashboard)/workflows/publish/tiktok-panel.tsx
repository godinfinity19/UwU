'use client';

import { PLATFORMS } from '@/lib/platforms/brand';
import { useT } from '@/lib/prefs';
import { TIKTOK, TIKTOK_PRIVACY_LEVELS, type TikTokPrivacy } from '@/lib/publishing/options/limits';
import type { TikTokCreator } from '@/lib/publishing/options/types';
import { useSteadyId } from '@/lib/steady-id';
import { Icon } from '@/components/ui/Icon';
import { SpringSelect } from '@/components/ui/SpringSelect';

import { Advanced } from './advanced';
import { Agreement, AgreementLink } from './agreement';
import { tiktokCount, type TikTokDraft } from '@/lib/publishing/draft';
import { CountedField, FieldGroup, FieldNotes, SwitchField, TagsField } from './fields';
import { Rise } from './motion';
import type { CreatorState } from './tiktok-creator';

/**
 * ── A post on TikTok, as its content sharing guidelines ask (ADR-118), or a draft for its inbox (ADR-126) ──
 *
 * The account the post goes to, by the name TikTok has for it now; whether it goes as a draft to the creator's inbox;
 * then, for a post, the caption and hashtags; who can watch, chosen from the visibilities the account offers, with
 * nothing chosen until the person chooses; each interaction off until it is turned on, and greyed where the creator
 * turned it off in TikTok; the commercial disclosure, off until it is turned on, with what it discloses under it and
 * the label TikTok will show; and, before anything is posted, what posting agrees to. Folded under "Advanced": the AI
 * label. A draft asks for none of these: they are chosen in the TikTok app, where it is finished, and the panel says
 * how the creator gets there (the notification TikTok sends). TikTok's pages are linked, never retold.
 */

const INK = PLATFORMS.tiktok.ink;

/** TikTok's own pages a post agrees to (its content sharing guidelines link these). */
export const TIKTOK_MUSIC_URL = 'https://www.tiktok.com/legal/page/global/music-usage-confirmation/en';
export const TIKTOK_BRANDED_URL = 'https://www.tiktok.com/legal/page/global/bc-policy/en';

type Options = { options: TikTokDraft; onChange: (next: TikTokDraft) => void };

/** What posting agrees to, shown before the post: TikTok's Music Usage Confirmation, and its Branded Content Policy for branded content. */
export function TikTokAgreement({ branded }: { branded: boolean }) {
  const t = useT();
  return (
    <Agreement>
      {t('pub.tiktok.agree')}{' '}
      {branded ? (
        <>
          <AgreementLink href={TIKTOK_BRANDED_URL}>{t('pub.tiktok.brandedLink')}</AgreementLink>
          {t('pub.tiktok.and')}
        </>
      ) : null}
      <AgreementLink href={TIKTOK_MUSIC_URL}>{t('pub.tiktok.musicLink')}</AgreementLink>
      {t('pub.tiktok.agreeEnd')}
    </Agreement>
  );
}

/** Who can watch: TikTok's dropdown, the account's own visibilities, nothing chosen until the person chooses. */
function PrivacyField({ creator, options, onChange }: Options & { creator: TikTokCreator }) {
  const t = useT();
  const id = useSteadyId();
  const hintId = useSteadyId();
  const branded = options.disclose && options.brandContent;
  const offered = TIKTOK_PRIVACY_LEVELS.filter((level) => creator.privacyOptions.includes(level));
  return (
    <div className="min-w-0">
      <label htmlFor={id} className="eyebrow mb-2 block">
        {t('pub.f.visibility')}
      </label>
      <SpringSelect
        id={id}
        value={options.privacy ?? ''}
        placeholder={t('pub.tiktok.privacyChoose')}
        onChange={(chosen: TikTokPrivacy) => onChange({ ...options, privacy: chosen })}
        options={offered.map((level: TikTokPrivacy) => ({
          value: level,
          label: t(`pub.tiktok.privacy.${level}`),
          disabled: branded && level === 'SELF_ONLY',
        }))}
        aria-describedby={hintId}
        aria-invalid={options.privacy === null || undefined}
      />
      <p id={hintId} className="mt-1.5 text-xs text-ink-600">
        {branded ? t('pub.tiktok.brandPrivate') : t('pub.tiktok.privacyHint')}
      </p>
    </div>
  );
}

/** Comments, Duet and Stitch: each off until it is turned on, and greyed where the creator turned it off in TikTok. */
function Interactions({ creator, options, onChange }: Options & { creator: TikTokCreator }) {
  const t = useT();
  const rows = [
    { key: 'allowComments', label: t('pub.tiktok.comment'), off: creator.commentDisabled },
    { key: 'allowDuet', label: t('pub.tiktok.duet'), off: creator.duetDisabled },
    { key: 'allowStitch', label: t('pub.tiktok.stitch'), off: creator.stitchDisabled },
  ] as const;
  return (
    <div className="flex flex-col gap-3">
      <p className="eyebrow">{t('pub.tiktok.allow')}</p>
      {rows.map((row) => (
        <SwitchField
          key={row.key}
          label={row.label}
          hint={row.off ? t('pub.tiktok.offInTikTok') : undefined}
          checked={options[row.key] && !row.off}
          disabled={row.off}
          onChange={(next) => onChange({ ...options, [row.key]: next })}
          onColor={INK}
        />
      ))}
    </div>
  );
}

/** The commercial disclosure: off until it is turned on, then what the post promotes, and the label TikTok will show. */
function Disclosure({ options, onChange }: Options) {
  const t = useT();
  const onlyMe = options.privacy === 'SELF_ONLY';
  const label = options.brandContent ? t('pub.tiktok.labelPaid') : options.brandOrganic ? t('pub.tiktok.labelPromotional') : null;
  return (
    <div className="flex flex-col gap-3">
      <SwitchField
        label={t('pub.tiktok.disclose')}
        hint={t('pub.tiktok.discloseHint')}
        checked={options.disclose}
        onChange={(disclose) => onChange({ ...options, disclose })}
        onColor={INK}
      />
      {options.disclose ? (
        <div className="flex flex-col gap-3 border-s-2 border-ink-150 ps-4">
          <SwitchField
            label={t('pub.tiktok.yourBrand')}
            hint={t('pub.tiktok.yourBrandHint')}
            checked={options.brandOrganic}
            onChange={(brandOrganic) => onChange({ ...options, brandOrganic })}
            onColor={INK}
          />
          <SwitchField
            label={t('pub.tiktok.branded')}
            hint={onlyMe ? t('pub.tiktok.brandPrivate') : t('pub.tiktok.brandedHint')}
            checked={options.brandContent && !onlyMe}
            disabled={onlyMe}
            onChange={(brandContent) => onChange({ ...options, brandContent })}
            onColor={INK}
          />
          <p role="status" className="text-xs font-medium text-ink-700">
            {label ?? t('pub.window.tiktokDisclose')}
          </p>
        </div>
      ) : null}
    </div>
  );
}

/** What a post asks for: its words, then, once the creator's settings are read, who can watch, the interactions and the disclosure. */
function PostFields({ options, onChange, creator }: Options & { creator: CreatorState }) {
  const t = useT();
  const set = <K extends keyof TikTokDraft>(key: K, value: TikTokDraft[K]): void => onChange({ ...options, [key]: value });
  return (
    <>
      <Rise index={2}>
        <CountedField
          label={t('pub.f.caption')}
          value={options.caption}
          onChange={(caption) => set('caption', caption)}
          max={TIKTOK.captionMax}
          count={tiktokCount(options)}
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
          onChange={(hashtags) => set('hashtags', hashtags)}
          max={TIKTOK.hashtagsMax}
        />
      </Rise>
      {creator.status === 'ready' ? (
        <>
          <Rise index={4}>
            <PrivacyField creator={creator.creator} options={options} onChange={onChange} />
          </Rise>
          <Rise index={5}>
            <Interactions creator={creator.creator} options={options} onChange={onChange} />
          </Rise>
          <Rise index={6}>
            <Disclosure options={options} onChange={onChange} />
          </Rise>
        </>
      ) : null}
      <Rise index={7}>
        <TikTokAgreement branded={options.disclose && options.brandContent} />
      </Rise>
    </>
  );
}

export function TikTokWords({ options, onChange, creator }: Options & { creator: CreatorState }) {
  const t = useT();

  return (
    <FieldGroup>
      <Rise index={0}>
        {creator.status === 'ready' ? (
          <p className="text-body text-ink-700">
            {t(options.draft ? 'pub.tiktok.sendingTo' : 'pub.tiktok.postingAs')} <bdi className="font-semibold text-ink-900">{creator.creator.nickname}</bdi>
          </p>
        ) : (
          <p role="status" className="flex items-center gap-2 text-body text-ink-700">
            <Icon name="spinner" size={14} className="animate-spin motion-reduce:animate-none" />
            {t('pub.tiktok.reading')}
          </p>
        )}
      </Rise>
      <Rise index={1}>
        <SwitchField
          label={t('pub.tiktok.draft')}
          hint={t('pub.tiktok.draftHint')}
          checked={options.draft}
          onChange={(draft) => onChange({ ...options, draft })}
          onColor={INK}
        />
      </Rise>
      {options.draft ? (
        <Rise index={2}>
          <p role="status" className="sheet-note flex items-start gap-2 px-3.5 py-3 text-body text-ink-700">
            <Icon name="info" size={14} className="mt-0.5 shrink-0 text-ink-500" />
            {t('pub.tiktok.inboxNote')}
          </p>
        </Rise>
      ) : (
        <PostFields options={options} onChange={onChange} creator={creator} />
      )}
    </FieldGroup>
  );
}

/** What a TikTok post can also be set to, folded until it is wanted; a draft's are set in TikTok, so it has none. */
export function TikTokAdvanced({ options, onChange }: Options) {
  const t = useT();
  if (options.draft) return null;
  return (
    <Advanced hint={t('pub.window.advancedHint.tiktok')}>
      <FieldGroup>
        <SwitchField
          label={t('pub.f.aiLabel')}
          hint={t('pub.f.aiLabelHint', { platform: 'TikTok' })}
          checked={options.aiLabel}
          onChange={(aiLabel) => onChange({ ...options, aiLabel })}
          onColor={INK}
        />
      </FieldGroup>
      <FieldNotes platform="tiktok" />
    </Advanced>
  );
}
