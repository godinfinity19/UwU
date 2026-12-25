'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMemo, useState, type ReactNode } from 'react';

import type { ActionResult } from '@/lib/action-result';
import { cn } from '@/lib/cn';
import type { MessageKey } from '@/lib/messages';
import { useRole } from '@/lib/org/role-context';
import { isolate } from '@/lib/text';
import { can } from '@/lib/org/types';
import { useT } from '@/lib/prefs';
import { leavingFrom, leavingWords, type Leaving } from '@/lib/publishing/leaving-words';
import { accountStanding, PLATFORM_ORDER, PLATFORM_REGISTRY, shownAccountName, standingOf, type PlatformStanding, type SocialPlatformId } from '@/lib/publishing/platforms';
import type { SignInOutcome, SignInPlatform } from '@/lib/publishing/sign-in';
import { useSteadyId } from '@/lib/steady-id';
import { useWork } from '@/lib/use-work';
import { useWorkspace } from '@/lib/workspace/provider';
import { RevealGroup, RevealItem } from '@/components/motion/Reveal';
import { Button } from '@/components/ui/Button';
import { UndoButton } from '@/components/ui/UndoButton';
import { Callout } from '@/components/ui/Callout';
import { Card, CardHead } from '@/components/ui/Card';
import { ChannelIdentity } from '@/components/ui/ChannelIdentity';
import { Icon, type IconName } from '@/components/ui/Icon';
import { inputClass, Modal } from '@/components/ui/Modal';
import { PlatformMark } from '@/components/ui/PlatformMark';
import { StatusPill, type Tone } from '@/components/ui/Pill';
import { Segmented } from '@/components/ui/Segmented';
import { PlatformSoonBadge } from '@/components/ui/SoonBadge';
import type { PublishingAccountStatus, PublishingPlatform } from '@/types/db';

import { chooseMetaPage, disconnectAccount, discardMetaChoice, readAccountLeaving, startMetaConnect, startPlatformConnect } from './actions';
import { justConnectedChannel } from './just-connected';
import {
  appOf,
  connectAppOf,
  isPublishingPlatform,
  MANAGE_SUB,
  OPENING_WORDS,
  RULE_LINES,
  SCOPE_LINES,
  SECURITY_LINES,
  SIGN_IN_COMPANY,
  UNAVAILABLE_WORDS,
  type Availability,
  type ConnectApp,
} from './platform-kinds';

/**
 * ── Publishing: the social accounts clips are published to (ADR-108, ADR-113) ──
 *
 * The owner's Miro board, frame 01: a hero with one clear way to connect, a
 * filter row, a grid of platforms (each with how it stands and the one thing to
 * do there), and a window to manage a connected one: its accounts, the
 * permissions the sign-in asks for, what publishing does, where the sign-in is
 * kept. Facebook and Instagram are built, through one Meta sign-in; TikTok and
 * YouTube are the roadmap's next two and say "Soon" (`lib/publishing/platforms`).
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

/** Each app's way into its dialog: a server action that checks the role again and answers the dialog's address. */
const connectThrough = (app: ConnectApp): Promise<ActionResult<{ url: string }>> => (app === 'meta' ? startMetaConnect() : startPlatformConnect(app));

type Filter = 'all' | 'connected' | 'none';

const OUTCOME_TONE = { connected: 'ok', choose: 'info', none: 'warn', denied: 'info', failed: 'bad' } as const satisfies Record<MetaOutcome, 'ok' | 'info' | 'warn' | 'bad'>;
const STANDING_TONE = { connected: 'ok', attention: 'bad', unlinked: 'bad', none: 'muted' } as const satisfies Record<PlatformStanding, Tone>;
const STANDING_WORDS = { connected: 'pubstate.connected', attention: 'pubstate.needsSignIn', unlinked: 'pubstate.unlinked', none: 'pub.state.none' } as const satisfies Record<PlatformStanding, MessageKey>;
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

/** An action's answer as a toast, and the page read again from the server. */
function useAnswer(): (res: ActionResult) => void {
  const t = useT();
  const router = useRouter();
  const { toast } = useWorkspace();
  return (res) => {
    toast(res.ok ? 'ok' : 'bad', t(res.key, res.params));
    router.refresh();
  };
}

/** An app's sign-in: how an account is connected, and again when its platform stopped accepting one. */
function useConnect(app: ConnectApp | null): { readonly connect: () => void; readonly pending: boolean } {
  const t = useT();
  const { toast } = useWorkspace();
  const [pending, start] = useWork();
  const connect = () => {
    if (!app) return;
    start(async () => {
      const res = await connectThrough(app);
      if (res.ok) window.location.assign(res.value.url);
      else toast('bad', t(res.key, res.params));
    });
  };
  return { connect, pending };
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

type Section = 'accounts' | 'permissions' | 'publishing' | 'security';

const SECTIONS: readonly { id: Section; icon: IconName; title: MessageKey; sub: MessageKey }[] = [
  { id: 'accounts', icon: 'user', title: 'pub.manage.accounts', sub: 'pub.manage.accounts.sub' },
  { id: 'permissions', icon: 'key', title: 'pub.manage.permissions', sub: 'pub.manage.permissions.sub' },
  { id: 'publishing', icon: 'send', title: 'pub.manage.publishing', sub: 'pub.manage.publishing.sub' },
  { id: 'security', icon: 'shield', title: 'pub.manage.security', sub: 'pub.manage.security.sub' },
];

/**
 * A connected platform, managed in a window over the page (frame 01 B): its accounts, then what the sign-in may
 * do, what publishing does and where the sign-in is kept, one section open at a time. "Connect again" is Meta's
 * sign-in once more, the way back for an account Meta stopped accepting.
 */
function ManageDialog({
  platform,
  accounts,
  availability,
  onClose,
}: {
  platform: PublishingPlatform;
  accounts: readonly ShownAccount[];
  availability: Availability;
  onClose: () => void;
}) {
  const t = useT();
  const mayManage = can(useRole(), 'publishing.manage');
  const app = appOf(platform);
  const available = availability[app];
  const { connect, pending } = useConnect(app);
  const [open, setOpen] = useState<Section | null>('accounts');
  const mine = accounts.filter((account) => account.platform === platform);
  const needsReconnect = mine.some((account) => account.status === 'error');
  const name = PLATFORM_REGISTRY[platform].name;

  return (
    <Modal
      open
      onClose={onClose}
      title={t('pub.manage.title', { platform: name })}
      sub={t(MANAGE_SUB[app])}
      width={720}
      tall
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('action.close')}
          </Button>
          {mayManage && available ? (
            <Button variant={needsReconnect ? 'solid' : 'outline'} icon="refresh" disabled={pending} onClick={connect}>
              {pending ? t(OPENING_WORDS[app]) : t('pub.meta.reconnect')}
            </Button>
          ) : null}
        </>
      }
    >
      <div className="flex flex-col gap-2">
        {SECTIONS.map((section) => (
          <Disclosure
            key={section.id}
            section={section}
            company={SIGN_IN_COMPANY[app]}
            open={open === section.id}
            onToggle={() => setOpen(open === section.id ? null : section.id)}
          >
            {section.id === 'accounts' ? (
              <AccountList accounts={mine} all={accounts} />
            ) : section.id === 'permissions' ? (
              <ul className="flex flex-col gap-1.5">
                {SCOPE_LINES[app].map((words) => (
                  <li key={words} className="flex items-start gap-2 text-body text-ink-800">
                    <Icon name="check" size={13} className="mt-[4px] shrink-0 text-ink-600" />
                    {t(words)}
                  </li>
                ))}
              </ul>
            ) : section.id === 'publishing' ? (
              <Facts keys={RULE_LINES[app]} />
            ) : (
              <Facts keys={SECURITY_LINES[app]} />
            )}
          </Disclosure>
        ))}
      </div>
    </Modal>
  );
}

/** Plain lines, one fact each. */
function Facts({ keys }: { keys: readonly MessageKey[] }) {
  const t = useT();
  return (
    <ul className="flex flex-col gap-1.5">
      {keys.map((key) => (
        <li key={key} className="text-body leading-relaxed text-ink-800">
          {t(key)}
        </li>
      ))}
    </ul>
  );
}

/**
 * One section of the manage window: a heading whose button opens and closes it (the ARIA accordion pattern:
 * `aria-expanded`, `aria-controls`, and the panel a region named by its button). Four sections, so a region each.
 */
function Disclosure({
  section,
  company,
  open,
  onToggle,
  children,
}: {
  section: (typeof SECTIONS)[number];
  /** whose sign-in the window is about, for a line that names it */
  company: string;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  const t = useT();
  const buttonId = useSteadyId();
  const panelId = useSteadyId();
  return (
    <div className="glass-tile rounded-in">
      <h3>
        <button
          id={buttonId}
          type="button"
          aria-expanded={open}
          aria-controls={panelId}
          onClick={onToggle}
          className="flex w-full items-center gap-3 rounded-in p-3 text-start transition-colors duration-150 ease-brand hover:bg-white/50"
        >
          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-in border border-ink-150 bg-white/70 text-ink-700">
            <Icon name={section.icon} size={15} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-body font-semibold text-ink-900">{t(section.title)}</span>
            <span className="block text-xs text-ink-600">{t(section.sub, { company })}</span>
          </span>
          <Icon name={open ? 'chevron-up' : 'chevron-down'} size={14} className="shrink-0 text-ink-600" />
        </button>
      </h3>
      {open ? (
        <div id={panelId} role="region" aria-labelledby={buttonId} className="px-3 pb-3 pt-1">
          {children}
        </div>
      ) : null}
    </div>
  );
}

/**
 * The platform's accounts, each with how it stands and, for a role that may, "Disconnect", asked again in place
 * (a second window over this one would be a dialog in a dialog for one yes). The question says what goes with the
 * account, read as it is asked (W-170): what waits here is cancelled, and a Reel Facebook holds still goes out.
 */
function AccountList({ accounts, all }: { accounts: readonly ShownAccount[]; all: readonly ShownAccount[] }) {
  const t = useT();
  if (accounts.length === 0) return <p className="text-body text-ink-700">{t('pub.manage.none')}</p>;
  return (
    <ul className="flex flex-col">
      {accounts.map((account) => (
        <AccountRow key={account.id} account={account} pageName={all.find((page) => page.id === account.parentId)?.name ?? null} />
      ))}
    </ul>
  );
}

export function AccountRow({ account, pageName }: { account: ShownAccount; pageName: string | null }) {
  const t = useT();
  const answer = useAnswer();
  const mayManage = can(useRole(), 'publishing.manage');
  const [asking, setAsking] = useState(false);
  const [leaving, setLeaving] = useState<Leaving | null>(null);
  const [reading, startReading] = useWork();
  const [pending, start] = useWork();
  const shownName = shownAccountName(account);
  const standing = accountStanding(account);

  const ask = () =>
    startReading(async () => {
      // unread, the question still says that anything waiting is cancelled
      setLeaving(await leavingFrom(() => readAccountLeaving(account.id)));
      setAsking(true);
    });
  const remove = () =>
    start(async () => {
      const removed = await disconnectAccount(account.id);
      answer(removed);
      return removed.ok;
    });

  return (
    <li className="rule-dotted flex flex-col gap-2 py-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <div className="min-w-[min(100%,12rem)] flex-1">
          {account.platform === 'youtube' ? (
            // a channel as YouTube shows it, its face and name opening it on YouTube
            <ChannelIdentity channel={account} className="w-fit max-w-full" />
          ) : (
            <>
              {/* a Page is named as one; every other account by its platform, a brand the same in both languages */}
              <p className="text-xs font-medium text-ink-600">{account.platform === 'facebook' ? t('pub.account.facebook') : PLATFORM_REGISTRY[account.platform].name}</p>
              <p dir="auto" className="break-words text-body font-semibold text-ink-900 align-page">
                {shownName}
              </p>
              {account.platform === 'instagram' && pageName && !account.unlinked ? <p className="text-sm text-ink-600">{t('pub.account.via', { page: pageName })}</p> : null}
            </>
          )}
        </div>
        <StatusPill tone={STANDING_TONE[standing]}>{t(STANDING_WORDS[standing])}</StatusPill>
        {mayManage && !asking ? (
          <Button size="sm" variant="ghost" aria-busy={reading} onClick={() => (reading ? undefined : ask())}>
            {reading ? t('action.working') : t('pub.account.remove')}
            <span className="sr-only"> — {shownName}</span>
          </Button>
        ) : null}
      </div>
      {standing !== 'connected' ? (
        <p role="status" className="rounded-in border border-critical-line bg-critical-wash/70 px-3 py-2 text-body text-critical-ink">
          {standing === 'unlinked'
            ? t('pub.account.unlinked', { page: isolate(pageName ?? t('pub.account.facebook')) })
            : t('pub.account.needsSignIn', { company: SIGN_IN_COMPANY[appOf(account.platform)] })}
        </p>
      ) : null}
      {asking ? (
        <div role="group" aria-label={t('pub.account.removeTitle', { name: shownName })} className="rounded-in border border-ink-150 bg-white/80 p-3">
          <p className="text-body font-semibold text-ink-900">{t('pub.account.removeTitle', { name: shownName })}</p>
          <p className="mt-1 text-sm text-ink-700">
            {t('pub.account.removeBody')}
            {account.platform === 'facebook' ? ` ${t('pub.account.removeWithPage')}` : null}
            {leavingWords(t, leaving) ? ` ${leavingWords(t, leaving)}` : null}
          </p>
          <div className="mt-3 flex flex-wrap justify-end gap-2">
            <Button size="sm" variant="ghost" disabled={pending} onClick={() => setAsking(false)}>
              {t('action.cancel')}
            </Button>
            <UndoButton
              label={pending ? t('action.working') : t('pub.account.remove')}
              doneLabel={t('undo.disconnected')}
              icon="unlink"
              tone="danger"
              context={shownName}
              disabled={pending}
              // Cancel, Escape and closing the window all take this question away, and each means "keep it"
              dropsOnLeave
              onCommit={remove}
            />
          </div>
        </div>
      ) : null}
    </li>
  );
}
