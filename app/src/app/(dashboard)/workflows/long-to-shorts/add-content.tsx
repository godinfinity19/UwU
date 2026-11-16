'use client';

import { useEffect, useId, useState, type FormEvent, type RefObject } from 'react';

import { cn } from '@/lib/cn';
import { ENGINE_REGISTRY } from '@/lib/engines/registry';
import type { MessageKey } from '@/lib/messages';
import { useRole } from '@/lib/org/role-context';
import { can } from '@/lib/org/types';
import { useT } from '@/lib/prefs';
import { MAX_LINK_LENGTH, youtubeVideoId } from '@/lib/templates/content-repost/link';
import { useWorkspace } from '@/lib/workspace/provider';
import type { EngineConnection } from '@/lib/workspace/types';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Icon, type IconName } from '@/components/ui/Icon';
import { inputClass } from '@/components/ui/Modal';
import { TemplateSoonBadge } from '@/components/ui/SoonBadge';
import { Empty } from '@/components/ui/States';

import { clipsInstallOf, isSetUp } from '../clips-model';
import { ClipsSetUp, ClipsTarget } from '../clips-set-up';

/**
 * ── Add content (ADR-114 #3 and #4, the owner's Miro board, frame 14) ───────
 *
 * The board's three bands, in its order: full automation, drawn in its place
 * and locked; one video by its link, which is what works today and holds the
 * page's one filled control; and how a video goes, with the way to the tour.
 */

/** What a video was asked to be processed with: the install it goes through and the connection that holds it. */
export type ProcessRequest = { readonly installId: string; readonly connectionId: string; readonly label: string; readonly link: string };

const AUTO_FEATURES = [
  { icon: 'download', words: 'lts.auto.f.import' },
  { icon: 'scissors', words: 'lts.auto.f.process' },
  { icon: 'globe', words: 'lts.auto.f.language' },
  { icon: 'calendar', words: 'lts.auto.f.publish' },
  { icon: 'gauge', words: 'lts.auto.f.insights' },
] as const satisfies readonly { icon: IconName; words: MessageKey }[];

const HOW_STEPS = [
  { title: 'lts.how.1', body: 'lts.how.1.body' },
  { title: 'lts.how.2', body: 'lts.how.2.body' },
  { title: 'lts.how.3', body: 'lts.how.3.body' },
] as const satisfies readonly { title: MessageKey; body: MessageKey }[];

/** Where the tour finds the parts of this tab it speaks of. */
export const TOUR_PARTS = { link: 'lts-link', go: 'lts-go', publish: 'lts-how-3' } as const;

export function AddContent({
  connections,
  linkField,
  onProcess,
  onTour,
}: {
  connections: readonly EngineConnection[];
  /** the link field, so the page can hand it back to the person after a run starts */
  linkField: RefObject<HTMLInputElement | null>;
  onProcess: (request: ProcessRequest) => void;
  onTour: () => void;
}) {
  return (
    <div className="flex flex-col gap-5">
      <FullAutomation />
      <OneVideo connections={connections} linkField={linkField} onProcess={onProcess} />
      <HowItWorks onTour={onTour} />
    </div>
  );
}

/**
 * Full automation, in its place and locked: what it will do, and the two controls it will have, drawn as they
 * will stand and offered to nobody. Nothing here takes the focus or a click: it is a picture with its words.
 * On a phone only its name and its sentence are kept, so the link field under it, the one thing that works,
 * is not a screen away.
 */
function FullAutomation() {
  const t = useT();
  const titleId = useId();
  return (
    <Card>
      <div role="group" aria-labelledby={titleId} aria-disabled="true" className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,300px)]">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 id={titleId} className="text-card font-semibold text-ink-900">
              {t('lts.auto.title')}
            </h2>
            <TemplateSoonBadge id="content-repost" />
          </div>
          <p className="mt-1 max-w-prose text-body text-ink-700">{t('lts.auto.body')}</p>
          <ul aria-label={t('lts.auto.features')} className="mt-4 hidden grid-cols-2 gap-x-4 gap-y-3 sm:grid sm:grid-cols-3 xl:grid-cols-5">
            {AUTO_FEATURES.map((feature) => (
              <li key={feature.words} className="flex items-start gap-2 text-xs leading-snug text-ink-700">
                <span aria-hidden className="grid h-8 w-8 shrink-0 place-items-center rounded-in border border-ink-150 bg-white/70 text-ink-600">
                  <Icon name={feature.icon} size={15} />
                </span>
                <span className="min-w-0 self-center">{t(feature.words)}</span>
              </li>
            ))}
          </ul>
        </div>
        <div className="glass-tile hidden flex-col gap-3 rounded-in p-4 sm:flex">
          <div className="flex items-center justify-between gap-3">
            <span className="text-body font-medium text-ink-700">{t('lts.auto.enable')}</span>
            {/* a switch as it will stand, off: drawn, never a control */}
            <span aria-hidden className="relative h-[22px] w-[38px] shrink-0 rounded-full border border-ink-200 bg-ink-100">
              <span className="absolute start-[2px] top-[2px] h-4 w-4 rounded-full bg-white shadow-hair" />
            </span>
          </div>
          <div>
            <span className="eyebrow mb-1.5 block">{t('lts.auto.channel')}</span>
            <span className="flex h-[38px] items-center justify-between gap-2 rounded-in border border-dashed border-ink-300 bg-white/50 px-3 text-body text-ink-600">
              <span className="min-w-0 truncate">{t('lts.auto.channel.pick')}</span>
              <Icon name="chevron-down" size={14} className="shrink-0" />
            </span>
          </div>
          <p className="flex items-start gap-1.5 text-xs text-ink-600">
            <Icon name="info" size={12} className="mt-[2px] shrink-0" />
            {t('lts.auto.note')}
          </p>
        </div>
      </div>
    </Card>
  );
}

/**
 * One video, by its link, on one of the connections clips can be made on: the engine is chosen first when there
 * are several. Set up, it is the link field and "Process video"; otherwise what the server would say and the
 * control that sets it up.
 */
function OneVideo({
  connections,
  linkField,
  onProcess,
}: {
  connections: readonly EngineConnection[];
  linkField: RefObject<HTMLInputElement | null>;
  onProcess: (request: ProcessRequest) => void;
}) {
  const t = useT();
  const titleId = useId();
  const engineId = useId();
  const [chosen, setChosen] = useState<string>(connections[0]?.id ?? '');
  const [justSetUp, setJustSetUp] = useState(false);
  const connection = connections.find((c) => c.id === chosen) ?? connections[0];

  // just set up: the field the person came for takes the focus the vanished button had
  useEffect(() => {
    if (justSetUp) linkField.current?.focus();
  }, [justSetUp, linkField]);

  return (
    <Card>
      <section aria-labelledby={titleId}>
        <h2 id={titleId} className="text-card font-semibold text-ink-900">
          {t('lts.manual.title')}
        </h2>
        <p className="mt-1 max-w-prose text-body text-ink-700">{t('lts.manual.body')}</p>
        <div className="mt-4">
          {!connection ? (
            <Empty icon="server" headline={t('clips.err.notInstalled')} action={{ label: t('nav.engines'), href: '/engines' }} compact />
          ) : (
            <div className="flex flex-col gap-3">
              {connections.length > 1 ? (
                <div className="flex flex-wrap items-center gap-2">
                  <label htmlFor={engineId} className="text-xs font-medium text-ink-600">
                    {t('clips.add.engine')}
                  </label>
                  <select id={engineId} value={connection.id} onChange={(event) => setChosen(event.target.value)} className={cn(inputClass, 'h-[32px] w-auto py-0 pe-8 text-sm')}>
                    {connections.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label || ENGINE_REGISTRY[c.engine].name}
                      </option>
                    ))}
                  </select>
                </div>
              ) : null}
              <OnConnection connection={connection} linkField={linkField} onSetUp={() => setJustSetUp(true)} onProcess={onProcess} />
            </div>
          )}
        </div>
      </section>
    </Card>
  );
}

/** What one connection offers: the link form where clips are set up on it, the control that sets them up where they are not. */
function OnConnection({
  connection,
  linkField,
  onSetUp,
  onProcess,
}: {
  connection: EngineConnection;
  linkField: RefObject<HTMLInputElement | null>;
  onSetUp: () => void;
  onProcess: (request: ProcessRequest) => void;
}) {
  const { view } = useWorkspace();
  const install = clipsInstallOf(view.data.installs, connection.id);
  const label = connection.label || ENGINE_REGISTRY[connection.engine].name;
  return (
    <ClipsTarget connectionId={connection.id} label={label}>
      {isSetUp(install) ? (
        <LinkForm linkField={linkField} onProcess={(link) => onProcess({ installId: install.id, connectionId: connection.id, label, link })} />
      ) : (
        <ClipsSetUp again={install !== null} onSetUp={onSetUp} />
      )}
    </ClipsTarget>
  );
}

/**
 * The link field and "Process video". The link is checked as it is typed, by the rule the server and the media
 * service use, and the button waits for a video's link: until then it is the quiet capsule and does nothing,
 * then it is the page's one filled control. It opens the setup window; nothing starts here. The field is
 * emptied by the page once a run has started (the form is mounted afresh), never by the opening itself.
 *
 * The button is held back with `aria-disabled`, never `disabled`: a disabled `Button` fades to 45% and its words
 * with it, and a button that disables itself under the finger drops focus to the page.
 */
function LinkForm({ linkField, onProcess }: { linkField: RefObject<HTMLInputElement | null>; onProcess: (link: string) => void }) {
  const t = useT();
  const mayMake = can(useRole(), 'workflows.manage');
  const [link, setLink] = useState('');
  const fieldId = useId();
  const hintId = useId();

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
    if (!isVideo) return;
    // the link stays in the field: a window closed without a start leaves the person where they were
    onProcess(link);
  };

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-2">
      <label htmlFor={fieldId} className="eyebrow">
        {t('clips.link.label')}
      </label>
      <div className="flex flex-col gap-2 sm:flex-row">
        <input
          ref={linkField}
          id={fieldId}
          data-tour={TOUR_PARTS.link}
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
          data-tour={TOUR_PARTS.go}
          variant={isVideo ? 'solid' : 'outline'}
          icon="scissors"
          iconAfter="arrow-right"
          aria-disabled={!isVideo || undefined}
          className="shrink-0 aria-disabled:cursor-not-allowed"
        >
          {t('lts.manual.go')}
        </Button>
      </div>
      <p id={hintId} className={cn('text-xs', wrong ? 'text-critical-ink' : 'text-ink-600')}>
        {wrong ? t('clips.link.invalid') : t('clips.link.hint')}
      </p>
    </form>
  );
}

/** How a video goes, in the board's three steps, and the way to the tour that shows it on the page itself. */
function HowItWorks({ onTour }: { onTour: () => void }) {
  const t = useT();
  const titleId = useId();
  return (
    <section aria-labelledby={titleId} className="surface-card flex flex-wrap items-center gap-x-6 gap-y-4 rounded-card p-5 shadow-hair">
      <h2 id={titleId} className="text-card font-semibold text-ink-900">
        {t('clips.how.title')}
      </h2>
      <ol className="flex min-w-[min(100%,20rem)] flex-1 flex-col gap-3 sm:flex-row sm:items-center sm:gap-2">
        {HOW_STEPS.map((step, i) => (
          <li key={step.title} className="flex flex-1 items-center gap-2">
            <div data-tour={i === HOW_STEPS.length - 1 ? TOUR_PARTS.publish : undefined} className="flex min-w-0 items-center gap-2.5 rounded-in">
              <span aria-hidden className="tnum grid h-7 w-7 shrink-0 place-items-center rounded-full border border-ink-200 bg-white/70 text-xs font-semibold text-ink-700">
                {i + 1}
              </span>
              <span className="min-w-0">
                <span className="block text-body font-semibold text-ink-900">{t(step.title)}</span>
                <span className="block text-xs text-ink-600">{t(step.body)}</span>
              </span>
            </div>
            {i < HOW_STEPS.length - 1 ? <Icon name="arrow-right" size={14} className="ms-auto hidden shrink-0 text-ink-400 sm:block rtl:rotate-180" /> : null}
          </li>
        ))}
      </ol>
      <Button size="sm" icon="sparkles" onClick={onTour}>
        {t('lts.how.tour')}
      </Button>
    </section>
  );
}
