'use client';

import { useEffect, useState } from 'react';

import type { MessageKey } from '@/lib/messages';
import { useT } from '@/lib/prefs';
import { useSteadyId } from '@/lib/steady-id';
import { Card } from '@/components/ui/Card';
import { Icon, type IconName } from '@/components/ui/Icon';
import { StatusPill } from '@/components/ui/Pill';

import { useClipsSource } from './clips-source';
import { PanelHead } from './panel-head';

/**
 * ── The writer, in a workflow's settings (ADR-137, ADR-150, ADR-151) ─────────
 *
 * What the writer does for this workflow and whether it is there today. It is part of the service, run on the
 * platform's own account: nobody in an organisation sets it up, keeps a key for it or pays a provider for it, so the
 * card has nothing to fill in. Beside it on a wide screen (under it on a narrow one), in plain lines, what asking the
 * writer sends and to whom, and what is kept.
 */

const SENT = [
  { icon: 'film', words: 'lts.settings.editor.sent.clip' },
  { icon: 'thumbnail', words: 'lts.settings.editor.sent.cover' },
  { icon: 'shield', words: 'lts.settings.editor.sent.tier' },
  { icon: 'coin', words: 'lts.settings.editor.sent.cost' },
] as const satisfies readonly { icon: IconName; words: MessageKey }[];

export function WriterCard() {
  const t = useT();
  const { editor } = useClipsSource();
  const [ready, setReady] = useState<boolean | null>(null);
  const [problem, setProblem] = useState<MessageKey | null>(null);
  const sentId = useSteadyId();

  useEffect(() => {
    if (!editor) return;
    let alive = true;
    void editor.read().then((answer) => {
      if (!alive) return;
      // a read that failed says so: it is not the writer being off today
      if (answer.ok) setReady(answer.value.ready);
      else setProblem(answer.key);
    });
    return () => {
      alive = false;
    };
  }, [editor]);

  if (!editor) return null;

  return (
    <Card>
      {/* what is sent and to whom stands beside what the writer does, never under the fold */}
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,24rem)] lg:gap-8">
        <div className="min-w-0">
          <PanelHead icon="sparkles" title={t('lts.settings.editor.title')} sub={t('lts.settings.editor.body')} />
          <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2" aria-live="polite">
            {problem ? (
              <p className="text-xs text-critical-ink">{t(problem)}</p>
            ) : ready === null ? (
              <span className="skeleton h-[26px] w-40 rounded-full" aria-hidden />
            ) : (
              <StatusPill tone={ready ? 'ok' : 'muted'}>{t(ready ? 'lts.settings.editor.on' : 'lts.settings.editor.off')}</StatusPill>
            )}
          </div>
        </div>

        <WhatIsSent id={sentId} />
      </div>
    </Card>
  );
}

/** The plain lines of what asking the writer sends, to whom, and what is kept, each beside its mark. */
function WhatIsSent({ id }: { id: string }) {
  const t = useT();
  return (
    <div className="glass-tile h-fit rounded-in p-4">
      <h3 id={id} className="flex items-center gap-2 text-sm font-semibold text-ink-900">
        <Icon name="shield" size={15} className="shrink-0 text-ink-700" />
        {t('lts.settings.editor.sent.title')}
      </h3>
      <ul aria-labelledby={id} className="mt-3 flex flex-col gap-3">
        {SENT.map((line) => (
          <li key={line.words} className="flex items-start gap-2.5 text-sm leading-relaxed text-ink-700">
            <span aria-hidden className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-full bg-white text-ink-700 ring-1 ring-inset ring-ink-150">
              <Icon name={line.icon} size={12} />
            </span>
            {t(line.words)}
          </li>
        ))}
      </ul>
    </div>
  );
}
