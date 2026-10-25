'use client';

import { cn } from '@/lib/cn';
import { usePrefs, useT } from '@/lib/prefs';
import { RevealBlock, RevealGroup, RevealItem } from '@/components/motion/Reveal';
import type { IconName } from '@/components/ui/Icon';

import { ExampleWorkspace } from '../ExampleWorkspace';
import { IconTile } from '../IconTile';
import { MoreLink } from '../MoreLink';
import { SPACE, Section, SectionHead } from '../Section';
import { siteCopy } from '../content';

/** The titles are the dashboard's own setup ladder, so the promise and the product use the same words. */
export const STEPS = [
  { key: 'ov.setup.engine', icon: 'engine' },
  { key: 'ov.setup.workflow', icon: 'puzzle' },
  { key: 'ov.setup.run', icon: 'activity' },
] as const satisfies readonly { key: string; icon: IconName }[];

/**
 * How it works, on the landing (ADR-084): the three steps as a numbered column
 * beside the example workspace — the steps say it, the example shows it.
 */
export function HowItWorks() {
  const { locale } = usePrefs();
  const t = useT();
  const copy = siteCopy(locale).how;

  return (
    <Section block="how">
      <div className={cn(SPACE.split, 'lg:grid-cols-[minmax(0,0.78fr)_minmax(0,1.22fr)]')}>
        <div className={SPACE.column}>
          <SectionHead eyebrow={copy.eyebrow} title={copy.title} />
          <RevealGroup className="flex flex-col gap-6">
            {STEPS.map((step, i) => (
              <RevealItem key={step.key}>
                <div className="group relative flex gap-4">
                  {/* the line that joins one step to the next, across the gap between them */}
                  {i < STEPS.length - 1 ? <span aria-hidden className="absolute -bottom-6 start-[21px] top-14 w-px bg-ink-900/10" /> : null}
                  <IconTile name={step.icon} tone={i === 0 ? 'ink' : 'brand'} />
                  <div className="pt-1">
                    <h3 className="flex items-baseline gap-2 text-sub font-semibold text-ink-900">
                      <span className="ltr-num font-mono text-mono-lg text-ink-600">{`0${i + 1}`}</span>
                      {t(step.key)}
                    </h3>
                    <p className="mt-1.5 max-w-[42ch] text-body leading-relaxed text-ink-600">{copy.bodies[i]}</p>
                  </div>
                </div>
              </RevealItem>
            ))}
          </RevealGroup>
          <RevealBlock>
            <MoreLink href="/how-it-works">{copy.more}</MoreLink>
          </RevealBlock>
        </div>

        <RevealBlock delay={0.08}>
          <ExampleWorkspace />
        </RevealBlock>
      </div>
    </Section>
  );
}
