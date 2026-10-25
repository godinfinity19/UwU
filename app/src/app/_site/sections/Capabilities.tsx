'use client';

import { stateOf } from '@/lib/engines/registry';
import { cn } from '@/lib/cn';
import { usePrefs } from '@/lib/prefs';
import { Glint } from '@/components/motion/Glint';
import { RevealGroup, RevealItem } from '@/components/motion/Reveal';
import { Spotlight } from '@/components/motion/Spotlight';
import { Icon, type IconName } from '@/components/ui/Icon';
import { SoonBadge } from '@/components/ui/SoonBadge';

import { IconTile } from '../IconTile';
import { MoreLink } from '../MoreLink';
import { keepNamesWhole } from '../keep-names-whole';
import { CARD_PAD, SPACE, Section, SectionHead } from '../Section';
import { CAPABILITY_IDS, siteCopy, type CapabilityId, type CapabilityRef } from '../content';

const ICONS: Record<CapabilityId, IconName> = {
  payloads: 'shield',
  sealed: 'key',
  honesty: 'eye',
  roles: 'team',
  servers: 'server',
  slots: 'puzzle',
};

/**
 * The bento's two shapes, both with no empty cell: the lead takes two columns
 * and two rows, and four followers fill a four-column grid beside it in two
 * rows (the landing's, short enough for one screen), while five fill three
 * columns in three.
 */
const BENTO = {
  four: { grid: 'xl:grid-cols-4', lead: 'xl:row-span-2' },
  five: { grid: 'lg:grid-cols-3', lead: 'lg:row-span-2' },
} as const;

/**
 * What you get, as a bento (ADR-084): one thing leads — the data that never
 * leaves the customer's engine, with the picture of what crosses — and the
 * tiles that follow each say whether they are built, from the registry or as a
 * fact of the code. `ids` picks the tiles (the landing leaves the servers tile
 * out, `LANDING_CAPABILITY_IDS`); `onward` links to the Security page, which
 * shows them all without it.
 */
export function Capabilities({
  ids = CAPABILITY_IDS,
  onward = true,
  block = false,
}: {
  ids?: readonly CapabilityId[];
  onward?: boolean;
  block?: boolean;
}) {
  const { locale } = usePrefs();
  const c = siteCopy(locale).capabilities;
  const followers = ids.filter((id) => id !== 'payloads');
  const bento = followers.length === 4 ? BENTO.four : BENTO.five;

  return (
    <Section block={block ? 'capabilities' : undefined}>
      <SectionHead eyebrow={c.eyebrow} title={c.title} lede={c.lede} aside={onward ? <MoreLink href="/security">{c.more}</MoreLink> : undefined} />

      <RevealGroup className={cn('grid sm:grid-cols-2', SPACE.content, SPACE.cards, bento.grid)}>
        <RevealItem className={cn('flex sm:col-span-2', bento.lead)}>
          <LeadTile />
        </RevealItem>
        {followers.map((id) => (
          <RevealItem key={id} className="flex">
            <Tile id={id} />
          </RevealItem>
        ))}
      </RevealGroup>
    </Section>
  );
}

/** a fact is built by construction; a registry item answers for itself */
function isBuilt(ref: CapabilityRef): boolean {
  return ref.kind === 'fact' || stateOf(ref.id) === 'built';
}

function Tile({ id }: { id: CapabilityId }) {
  const { locale } = usePrefs();
  const copy = siteCopy(locale);
  const item = copy.capabilities.items[id];
  const built = isBuilt(item.ref);
  return (
    <Spotlight className={cn('card group flex w-full flex-col', CARD_PAD)}>
      <div className="flex items-center gap-3">
        <IconTile name={ICONS[id]} tone={built ? 'brand' : 'muted'} />
        <h3 className="min-w-0 flex-1 text-sub font-semibold text-ink-900">{item.title}</h3>
        {item.ref.kind === 'registry' ? <SoonBadge id={item.ref.id} className="shrink-0 self-start" /> : null}
      </div>
      <p className="mt-4 text-body leading-relaxed text-ink-600">{keepNamesWhole(item.body)}</p>
      {built ? (
        <p className="mt-auto inline-flex items-center gap-1.5 pt-4 text-xs font-semibold text-success-ink">
          <Icon name="check-circle" size={13} />
          {copy.built}
        </p>
      ) : null}
    </Spotlight>
  );
}

/** The lead tile: the claim, and a small picture of it — what crosses from the engine to the panel, and what stays. */
function LeadTile() {
  const { locale } = usePrefs();
  const copy = siteCopy(locale);
  const item = copy.capabilities.items.payloads;
  const flow = copy.capabilities.flow;
  return (
    <Spotlight className={cn('card group flex w-full flex-col', CARD_PAD)}>
      <Glint />
      <div className="flex items-center gap-4">
        <IconTile name={ICONS.payloads} tone="ink" size="lg" />
        <h3 className="max-w-[22ch] text-balance text-page font-semibold text-ink-900">{item.title}</h3>
      </div>
      <p className="mt-4 max-w-[56ch] text-body leading-relaxed text-ink-600 sm:text-card">{keepNamesWhole(item.body)}</p>

      <div className="mt-auto pt-6">
        <div className="glass-tile rounded-card p-4 sm:p-5">
          <div className="flex items-center gap-3">
            <span className="flex shrink-0 items-center gap-2 rounded-in bg-white/70 px-3 py-2 text-sm font-semibold text-ink-900 shadow-hair">
              <Icon name="engine" size={15} className="text-ink-600" />
              {flow.engine}
            </span>
            <span aria-hidden className="h-px flex-1 bg-gradient-to-r from-success-ink/10 via-success-ink/50 to-success-ink/10" />
            <span className="flex shrink-0 items-center gap-2 rounded-in bg-white/70 px-3 py-2 text-sm font-semibold text-ink-900 shadow-hair">
              <Icon name="dashboard" size={15} className="text-brand-600" />
              {flow.panel}
            </span>
          </div>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <div>
              <p className="flex items-center gap-1.5 text-xs font-semibold text-success-ink">
                <Icon name="arrow-right" size={13} className="rtl:-scale-x-100" />
                {flow.crosses}
              </p>
              <ul className="mt-2 flex flex-wrap gap-1.5">
                {flow.crossing.map((item) => (
                  <li key={item} className="inline-flex items-center gap-1 rounded-full border border-success-line bg-success-wash px-2.5 py-1 text-xs font-semibold text-success-ink">
                    <Icon name="check" size={11} strokeWidth={2.5} />
                    {item}
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <p className="flex items-center gap-1.5 text-xs font-semibold text-ink-700">
                <Icon name="lock" size={12} />
                {flow.stays}
              </p>
              <ul className="mt-2 flex flex-wrap gap-1.5">
                {flow.staying.map((item) => (
                  <li key={item} className="inline-flex items-center rounded-full border border-dashed border-ink-300 bg-white/50 px-2.5 py-1 text-xs font-semibold text-ink-700">
                    {item}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
        <p className="mt-3 inline-flex items-center gap-1.5 text-xs font-semibold text-success-ink">
          <Icon name="check-circle" size={13} />
          {copy.built}
        </p>
      </div>
    </Spotlight>
  );
}
