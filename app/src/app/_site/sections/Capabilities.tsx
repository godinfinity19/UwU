'use client';

import { stateOf } from '@/lib/engines/registry';
import { usePrefs } from '@/lib/prefs';
import { RevealGroup, RevealItem } from '@/components/motion/Reveal';
import { Spotlight } from '@/components/motion/Spotlight';
import { Icon, type IconName } from '@/components/ui/Icon';
import { SoonBadge } from '@/components/ui/SoonBadge';

import { Section, SectionHead } from '../Section';
import { CAPABILITY_IDS, siteCopy, type CapabilityId, type CapabilityRef } from '../content';

const ICONS: Record<CapabilityId, IconName> = {
  honesty: 'eye',
  sealed: 'key',
  payloads: 'shield',
  roles: 'team',
  servers: 'server',
  slots: 'puzzle',
};

export function Capabilities() {
  const { locale } = usePrefs();
  const copy = siteCopy(locale);
  const c = copy.capabilities;

  return (
    <Section>
      <SectionHead eyebrow={c.eyebrow} title={c.title} lede={c.lede} />

      <RevealGroup className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {CAPABILITY_IDS.map((id) => {
          const item = c.items[id];
          const built = isBuilt(item.ref);
          return (
            <RevealItem key={id} className="flex">
              <Spotlight className="card flex w-full flex-col p-6">
                <div className="flex items-start justify-between gap-3">
                  <span
                    className={
                      built
                        ? 'grid h-11 w-11 place-items-center rounded-xl bg-white/80 text-brand-600 shadow-hair'
                        : 'grid h-11 w-11 place-items-center rounded-xl border border-dashed border-ink-300 bg-white/40 text-ink-400'
                    }
                  >
                    <Icon name={ICONS[id]} size={20} />
                  </span>
                  {item.ref.kind === 'registry' ? <SoonBadge id={item.ref.id} /> : null}
                </div>
                <h3 className="mt-5 text-sub font-semibold text-ink-900">{item.title}</h3>
                <p className="mt-2 text-body leading-relaxed text-ink-600">{item.body}</p>
                {built ? (
                  <p className="mt-auto inline-flex items-center gap-1.5 pt-5 text-xs font-semibold text-success-ink">
                    <Icon name="check-circle" size={13} />
                    {copy.built}
                  </p>
                ) : null}
              </Spotlight>
            </RevealItem>
          );
        })}
      </RevealGroup>
    </Section>
  );
}

/** a fact is built by construction; a registry item answers for itself */
function isBuilt(ref: CapabilityRef): boolean {
  return ref.kind === 'fact' || stateOf(ref.id) === 'built';
}
