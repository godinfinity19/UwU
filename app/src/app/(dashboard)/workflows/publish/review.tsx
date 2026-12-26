'use client';

import { motion } from 'framer-motion';
import type { ReactNode } from 'react';

import type { MessageKey } from '@/lib/messages';
import { SPRING } from '@/lib/motion';
import type { VimeoPrivacy } from '@/lib/publishing/options/limits';
import { useT } from '@/lib/prefs';
import type { PublishingPlatform } from '@/types/db';
import { useReduce } from '@/components/motion/reduce';
import { Icon } from '@/components/ui/Icon';
import { StatusPill } from '@/components/ui/Pill';
import { PlatformLogo, platformNameOf } from '@/components/ui/PlatformLogo';

import { isCoverPlatform, resolveCover, willHavePicture, type CoverPick, type Covers } from './cover-model';
import { finishedInApp } from './draft';
import {
  facebookAsSent,
  facebookFits,
  instagramFits,
  pinterestProblem,
  snapchatProblem,
  tiktokProblem,
  vimeoProblem,
  xProblem,
  youtubeProblem,
  type DraftAccount,
  type Problem,
  type WhenDraft,
} from '@/lib/publishing/draft';
import { Rise } from './motion';
import { postWords, type PostDrafts } from './post-words';
import { TikTokAgreement } from './tiktok-panel';
import { WhenSection } from './when';
import { YouTubeAgreement } from './youtube-panel';

/**
 * ── The last step: when, and what goes where (ADR-117…ADR-120, redrawn by ADR-122) ──
 *
 * The time first, as two cards; then one line for each account the clip goes to, in one block: the words it goes
 * with, its hashtags, its cover and what else it was set to, and a badge that says it is ready or needs a fix. An
 * account whose details cannot be sent as they are says why here, with the way back to them, so nothing is found out
 * after the press; a TikTok post and a YouTube video say what publishing agrees to, before the press, and a TikTok
 * draft says where its words and cover are chosen and how the creator finishes it. The clip itself stands beside this
 * step, in the window's preview.
 */

const COVER_WORDS: Record<CoverPick['mode'], MessageKey> = {
  auto: 'pub.f.cover.auto',
  frame: 'pub.f.cover.frame',
  upload: 'pub.f.cover.upload',
  cinematic: 'pub.f.cover.cinematic',
};

export function Fact({ children }: { children: ReactNode }) {
  return <span className="inline-flex items-center gap-1 rounded-full border border-ink-150 bg-ink-50 px-2 py-0.5 text-xs font-medium text-ink-700">{children}</span>;
}

export type ReviewProps = {
  accounts: readonly DraftAccount[];
  chosen: readonly string[];
  drafts: PostDrafts;
  /** the privacy views every Vimeo account turned on allows (Unlisted is for paid plans) */
  vimeoViews: readonly VimeoPrivacy[];
  covers: Covers;
  /** whether the clip's run kept a small copy: a frame can still be drawn from it as the clip is sent */
  hasPreview: boolean;
  when: WhenDraft;
  onWhen: (next: WhenDraft) => void;
  nowMs: number;
  /** back to an account's details, to mend them */
  onFix: (accountId: string) => void;
  /** the clip goes to a Page as a video, not a Reel (PRD-37): said on the Page's line, which then has no Reel choices */
  pageVideo: boolean;
};

/** What else one account's post was set to, and what stops it, as each platform says it. */
type Line = { readonly facts: readonly string[]; readonly problem: Problem | null };

type Translate = ReturnType<typeof useT>;

const overLimit = (platform: string): Problem => ({ key: 'pub.window.overLimit', params: { platform } });

/** Each platform's line, typed over every platform an account can be kept for: a new one does not compile without its own. */
const LINES: Record<PublishingPlatform, (props: ReviewProps, t: Translate) => Line> = {
  facebook: ({ drafts: { facebook }, pageVideo }, t) => ({
    facts: pageVideo
      ? [t('pub.review.pageVideo')]
      : [
          ...(facebook.abTest ? [t('pub.review.versions', { n: facebook.abTest.versions.length + 1 })] : []),
          ...(facebook.draft && !facebook.abTest ? [t('pubstate.draft')] : []),
        ],
    problem: facebookFits(facebookAsSent(facebook, pageVideo)) ? null : overLimit('Facebook'),
  }),
  instagram: ({ drafts: { instagram } }, t) => ({
    facts: instagram.trial !== 'off' ? [t('pub.f.trial')] : [],
    problem: instagramFits(instagram) ? null : overLimit('Instagram'),
  }),
  youtube: ({ drafts: { youtube } }, t) => ({
    facts: [
      t(`pub.youtube.privacy.${youtube.privacy}`),
      ...(youtube.tags.length > 0 ? [t('pub.review.tags', { n: youtube.tags.length })] : []),
      ...(youtube.madeForKids ? [t('pub.f.madeForKids')] : []),
      // ADR-153: what differs from YouTube's own upload is said; its defaults are not
      ...(youtube.license === 'creativeCommon' ? [t('pub.youtube.license.creativeCommon')] : []),
      ...(youtube.paidPromotion ? [t('pub.f.paidPromotion')] : []),
      ...(youtube.notifySubscribers ? [] : [t('pub.review.quietUpload')]),
      // ADR-155: the other languages the video's words go up in
      ...(youtube.translations.length > 0 ? [t('pub.review.languages', { n: youtube.translations.length })] : []),
    ],
    problem: youtubeProblem(youtube),
  }),
  tiktok: ({ drafts: { tiktok } }, t) => ({
    facts: tiktok.draft
      ? [t('pubstate.inbox')]
      : [
          ...(tiktok.privacy ? [t(`pub.tiktok.privacy.${tiktok.privacy}`)] : []),
          ...(tiktok.disclose && tiktok.brandContent ? [t('pub.tiktok.paidShort')] : tiktok.disclose && tiktok.brandOrganic ? [t('pub.tiktok.promotionalShort')] : []),
        ],
    problem: tiktokProblem(tiktok),
  }),
  snapchat: ({ drafts: { snapchat } }, t) => ({
    facts: [
      t(`pub.snapchat.kind.${snapchat.kind}`),
      ...(snapchat.kind === 'story' ? [t('pub.snapchat.days', { n: snapchat.storyDays })] : [t(`pub.snapchat.locale.${snapchat.locale}`)]),
      ...(snapchat.link ? [t('pub.f.link')] : []),
    ],
    problem: snapchatProblem(snapchat),
  }),
  x: ({ drafts: { x } }, t) => ({
    facts: [
      ...(x.replySettings === 'everyone' ? [] : [t(`pub.x.replies.${x.replySettings}`)]),
      ...(x.partnership ? [t('pub.f.xPartnership')] : []),
      ...(x.aiLabel ? [t('pub.f.aiLabel')] : []),
    ],
    problem: xProblem(x),
  }),
  pinterest: ({ drafts: { pinterest }, covers, hasPreview, accounts, chosen, when }, t) => ({
    facts: [...(pinterest.link ? [t('pub.f.link')] : []), ...(pinterest.aiModified ? [t('pub.f.aiLabel')] : [])],
    problem: pinterestProblem(pinterest, {
      accountIds: accounts.filter((account) => account.platform === 'pinterest' && !account.blocked && chosen.includes(account.id)).map((account) => account.id),
      hasCover: willHavePicture('pinterest', covers, hasPreview),
    }),
  }),
  vimeo: ({ drafts: { vimeo }, vimeoViews }, t) => ({
    facts: [
      t(`pub.vimeo.privacy.${vimeo.view}`),
      ...(vimeo.comments === 'nobody' ? [t('pub.vimeo.commentsOff')] : []),
      ...(vimeo.license ? [t('pub.f.license')] : []),
    ],
    problem: vimeoProblem(vimeo, vimeoViews),
  }),
};

/**
 * The cover an account's platform is sent, as a fact: the platform's own choice where this window chooses none, and
 * chosen in its app where the post is finished there.
 */
function coverFact(platform: PublishingPlatform, covers: Covers, hasPreview: boolean, inApp: boolean): MessageKey {
  if (inApp) return 'pub.f.cover.inApp';
  return COVER_WORDS[isCoverPlatform(platform) ? resolveCover(platform, covers, hasPreview).pick.mode : 'auto'];
}

/** A line's badge, which arrives as the step does, one after another, and again when what it says changes. */
export function Standing({ ready, index }: { ready: boolean; index: number }) {
  const t = useT();
  const reduce = useReduce();
  return (
    <motion.span
      key={ready ? 'ready' : 'fix'}
      initial={reduce ? false : { scale: 0.6 }}
      animate={{ scale: 1 }}
      transition={{ ...SPRING.pop, delay: 0.12 + index * 0.06 }}
      className="shrink-0"
    >
      <StatusPill tone={ready ? 'ok' : 'bad'}>{ready ? t('pub.review.ready') : t('pub.review.needsFix')}</StatusPill>
    </motion.span>
  );
}

export function ReviewStep(props: ReviewProps) {
  const { accounts, chosen, drafts, covers, hasPreview, when, onWhen, nowMs, onFix } = props;
  const t = useT();
  const going = accounts.filter((account) => chosen.includes(account.id) && !account.blocked);
  const inApp = finishedInApp(drafts);
  return (
    <div className="flex flex-col gap-5">
      <Rise index={0}>
        <WhenSection value={when} onChange={onWhen} nowMs={nowMs} />
      </Rise>
      <Rise index={1}>
        <section className="flex flex-col gap-2">
          <div className="flex items-baseline justify-between gap-3">
            <h3 className="eyebrow">{t('pub.review.title')}</h3>
            {going.length > 0 ? <span className="text-xs tabular-nums text-ink-600">{t('pub.review.count', { n: going.length })}</span> : null}
          </div>
          {going.length === 0 ? (
            <p className="sheet-note flex items-center gap-2 px-3.5 py-3 text-body text-ink-700">
              <Icon name="info" size={14} className="shrink-0 text-ink-500" />
              {t('pub.window.none')}
            </p>
          ) : (
            <ul className="sheet-tile flex flex-col px-3.5">
              {going.map((account, index) => {
                const name = platformNameOf(account.platform);
                const line = LINES[account.platform](props, t);
                const { words, tags } = postWords(account.platform, drafts);
                const finished = inApp.includes(account.platform);
                return (
                  <li key={account.id} className="rule-dotted flex items-start gap-3 py-3">
                    <PlatformLogo id={account.platform} box="size-9 shrink-0 rounded-full ring-1 ring-ink-150" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-3">
                        <p className="flex min-w-0 flex-wrap items-baseline gap-x-2">
                          <bdi className="truncate text-body font-semibold text-ink-900">{account.name}</bdi>
                          <span className="text-xs text-ink-600">{name}</span>
                        </p>
                        <Standing ready={line.problem === null} index={index} />
                      </div>
                      <p dir={words ? 'auto' : undefined} className="align-page mt-0.5 truncate text-sm text-ink-700">
                        {words || (finished ? t('pub.review.wordsInApp', { platform: name }) : t('pub.review.noWords'))}
                      </p>
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {tags.length > 0 ? <Fact>#{tags.length}</Fact> : null}
                        <Fact>
                          <Icon name="thumbnail" size={11} />
                          {t(coverFact(account.platform, covers, hasPreview, finished), { platform: name })}
                        </Fact>
                        {line.facts.map((fact) => (
                          <Fact key={fact}>{fact}</Fact>
                        ))}
                      </div>
                      {line.problem ? (
                        <p className="mt-2 flex flex-wrap items-center gap-x-2 text-xs font-medium text-critical-ink">
                          {t(line.problem.key, line.problem.params)}
                          <button type="button" onClick={() => onFix(account.id)} className="font-semibold underline underline-offset-2">
                            {t('pub.review.fix')}
                            <span className="sr-only"> {account.name}</span>
                          </button>
                        </p>
                      ) : null}
                      {account.platform === 'tiktok' ? (
                        <div className="mt-2 flex flex-col gap-1">
                          {drafts.tiktok.draft ? (
                            <p className="text-xs text-ink-600">{t('pub.tiktok.inboxNote')}</p>
                          ) : (
                            <>
                              <TikTokAgreement branded={drafts.tiktok.disclose && drafts.tiktok.brandContent} />
                              <p className="text-xs text-ink-600">{t('pub.tiktok.processing')}</p>
                            </>
                          )}
                        </div>
                      ) : null}
                      {account.platform === 'youtube' ? (
                        <div className="mt-2">
                          <YouTubeAgreement />
                        </div>
                      ) : null}
                      {account.platform === 'snapchat' && drafts.snapchat.kind === 'spotlight' ? <p className="mt-2 text-xs text-ink-600">{t('pub.snapchat.review')}</p> : null}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </Rise>
    </div>
  );
}
