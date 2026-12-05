'use client';

import { useEffect, useId, useRef, useState, useTransition, type FormEvent } from 'react';

import type { Failure } from '@/lib/action-result';
import { fullDate } from '@/lib/format';
import type { MessageKey } from '@/lib/messages';
import { useRole } from '@/lib/org/role-context';
import { can } from '@/lib/org/types';
import { useLocale, useT } from '@/lib/prefs';
import { useWorkspace } from '@/lib/workspace/provider';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Icon, type IconName } from '@/components/ui/Icon';
import { inputClass } from '@/components/ui/Modal';
import { StatusPill } from '@/components/ui/Pill';
import { UndoButton } from '@/components/ui/UndoButton';

import { Refusal } from './clips-set-up';
import { useClipsSource } from './clips-source';
import type { EditorView } from './editor-actions';
import { PanelHead } from './panel-head';

/**
 * ── The writer's key, in a workflow's settings (ADR-137) ─────────────────────
 *
 * Where an organisation gives the writer its own Gemini key: tried against Google before it is kept, sealed, and
 * never shown again, so the card only ever says that a key is there and since when. Beside it on a wide screen (under
 * it on a narrow one), in three plain lines, what turning the writer on sends and to whom, since a person decides that
 * before they paste a key. A role that may not change the organisation's settings reads how the writer stands and who
 * can change it.
 */

const SENT = [
  { icon: 'film', words: 'lts.settings.editor.sent.clip' },
  { icon: 'shield', words: 'lts.settings.editor.sent.tier' },
  { icon: 'coin', words: 'lts.settings.editor.sent.cost' },
] as const satisfies readonly { icon: IconName; words: MessageKey }[];

export function EditorKeyCard() {
  const t = useT();
  const locale = useLocale();
  const { editor } = useClipsSource();
  const mayChange = can(useRole(), 'settings.write');
  const { toast } = useWorkspace();
  const [view, setView] = useState<EditorView | null>(null);
  const [replacing, setReplacing] = useState(false);
  const [typed, setTyped] = useState('');
  const [refusal, setRefusal] = useState<Failure | null>(null);
  const [pending, start] = useTransition();
  const field = useRef<HTMLInputElement | null>(null);
  const fieldId = useId();
  const hintId = useId();
  const sentId = useId();

  useEffect(() => {
    if (!editor) return;
    let alive = true;
    void editor.read().then((answer) => {
      if (!alive) return;
      if (answer.ok) setView(answer.value);
      else {
        setView({ connected: false, savedAt: null });
        setRefusal(answer);
      }
    });
    return () => {
      alive = false;
    };
  }, [editor]);

  // "Replace the key" opens the field: it takes the focus the button had
  useEffect(() => {
    if (replacing) field.current?.focus();
  }, [replacing]);

  if (!editor) return null;

  const save = (event: FormEvent) => {
    event.preventDefault();
    if (pending || typed.trim() === '') return;
    start(async () => {
      const answer = await editor.save(typed);
      if (!answer.ok) {
        setRefusal(answer);
        return;
      }
      setRefusal(null);
      setTyped('');
      setReplacing(false);
      setView(answer.value);
      toast('ok', t('lts.settings.editor.saved'));
    });
  };

  const remove = () => {
    start(async () => {
      const answer = await editor.remove();
      if (!answer.ok) {
        setRefusal(answer);
        return;
      }
      setRefusal(null);
      setView(answer.value);
    });
  };

  const showForm = mayChange && view !== null && (!view.connected || replacing);

  return (
    <Card>
      {/* what is sent and to whom stands beside the key, so it is read before a key is pasted, never under the fold */}
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,24rem)] lg:gap-8">
        <div className="min-w-0">
          <PanelHead icon="sparkles" title={t('lts.settings.editor.title')} sub={t('lts.settings.editor.body')} />

          <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2" aria-live="polite">
            {view === null ? (
              <span className="skeleton h-[26px] w-40 rounded-full" aria-hidden />
            ) : (
              <>
                <StatusPill tone={view.connected ? 'ok' : 'muted'}>{t(view.connected ? 'lts.settings.editor.on' : 'lts.settings.editor.off')}</StatusPill>
                {view.connected && view.savedAt ? <span className="text-sm text-ink-600">{t('lts.settings.editor.since', { when: fullDate(view.savedAt, locale) })}</span> : null}
              </>
            )}
          </div>

          {view !== null && !mayChange ? (
            <p className="mt-3 flex items-start gap-1.5 text-xs text-ink-600">
              <Icon name="lock" size={12} className="mt-[2px] shrink-0" />
              {t('lts.settings.editor.viewer')}
            </p>
          ) : null}

          {mayChange && view?.connected && !replacing ? (
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <Button size="sm" icon="key" onClick={() => setReplacing(true)}>
                {t('lts.settings.editor.replace')}
              </Button>
              <UndoButton label={t('lts.settings.editor.remove')} doneLabel={t('lts.settings.editor.removed')} icon="trash" tone="danger" disabled={pending} onCommit={remove} />
            </div>
          ) : null}

          {showForm ? (
            <form onSubmit={save} className="mt-4 flex flex-col gap-2">
              <label htmlFor={fieldId} className="eyebrow">
                {t('lts.settings.editor.key')}
              </label>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={field}
                  id={fieldId}
                  name="writer-key"
                  type="password"
                  dir="ltr"
                  autoComplete="off"
                  spellCheck={false}
                  value={typed}
                  onChange={(event) => setTyped(event.target.value)}
                  aria-describedby={hintId}
                  className={`${inputClass} min-w-[min(100%,16rem)] flex-1 font-mono`}
                />
                {/* `aria-disabled` while it works: a button that disables itself under the finger drops focus to the page */}
                <Button type="submit" variant="solid" icon="key" aria-disabled={pending || typed.trim() === '' || undefined}>
                  {t(pending ? 'lts.settings.editor.trying' : 'lts.settings.editor.save')}
                </Button>
                {replacing ? (
                  <Button
                    variant="ghost"
                    onClick={() => {
                      setReplacing(false);
                      setTyped('');
                      setRefusal(null);
                    }}
                  >
                    {t('lts.settings.editor.cancel')}
                  </Button>
                ) : null}
              </div>
              <p id={hintId} className="text-xs text-ink-600">
                {t('lts.settings.editor.keyHint')}
              </p>
            </form>
          ) : null}

          {refusal ? (
            <div className="mt-3">
              <Refusal failure={refusal} />
            </div>
          ) : null}
        </div>

        <WhatIsSent id={sentId} />
      </div>
    </Card>
  );
}

/** The three plain lines of what turning the writer on sends, and to whom, each beside its mark. */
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
