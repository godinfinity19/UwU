'use client';

import { usePrefs, useT } from '@/lib/prefs';
import { RevealGroup, RevealItem } from '@/components/motion/Reveal';
import { Icon, type IconName } from '@/components/ui/Icon';

import { Section, SectionHead } from '../Section';
import { siteCopy } from '../content';

/** The titles are the dashboard's own setup ladder, so the promise and the product use the same words. */
const STEPS = [
  { key: 'ov.setup.engine', icon: 'engine' },
  { key: 'ov.setup.workflow', icon: 'puzzle' },
  { key: 'ov.setup.run', icon: 'activity' },
] as const satisfies readonly { key: string; icon: IconName }[];

export function Steps() {
  const { locale } = usePrefs();
  const t = useT();
  const copy = siteCopy(locale).steps;

  return (
    <Section id="how" className="scroll-mt-24">
      <SectionHead eyebrow={copy.eyebrow} title={copy.title} />

      <div className="mt-10">
        <RevealGroup className="grid gap-4 lg:grid-cols-3">
          {STEPS.map((step, i) => (
            <RevealItem key={step.key} className="flex">
              <article className="card flex w-full flex-col p-6">
                <div className="flex items-center gap-3">
                  <span className="grid h-[52px] w-[52px] place-items-center rounded-xl bg-ink-900 text-white shadow-card">
                    <Icon name={step.icon} size={22} />
                  </span>
                  <span className="ltr-num font-mono text-mono-lg font-semibold text-ink-400">0{i + 1}</span>
                </div>
                <h3 className="mt-6 text-tile font-semibold text-ink-900">{t(step.key)}</h3>
                <p className="mt-2 text-body leading-relaxed text-ink-600">{copy.bodies[i]}</p>
              </article>
            </RevealItem>
          ))}
        </RevealGroup>
      </div>
    </Section>
  );
}
