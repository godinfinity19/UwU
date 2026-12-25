'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';

import { cn } from '@/lib/cn';
import type { MessageKey } from '@/lib/messages';
import { useRole } from '@/lib/org/role-context';
import { can } from '@/lib/org/types';
import { useT } from '@/lib/prefs';
import { PLATFORM_ORDER, PLATFORM_REGISTRY, standingOf, type PlatformStanding, type SocialPlatformId } from '@/lib/publishing/platforms';
import type { SignInOutcome, SignInPlatform } from '@/lib/publishing/sign-in';
import { useWork } from '@/lib/use-work';
import { RevealGroup, RevealItem } from '@/components/motion/Reveal';
import { Button } from '@/components/ui/Button';
import { Callout } from '@/components/ui/Callout';
import { Card, CardHead } from '@/components/ui/Card';
import { ChannelIdentity } from '@/components/ui/ChannelIdentity';
import { Icon, type IconName } from '@/components/ui/Icon';
import { inputClass } from '@/components/ui/Modal';
import { PlatformMark } from '@/components/ui/PlatformMark';
import { StatusPill } from '@/components/ui/Pill';
import { Segmented } from '@/components/ui/Segmented';
import { PlatformSoonBadge } from '@/components/ui/SoonBadge';
import type { PublishingAccountStatus, PublishingPlatform } from '@/types/db';

import { chooseMetaPage, discardMetaChoice } from './actions';
import { justConnectedChannel } from './just-connected';
import { ManageDialog } from './manage-dialog';
import {
  connectAppOf,
  isPublishingPlatform,
  OPENING_WORDS,
  STANDING_TONE,
  STANDING_WORDS,
  UNAVAILABLE_WORDS,
  type Availability,
} from './platform-kinds';
import { useAnswer, useConnect } from './publishing-hooks';

/**
 * ── Publishing: the social accounts clips are published to (ADR-108, ADR-113) ──
 *
 * The owner's Miro board, frame 01: a hero with one clear way to connect, a
 * filter row, a grid of platforms (each with how it stands and the one thing to
 * do there), and a window to manage a connected one: its accounts, the
 * permissions the sign-in asks for, what publishing does, where the sign-in is
 * kept. Which platforms work and which say "Soon" is the registry's word
 * (`lib/publishing/platforms`); Facebook and Instagram share one Meta sign-in.
 *
 * Every control calls a server action that checks the role again; the page only
 * offers what `can()` allows. No token reaches this component: an account is
 * its name and state.
 */

export type MetaOutcome = 'connected' | 'choose' | 'none' | 'denied' | 'failed';

/** An account as this page shows it: a YouTube channel also with where its picture is read and its page on YouTube. */
export type ShownAccount = {
  readonly id: string;
  readonly platform: PublishingPlatform;
  readonly name: string;
  readonly handle: string | null;
  readonly parentId: string | null;
  readonly status: PublishingAccountStatus;
  readonly unlinked: boolean;
  readonly connectedAt: string;
  readonly picture: string | null;
  readonly link: string | null;
};

/** A Page offered to choose from: never its token. */
export type ShownPage = { readonly id: string; readonly name: string; readonly instagram: string | null; readonly canPublish: boolean };

/** The word Google's or TikTok's callback sent the person back with (ADR-118). */
export type SignInReturn = { readonly platform: SignInPlatform; readonly outcome: SignInOutcome };

export type PublishingProps = {
  /** null where they could not be read: an empty list is a workspace with none connected */
  readonly accounts: readonly ShownAccount[] | null;
  readonly choice: readonly ShownPage[] | null;
  readonly outcome: MetaOutcome | null;
  readonly signIn: SignInReturn | null;
  /** whether this installation can sign in through each app at all */
  readonly availability: Availability;
  /** what could not be read, in our words */
  readonly problem: MessageKey | null;
};

const SIGN_IN_TONE = { connected: 'ok', denied: 'info', nochannel: 'warn', scope: 'warn', failed: 'bad' } as const satisfies Record<SignInOutcome, 'ok' | 'info' | 'warn' | 'bad'>;

type Filter = 'all' | 'connected' | 'none';

const OUTCOME_TONE = { connected: 'ok', choose: 'info', none: 'warn', denied: 'info', failed: 'bad' } as const satisfies Record<MetaOutcome, 'ok' | 'info' | 'warn' | 'bad'>;
const TILE_WORDS = {
  facebook: 'pub.tile.facebook',
  instagram: 'pub.tile.instagram',
  tiktok: 'pub.tile.tiktok',
  youtube: 'pub.tile.youtube',
  x: 'pub.tile.x',
  linkedin: 'pub.tile.linkedin',
  snapchat: 'pub.tile.snapchat',
  pinterest: 'pub.tile.pinterest',
  threads: 'pub.tile.threads',
  vimeo: 'pub.tile.vimeo',
  dailymotion: 'pub.tile.dailymotion',
  reddit: 'pub.tile.reddit',
  rumble: 'pub.tile.rumble',
} as const satisfies Record<SocialPlatformId, MessageKey>;

export function PublishingView({ accounts: read, choice, outcome, signIn, availability, problem }: PublishingProps) {
  const t = useT();
  const [filter, setFilter] = useState<Filter>('all');
  const [text, setText] = useState('');
  const [managing, setManaging] = useState<PublishingPlatform | null>(null);
  const accounts = useMemo(() => read ?? [], [read]);

  const standings = useMemo(() => new Map(PLATFORM_ORDER.map((id) => [id, standingOf(accounts, id)] as const)), [accounts]);
  const kept = justConnectedChannel(accounts, signIn);
  const linked = PLATFORM_ORDER.filter((id) => standings.get(id)?.standing !== 'none').length;
  const shown = PLATFORM_ORDER.filter((id) => {
    const standing = standings.get(id)?.standing ?? 'none';
    if (filter === 'connected' && standing === 'none') return false;
    if (filter === 'none' && standing !== 'none') return false;
    const wanted = text.trim().toLocaleLowerCase();
    return wanted === '' || PLATFORM_REGISTRY[id].name.toLocaleLowerCase().includes(wanted);
  });

  return (
    <RevealGroup className="flex flex-col gap-5">
      <RevealItem>
        <Hero available={availability.meta} read={read !== null} connected={accounts.some((account) => account.platform === 'facebook')} />
      </RevealItem>
      {outcome ? (
        <RevealItem>
          <Callout tone={OUTCOME_TONE[outcome]} icon={outcome === 'connected' ? 'check' : 'info'}>
            {t(`pub.meta.outcome.${outcome}`)}
          </Callout>
        </RevealItem>
      ) : null}
      {signIn ? (
        <RevealItem>
          <Callout tone={SIGN_IN_TONE[signIn.outcome]} icon={signIn.outcome === 'connected' ? 'check' : 'info'}>
            {t(`pub.${signIn.platform}.outcome.${signIn.outcome}`)}
            {/* which channel the sign-in now acts for, as YouTube shows it (YouTube's developer policies) */}
            {kept ? <ChannelIdentity channel={kept} size="sm" ink="inherit" className="mt-3 w-fit max-w-full" /> : null}
          </Callout>
        </RevealItem>
      ) : null}
      {problem ? (
        <RevealItem>
          <Callout tone="bad">{t(problem)}</Callout>
        </RevealItem>
      ) : null}
      {choice ? (
        <RevealItem>
          <ChoiceCard pages={choice} />
        </RevealItem>
      ) : null}

      {read === null ? (
        <RevealItem>
          <Callout tone="warn" icon="alert">
            {t('pub.unread')}
          </Callout>
        </RevealItem>
      ) : (
        <RevealItem>
          <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
            <section aria-labelledby="platforms" className="flex min-w-0 flex-col gap-3">
              <h2 id="platforms" className="sr-only">
                {t('pub.grid.title')}
              </h2>
              <div className="flex flex-wrap items-center gap-3">
                <Segmented
                  value={filter}
                  onChange={setFilter}
                  items={[
                    { key: 'all', label: t('pub.filter.all') },
                    { key: 'connected', label: t('pub.filter.connected', { n: linked }) },
                    { key: 'none', label: t('pub.filter.notConnected', { n: PLATFORM_ORDER.length - linked }) },
                  ]}
                  label={t('pub.filter.label')}
                  size="sm"
                  grow={false}
                />
                <div className="relative min-w-[min(100%,12rem)] flex-1">
                  <Icon name="search" size={14} className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-ink-500" />
                  <input
                    type="search"
                    value={text}
                    onChange={(event) => setText(event.target.value)}
                    aria-label={t('pub.search.label')}
                    placeholder={t('pub.search.label')}
                    className={cn(inputClass, 'h-[32px] ps-8 text-sm')}
                  />
                </div>
              </div>
              {shown.length === 0 ? (
                <p className="py-8 text-center text-body text-ink-700">{t('pub.search.none')}</p>
              ) : (
                <ul className="grid gap-3 sm:grid-cols-2">
                  {shown.map((id) => (
                    <PlatformTile key={id} id={id} {...(standings.get(id) ?? { standing: 'none', count: 0 })} availability={availability} onManage={setManaging} />
                  ))}
                </ul>
              )}
            </section>
            <aside aria-labelledby="pub-why" className="flex flex-col gap-3">
              <WhyCard />
              <Link href="/help" className="surface-card group flex items-center gap-3 rounded-card p-4 shadow-hair transition-shadow duration-150 ease-brand hover:shadow-card">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-in border border-ink-150 bg-white/70 text-ink-700">
                  <Icon name="help" size={18} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-body font-semibold text-ink-900">{t('pub.help.title')}</span>
                  <span className="block text-xs text-ink-600">{t('pub.help.body')}</span>
                </span>
                <Icon name="chevron-right" size={14} className="shrink-0 text-ink-500 rtl:rotate-180" />
              </Link>
            </aside>
          </div>
        </RevealItem>
      )}

      {managing ? <ManageDialog platform={managing} accounts={accounts} availability={availability} onClose={() => setManaging(null)} /> : null}
    </RevealGroup>
  );
}

/** The page's opening: what it is, and its one clear action. */
function Hero({ available, read, connected }: { available: boolean; read: boolean; connected: boolean }) {
  const t = useT();
  const mayManage = can(useRole(), 'publishing.manage');
  const { connect, pending } = useConnect('meta');
  return (
    <Card className="overflow-hidden">
      <div className="grid items-center gap-6 lg:grid-cols-[minmax(0,1fr)_auto]">
        <div className="min-w-0">
          <p className="eyebrow mb-1">{t('pub.eyebrow')}</p>
          <h1 className="text-page font-semibold tracking-tight text-ink-900">{t('pub.hero.title')}</h1>
          <p className="mt-2 max-w-prose text-body leading-relaxed text-ink-700">{t('pub.lede')}</p>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            {!available ? (
              <p className="text-body text-ink-700">{t('pub.meta.unavailable')}</p>
            ) : !read ? null : mayManage ? (
              <Button variant={connected ? 'outline' : 'solid'} icon="link" disabled={pending} onClick={connect}>
                {pending ? t('pub.meta.opening') : connected ? t('pub.meta.reconnect') : t('pub.meta.connect')}
              </Button>
            ) : (
              <p className="text-body text-ink-700">{t('pub.admin')}</p>
            )}
          </div>
        </div>
        <div aria-hidden className="hidden grid-cols-3 gap-3 lg:grid">
          {PLATFORM_ORDER.map((id) => (
            <PlatformMark key={id} id={id} />
          ))}
        </div>
      </div>
    </Card>
  );
}

/** One platform: how it stands and the one thing to do there. A platform that is not built says so and offers nothing. */
function PlatformTile({
  id,
  standing,
  count,
  availability,
  onManage,
}: {
  id: SocialPlatformId;
  standing: PlatformStanding;
  count: number;
  availability: Availability;
  onManage: (platform: PublishingPlatform) => void;
}) {
  const t = useT();
  const mayManage = can(useRole(), 'publishing.manage');
  const app = connectAppOf(id);
  const { connect, pending } = useConnect(app);
  const entry = PLATFORM_REGISTRY[id];
  const soon = entry.state === 'soon' || app === null;
  const available = app !== null && availability[app];
  return (
    <li className="flex">
      <div role="group" aria-labelledby={`platform-${id}`} className="surface-card flex flex-1 flex-col gap-3 rounded-card p-4 shadow-hair">
        <div className="flex items-start justify-between gap-3">
          <PlatformMark id={id} />
          {soon ? <PlatformSoonBadge id={id} /> : <StatusPill tone={STANDING_TONE[standing]}>{t(STANDING_WORDS[standing])}</StatusPill>}
        </div>
        <div>
          <h3 id={`platform-${id}`} className="text-card font-semibold text-ink-900">
            <bdi>{entry.name}</bdi>
          </h3>
          <p className="mt-1 text-xs leading-relaxed text-ink-600">{t(TILE_WORDS[id])}</p>
          {count > 0 ? <p className="mt-1 text-xs font-medium text-ink-700">{t('pub.tile.count', { n: count })}</p> : null}
          {id === 'instagram' && standing === 'none' && !soon ? <p className="mt-1 text-xs text-ink-600">{t('pub.tile.through')}</p> : null}
        </div>
        {soon || !app || !isPublishingPlatform(id) ? null : (
          <div className="mt-auto flex flex-wrap items-center gap-2">
            {standing !== 'none' ? (
              <Button size="sm" variant={standing === 'attention' ? 'solid' : 'outline'} icon="sliders" onClick={() => onManage(id)}>
                {t('pub.tile.manage')}
                <span className="sr-only"> — {entry.name}</span>
              </Button>
            ) : !available ? (
              <p className="text-xs text-ink-600">{t(UNAVAILABLE_WORDS[app])}</p>
            ) : mayManage ? (
              <Button size="sm" variant="solid" icon="link" disabled={pending} onClick={connect}>
                {pending ? t(OPENING_WORDS[app]) : t('pub.tile.connect')}
                <span className="sr-only"> — {entry.name}</span>
              </Button>
            ) : (
              <p className="text-xs text-ink-600">{t('pub.admin')}</p>
            )}
          </div>
        )}
      </div>
    </li>
  );
}

/** Why connecting is worth it, in three plain lines. */
function WhyCard() {
  const t = useT();
  const items: readonly { icon: IconName; title: MessageKey; body: MessageKey }[] = [
    { icon: 'send', title: 'pub.why.one', body: 'pub.why.one.body' },
    { icon: 'layers', title: 'pub.why.two', body: 'pub.why.two.body' },
    { icon: 'shield', title: 'pub.why.three', body: 'pub.why.three.body' },
  ];
  return (
    <Card>
      <h2 id="pub-why" className="mb-3 text-card font-semibold">
        {t('pub.why.title')}
      </h2>
      <ul className="flex flex-col gap-3">
        {items.map((item) => (
          <li key={item.title} className="flex items-start gap-3">
            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-in border border-ink-150 bg-white/70 text-ink-700">
              <Icon name={item.icon} size={15} />
            </span>
            <span className="min-w-0">
              <span className="block text-sm font-semibold text-ink-900">{t(item.title)}</span>
              <span className="block text-xs leading-relaxed text-ink-600">{t(item.body)}</span>
            </span>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function ChoiceCard({ pages }: { pages: readonly ShownPage[] }) {
  const t = useT();
  const answer = useAnswer();
  const mayManage = can(useRole(), 'publishing.manage');
  const [pending, start] = useWork();
  const [busy, setBusy] = useState<string | null>(null);

  const choose = (id: string) => {
    setBusy(id);
    start(async () => {
      answer(await chooseMetaPage(id));
      setBusy(null);
    });
  };

  return (
    <Card>
      <CardHead title={t('pub.meta.choose.title')} sub={String(pages.length)} />
      <ul className="flex flex-col">
        {pages.map((page) => (
          <li key={page.id} className="rule-dotted flex flex-wrap items-center gap-x-3 gap-y-2 py-3">
            <div className="min-w-[min(100%,14rem)] flex-1">
              <p dir="auto" className="break-words text-body font-semibold text-ink-900 align-page">
                {page.name}
              </p>
              <p className="text-sm text-ink-600">
                {!page.canPublish
                  ? t('pub.meta.choose.cannot')
                  : page.instagram
                    ? t('pub.meta.choose.instagram', { handle: page.instagram })
                    : t('pub.meta.choose.noInstagram')}
              </p>
            </div>
            {mayManage && page.canPublish ? (
              <Button size="sm" variant="solid" disabled={pending} onClick={() => choose(page.id)}>
                {busy === page.id ? t('action.working') : t('pub.meta.choose.use')}
                <span className="sr-only"> — {page.name}</span>
              </Button>
            ) : null}
          </li>
        ))}
      </ul>
      {mayManage ? (
        <div className="mt-3">
          <Button size="sm" variant="ghost" disabled={pending} onClick={() => start(async () => answer(await discardMetaChoice()))}>
            {t('action.cancel')}
          </Button>
        </div>
      ) : null}
    </Card>
  );
}
