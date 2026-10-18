'use client';

import { useFormState, useFormStatus } from 'react-dom';
import { useState } from 'react';

import { cn } from '@/lib/cn';
import { useStudio } from '@/lib/studio/provider';
import { RevealBlock } from '@/components/motion/Reveal';
import { Button, ButtonLink } from '@/components/ui/Button';
import { Card, CardHead } from '@/components/ui/Card';
import { Icon } from '@/components/ui/Icon';
import { StatusPill } from '@/components/ui/Pill';
import { Toggle } from '@/components/ui/Form';
import { PageHeader } from '@/components/shell/PageHeader';
import { saveContentSettings, type ContentSettingsState } from './actions';

/**
 * Content Settings — the review policy, on its own page beside the clips it governs.
 *
 * There is exactly one switch here on purpose. It answers a question that used to
 * be answered twice and differently: the UI guard refused every draft while the
 * publish action let one through, so whether a clip could go out without review
 * depended on which door you came in by. Now both read this row.
 *
 * The consequence of each position is written out rather than implied, because the
 * permissive one removes the product's declared first rule ("no publishing without
 * human approval") and the reader deserves to see that before they flip it, not after.
 */
export function ContentSettingsForm() {
  const [state, formAction] = useFormState<ContentSettingsState, FormData>(saveContentSettings, null);
  const { view } = useStudio();

  /**
   * Seeded from the snapshot the layout already loaded — the same row the guard
   * reads, so this page cannot show one answer while publishing enforces another.
   * Local state after that is the switch's visual position only; what gets
   * reported is whatever the server says came back.
   */
  const [on, setOn] = useState(view.data.settings.allowPublishWithoutReview);

  const waiting = view.clips.counts.draft;

  return (
    <>
      <PageHeader
        title="Content Settings"
        lede="Who decides when a clip is ready to publish — you or automation."
        back={{ href: '/content', label: 'Content Library' }}
      />

      <RevealBlock>
        <form action={formAction}>
          <Card>
            <CardHead
              title="Pre-publish Review"
              sub={on ? 'Disabled — clips can publish directly' : 'Enabled — manual approval required'}
            >
              <StatusPill tone={on ? 'warn' : 'ok'} icon={on ? 'alert' : 'shield'}>
                {on ? 'Unreviewed' : 'Protected'}
              </StatusPill>
            </CardHead>

            {/* The switch is a real checkbox so the form submits without JS; the
                Toggle is its visual half and drives the same name. */}
            <input
              type="checkbox"
              name="allowPublishWithoutReview"
              className="sr-only"
              checked={on}
              onChange={(e) => setOn(e.target.checked)}
            />

            <div className="flex items-start gap-4">
              <Toggle checked={on} onChange={setOn} label="Allow publishing without review" />
              <div className="min-w-0 flex-1">
                <p className="text-body font-medium text-ink-900">Allow publishing without review</p>
                <p className="mt-1 text-xs leading-relaxed text-ink-500">
                  When enabled, any new clip in &ldquo;Draft&rdquo; status can be published directly without human inspection.
                  When disabled, you must open the Content Library, review the clip, and click &ldquo;Approve&rdquo; first.
                </p>
              </div>
            </div>

            {/* Both outcomes stated plainly. The permissive one removes a safety
                rule, so it does not get to hide behind a neutral label. */}
            <ul className="mt-5 flex flex-col">
              <Consequence
                on={!on}
                icon="shield"
                tone="ok"
                title="Review Enabled (Default)"
                body="No clip reaches any platform before you inspect and approve it. New clips wait in the Content Library marked as needing review."
              />
              <Consequence
                on={on}
                icon="alert"
                tone="warn"
                title="Review Disabled"
                body="Clips can be published without manual inspection. Captions and hashtags are AI-generated, so any errors will reach your audience directly."
              />
            </ul>

            {waiting > 0 ? (
              <p className="mt-4 flex items-center gap-2 rounded-in border border-ink-150 bg-ink-50 px-3 py-2 text-xs text-ink-600">
                <Icon name="layers" size={13} className="shrink-0" />
                {waiting} {waiting === 1 ? 'clip is' : 'clips are'} currently waiting for review.
                <ButtonLink href="/content" variant="ghost" size="sm" className="ms-auto shrink-0">
                  Review Clips
                </ButtonLink>
              </p>
            ) : null}

            <div className="mt-6 flex items-center gap-3">
              <SaveButton />
              {state ? (
                <p
                  role="status"
                  className={cn('text-xs', state.ok ? 'text-success-ink' : 'text-critical-ink')}
                >
                  {state.message}
                </p>
              ) : null}
            </div>
          </Card>
        </form>
      </RevealBlock>
    </>
  );
}

function SaveButton() {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" variant="solid" icon="save" disabled={pending}>
      {pending ? 'Saving…' : 'Save'}
    </Button>
  );
}

function Consequence({
  on,
  icon,
  tone,
  title,
  body,
}: {
  on: boolean;
  icon: 'shield' | 'alert';
  tone: 'ok' | 'warn';
  title: string;
  body: string;
}) {
  return (
    <li className={cn('rule-dotted flex items-start gap-3 py-3', !on && 'opacity-45')}>
      <Icon
        name={icon}
        size={15}
        className={cn('mt-[2px] shrink-0', tone === 'ok' ? 'text-success-ink' : 'text-warning-ink')}
      />
      <div className="min-w-0">
        <p className="text-body font-medium text-ink-900">{title}</p>
        <p className="mt-[2px] text-xs leading-relaxed text-ink-500">{body}</p>
      </div>
      {on ? (
        <StatusPill tone={tone} className="ms-auto shrink-0">
          Active
        </StatusPill>
      ) : null}
    </li>
  );
}
