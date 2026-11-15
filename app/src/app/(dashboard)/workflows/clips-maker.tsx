'use client';

import { useEffect, useId, useRef, useState, useTransition, type FormEvent } from 'react';

import type { Failure } from '@/lib/action-result';
import { cn } from '@/lib/cn';
import { can } from '@/lib/org/types';
import { useRole } from '@/lib/org/role-context';
import { useT } from '@/lib/prefs';
import { MAX_LINK_LENGTH, youtubeVideoId } from '@/lib/templates/content-repost/link';
import { CLIPS_QUALITIES, DEFAULT_CLIPS_QUALITY, type ClipsQuality } from '@/lib/templates/content-repost/quality';
import { useWorkspace } from '@/lib/workspace/provider';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { inputClass } from '@/components/ui/Modal';

import { startClips } from './clips-actions';
import { curedBySetUp } from './clips-model';
import { Refusal, SetUpControl } from './clips-set-up';

/**
 * ── One video, by its link ───────────────────────────────────────────────────
 *
 * The form that starts a clips run (`startClips`), for a role that manages
 * workflows; and, where clips are not set up on the connection, what the
 * server would say and the one control that sets them up (`SetUpControl`). It
 * sits inside a `ClipsTarget`, which names the connection it acts on.
 */

/** Not set up, or set up and since changed: what the server would say, and the one control that sets it up. */
export function ClipsSetUp({ again, onSetUp }: { again: boolean; onSetUp: () => void }) {
  const t = useT();
  return (
    <div className="flex flex-col items-start gap-2">
      {/* an install that is no longer active says what the server says when it is asked to make clips through one */}
      <p className="text-body text-ink-600">{again ? t('clips.err.notSetUp') : t('clips.setUp.needed')}</p>
      <SetUpControl again={again} onSetUp={onSetUp} />
    </div>
  );
}

/**
 * The link field, which picture to take, and "Make clips". The link is checked as it is typed, by the same rule
 * the server and the media service use, and the button waits for a video's link; the server checks it again.
 *
 * The button is disabled with `aria-disabled`, never `disabled`: a disabled `Button` fades to 45% and its words
 * with it, and a button that disables itself under the finger drops focus to the page. Until the link is a
 * video's it is the quiet capsule and does nothing; then it is the one filled control.
 *
 * When the engine no longer takes this connection's run key, the install is still active and the server says to
 * set clips up again: the control that does it is offered right under that answer (`SetUpControl`).
 */
export function ClipsMaker({ installId, focusLink, onStarted }: { installId: string; focusLink: boolean; onStarted: (runId: string) => void }) {
  const t = useT();
  const mayMake = can(useRole(), 'workflows.manage');
  const { toast, retry } = useWorkspace();
  const [link, setLink] = useState('');
  const [quality, setQuality] = useState<ClipsQuality>(DEFAULT_CLIPS_QUALITY);
  const [refusal, setRefusal] = useState<Failure | null>(null);
  const [pending, start] = useTransition();
  const field = useRef<HTMLInputElement | null>(null);
  const fieldId = useId();
  const hintId = useId();

  // just set up: the field the person came for takes the focus the vanished button had
  useEffect(() => {
    if (focusLink) field.current?.focus();
  }, [focusLink]);

  if (!mayMake) {
    return (
      <p className="flex items-start gap-1.5 text-xs text-ink-600">
        <Icon name="lock" size={12} className="mt-[2px] shrink-0" />
        {t('clips.readOnly')}
      </p>
    );
  }

  // read as pasted: `youtubeVideoId` takes off the spaces the media service takes off, and no others
  const isVideo = youtubeVideoId(link) !== null;
  const wrong = link.trim() !== '' && !isVideo;

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (pending || !isVideo) return;
    start(async () => {
      const res = await startClips(installId, link, quality);
      if (!res.ok) {
        setRefusal(res);
        return;
      }
      setRefusal(null);
      // ready for the next link: the field takes the focus, emptied
      field.current?.focus();
      setLink('');
      onStarted(res.value.runId);
      toast('ok', t('clips.started'));
      retry();
    });
  };

  // set up again: the answer and its control go, and the field takes the focus for the try that follows
  const setUpAgain = () => {
    setRefusal(null);
    field.current?.focus();
  };

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-2">
      <label htmlFor={fieldId} className="eyebrow">
        {t('clips.link.label')}
      </label>
      <div className="flex flex-col gap-2 sm:flex-row">
        <input
          ref={field}
          id={fieldId}
          value={link}
          onChange={(event) => setLink(event.target.value)}
          // text, not url: a link pasted without its https:// is still a video's link
          type="text"
          inputMode="url"
          dir="ltr"
          autoComplete="off"
          spellCheck={false}
          maxLength={MAX_LINK_LENGTH}
          placeholder="https://www.youtube.com/watch?v=…"
          aria-invalid={wrong || undefined}
          aria-describedby={hintId}
          className={cn(inputClass, 'min-w-0 flex-1')}
        />
        <Button
          type="submit"
          variant={isVideo ? 'solid' : 'outline'}
          icon="scissors"
          aria-disabled={!isVideo || pending || undefined}
          className="shrink-0 aria-disabled:cursor-not-allowed"
        >
          {pending ? t('clips.making') : t('clips.make')}
        </Button>
      </div>
      <p id={hintId} className={cn('text-xs', wrong ? 'text-critical-ink' : 'text-ink-600')}>
        {wrong ? t('clips.link.invalid') : t('clips.link.hint')}
      </p>
      <PictureChoice value={quality} onChange={setQuality} />
      {refusal ? <Refusal failure={refusal} /> : null}
      {curedBySetUp(refusal) ? <SetUpControl again onSetUp={setUpAgain} /> : null}
    </form>
  );
}

/**
 * Which picture the run takes from the video: the sharpest it has, or a smaller one for a shorter wait. Native
 * radios, as the engine choice is: the arrow keys, the focus and the group's name come from the platform. The
 * line under them says what the chosen one costs and gives.
 */
function PictureChoice({ value, onChange }: { value: ClipsQuality; onChange: (next: ClipsQuality) => void }) {
  const t = useT();
  const name = useId();
  const hintId = useId();
  return (
    <fieldset aria-describedby={hintId} className="mt-1 min-w-0">
      <legend className="eyebrow mb-2">{t('clips.quality.label')}</legend>
      <div className="flex flex-wrap gap-1.5">
        {CLIPS_QUALITIES.map((quality) => (
          <label
            key={quality}
            className={cn(
              'inline-flex h-[30px] cursor-pointer items-center rounded-full border px-3 text-sm font-medium transition-colors duration-150 ease-brand has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-brand-500/40',
              value === quality ? 'border-brand-500 bg-white text-ink-900' : 'border-ink-200 bg-white/70 text-ink-600 hover:text-ink-900',
            )}
          >
            <input type="radio" name={name} value={quality} checked={value === quality} onChange={() => onChange(quality)} className="sr-only" />
            {t(`clips.quality.${quality}`)}
          </label>
        ))}
      </div>
      <p id={hintId} className="mt-2 text-xs text-ink-600">
        {t(`clips.quality.hint.${value}`)}
      </p>
    </fieldset>
  );
}
