'use client';

import { useEffect, useRef, useState } from 'react';

import type { Failure } from '@/lib/action-result';
import type { ClipWords, Holding, SensitiveTopic } from '@/lib/editor/words';
import type { MessageKey } from '@/lib/messages';
import { useLocale, useT } from '@/lib/prefs';
import { PLATFORM_REGISTRY } from '@/lib/publishing/platforms';
import { isolate } from '@/lib/text';
import { useWorkspace } from '@/lib/workspace/provider';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import type { PublishingPlatform } from '@/types/db';

import { Refusal } from '../clips-set-up';
import { useClipsSource } from '../clips-source';
import type { WordsView } from '../editor-actions';

/**
 * ── The writer, in the publish window (ADR-137, ADR-150) ─────────────────────
 *
 * One control over the accounts' words: pressed, the writer hears the clip and writes each platform turned on its own
 * words, which land in the same fields a person types in, for them to read and change. Nothing is sent by it. What the
 * writer could not stand behind is named under the control, platform by platform with the one reason, and a clip that
 * touches a sensitive subject says so. The writer is the platform's: on a day it is not there, the window says so and
 * the fields are the person's, with nothing to set up.
 *
 * A control on content that slides and fades, so it is paper, never glass (ADR-089).
 */

export const HELD_WHY = {
  tooLong: 'pub.write.why.tooLong',
  empty: 'pub.write.why.empty',
  banned: 'pub.write.why.banned',
  unsaid: 'pub.write.why.unsaid',
  unfaithful: 'pub.write.why.unfaithful',
  unsafe: 'pub.write.why.unsafe',
} as const satisfies Record<Holding, MessageKey>;

const TOPIC = {
  hate: 'pub.write.topic.hate',
  harassment: 'pub.write.topic.harassment',
  sexual: 'pub.write.topic.sexual',
  violence: 'pub.write.topic.violence',
  'health-claim': 'pub.write.topic.health-claim',
  death: 'pub.write.topic.death',
  sorcery: 'pub.write.topic.sorcery',
  'crime-claim': 'pub.write.topic.crime-claim',
  'money-promise': 'pub.write.topic.money-promise',
  minors: 'pub.write.topic.minors',
} as const satisfies Record<SensitiveTopic, MessageKey>;

export function WriterBar({
  runId,
  clip,
  platforms,
  onWritten,
}: {
  runId: string;
  clip: number;
  /** the platforms of the accounts turned on that take words this time */
  platforms: readonly PublishingPlatform[];
  /** the words that passed, to lay into the window's fields */
  onWritten: (words: ClipWords) => void;
}) {
  const t = useT();
  const locale = useLocale();
  const { editor } = useClipsSource();
  const { toast } = useWorkspace();
  const [ready, setReady] = useState<boolean | null>(null);
  const [unread, setUnread] = useState<MessageKey | null>(null);
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState<Failure | null>(null);
  const [last, setLast] = useState<WordsView | null>(null);
  const writing = useRef(false);

  useEffect(() => {
    if (!editor) return;
    let alive = true;
    void editor.read().then((answer) => {
      if (!alive) return;
      setReady(answer.ok && answer.value.ready);
      // a read that failed says why, never that the writer is off today
      setUnread(answer.ok ? null : answer.key);
    });
    return () => {
      alive = false;
    };
  }, [editor]);

  if (!editor || ready === null) return null;

  if (!ready) {
    return (
      <p className="sheet-note flex items-start gap-2 px-3 py-2.5 text-sm text-ink-700">
        <Icon name="sparkles" size={14} className="mt-[3px] shrink-0 text-ink-600" />
        {t(unread ?? 'pub.write.unavailable')}
      </p>
    );
  }

  const write = async (): Promise<void> => {
    // the lock closes before the first wait: a second press while the first is heard asks for nothing (`pressGate`'s rule)
    if (writing.current) return;
    writing.current = true;
    setBusy(true);
    setRefusal(null);
    try {
      const answer = await editor.write(runId, clip, platforms);
      if (!answer.ok) {
        setRefusal(answer);
        return;
      }
      setLast(answer.value);
      onWritten(answer.value.words);
      const wrote = Object.keys(answer.value.words).length > 0;
      toast(wrote ? 'ok' : 'info', t(wrote ? 'pub.write.done' : 'pub.write.none'));
    } finally {
      writing.current = false;
      setBusy(false);
    }
  };

  const held = last ? (Object.entries(last.held) as [PublishingPlatform, Holding][]) : [];
  return (
    <div className="sheet-note flex flex-col gap-2.5 px-3 py-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        {/* `aria-disabled` while it works: a button that disables itself under the finger drops focus to the page */}
        <Button variant="paper" size="sm" icon={busy ? 'spinner' : 'sparkles'} aria-disabled={busy || platforms.length === 0 || undefined} onClick={() => void write()}>
          {t(busy ? 'pub.write.busy' : last ? 'pub.write.again' : 'pub.write.button')}
        </Button>
        <p className="min-w-[min(100%,14rem)] flex-1 text-xs leading-relaxed text-ink-600">{t(platforms.length === 0 ? 'editor.err.noPlatform' : 'pub.write.hint')}</p>
      </div>
      <div role="status" className="flex flex-col gap-1.5 empty:hidden">
        {last && last.sensitive.length > 0 ? (
          <p className="flex items-start gap-2 text-xs font-medium text-ink-800">
            <Icon name="alert" size={13} className="mt-[2px] shrink-0" />
            {t('pub.write.sensitive', { topics: new Intl.ListFormat(locale, { style: 'long', type: 'conjunction' }).format(last.sensitive.map((topic) => t(TOPIC[topic]))) })}
          </p>
        ) : null}
        {held.map(([platform, holding]) => (
          <p key={platform} className="flex items-start gap-2 text-xs text-ink-700">
            <Icon name="info" size={13} className="mt-[2px] shrink-0" />
            {t('pub.write.held', { platform: isolate(PLATFORM_REGISTRY[platform].name), why: t(HELD_WHY[holding]) })}
          </p>
        ))}
      </div>
      {refusal ? <Refusal failure={refusal} /> : null}
    </div>
  );
}
