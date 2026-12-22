'use client';

import { useState, type FormEvent } from 'react';

import type { ActionResult, ActionState } from '@/lib/action-result';
import { useWork } from '@/lib/use-work';
import { useWorkspace } from '@/lib/workspace/provider';

/**
 * A window's form that waits while a customer's engine is tried: what the server answered, whether it still tries,
 * and the form's `onSubmit`.
 *
 * It is not the form's `action`: React runs that as a transition and shows no other one, a change of page included,
 * until it has ended, so an engine that said nothing held the whole dashboard (ISSUES `W-273`); and it empties the
 * form after a refusal (`lib/keep-typed.ts`). On a success the page reads its connections again and the window closes,
 * unless the person closed it while the engine was tried: another may be open by then, and this answer is not about it.
 */
export function useEngineForm(
  ask: (typed: FormData) => Promise<ActionResult>,
  { onAnswer, onClose }: { onAnswer: (answer: ActionResult) => void; onClose: () => void },
): { answer: ActionState; trying: boolean; submit: (event: FormEvent<HTMLFormElement>) => void } {
  const { retry } = useWorkspace();
  const [answer, setAnswer] = useState<ActionState>(null);
  const [trying, start] = useWork();

  const submit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const form = event.currentTarget;
    const typed = new FormData(form);
    start(async () => {
      const said = await ask(typed);
      setAnswer(said);
      onAnswer(said);
      if (!said.ok) return;
      retry();
      if (form.isConnected) onClose();
    });
  };
  return { answer, trying, submit };
}
