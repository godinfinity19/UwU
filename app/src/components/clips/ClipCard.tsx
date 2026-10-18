'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';

import { deleteClip, saveClipMetadata, updateClipStatus } from '@/app/(dashboard)/pipeline/actions';

import { ANALYTICS_CAPABILITY, capability } from '@/lib/capability';
import { cn } from '@/lib/cn';
import { since, span } from '@/lib/format';
import { usePrefs, useLabels, useT } from '@/lib/prefs';
import { platformBg } from '@/lib/series';
import { useStudio } from '@/lib/studio/provider';
import { type Clip, type ClipStatus, type SourceVideo } from '@/lib/types';
import { deleteCopyFor } from '@/components/ui/Confirm';
import { Button } from '@/components/ui/Button';
import { areaClass, fieldClass, FormRow } from '@/components/ui/Form';
import { Icon } from '@/components/ui/Icon';
import { Modal } from '@/components/ui/Modal';
import { StatusPill, Tag } from '@/components/ui/Pill';
import { VerticalPreview } from '@/components/ui/VerticalPreview';

/**
 * One clip, with the action set its status actually permits.
 *
 * The buttons are derived from the state machine, not from a prop. A card that
 * offers "Publish" on a draft is a card that will be clicked, refused, and
 * distrusted — so the affordance simply is not drawn until the transition is
 * legal. This is the visual half of the guarded gate.
 *
 * Every button here reaches a Server Action. Two of them — the status moves and
 * the delete — return `void`, so the card cannot claim an outcome: it awaits
 * them and re-reads the server through `router.refresh()`. The status pill
 * changing (or not changing) IS the report. A toast saying "approved" over a row
 * that never moved is the failure mode this shape removes.
 */

const STATUS: Record<ClipStatus, { label: string; tone: 'neutral' | 'ok' | 'warn' | 'bad' | 'info' | 'muted' }> = {
  draft: { label: 'Draft', tone: 'neutral' },
  approved: { label: 'Approved', tone: 'info' },
  scheduled: { label: 'Scheduled', tone: 'warn' },
  published: { label: 'Published', tone: 'ok' },
  failed: { label: 'Failed', tone: 'bad' },
  rejected: { label: 'Rejected', tone: 'muted' },
};

/** the three review transitions the dashboard is allowed to perform */
type StatusAction = 'approve' | 'reject' | 'reset';

export function ClipCard({
  clip,
  source,
  compactMode = false,
}: {
  clip: Clip;
  source?: SourceVideo | undefined;
  compactMode?: boolean;
}) {
  const { view, openOverlay } = useStudio();
  const L = useLabels();
  const t = useT();
  const { locale } = usePrefs();
  const router = useRouter();

  const [moving, setMoving] = useState(false);
  const [editing, setEditing] = useState(false);

  const posts = view.data.posts.filter((p) => p.clipId === clip.id);
  /**
   * A draft that cannot publish until a person approves it. Read from the same
   * settings row `evaluatePublishGuard` and `publishClipToTargets` read, so the
   * badge cannot say "waiting on you" while publishing would actually have
   * succeeded — or stay silent while it would have been refused.
   */
  const needsReview = clip.status === 'draft' && !view.data.settings.allowPublishWithoutReview;

  const publishedOn = posts.filter((p) => p.status === 'published');
  const failedOn = posts.filter((p) => p.status === 'failed');
  const status = STATUS[clip.status];
  const held = clip.publishingSince !== null;
  const onTikTok = publishedOn.some((p) => p.platform === 'tiktok');

  const move = async (action: StatusAction): Promise<void> => {
    if (moving) return;
    setMoving(true);
    const form = new FormData();
    form.set('id', clip.id);
    form.set('action', action);
    await updateClipStatus(form);
    setMoving(false);
    router.refresh();
  };

  const confirmDelete = (): void => {
    const platform = publishedOn[0]?.platform;
    const copy = platform ? deleteCopyFor(platform) : null;
    openOverlay({
      kind: 'confirm',
      title: t('clip.deleteTitle'),
      body: copy ? t(copy.bodyKey, copy.params) : t('clip.deleteFallback'),
      confirmLabel: copy ? t(copy.labelKey, copy.params) : t('action.delete'),
      tone: 'danger',
      /* Real: removes the row, the stored media and — where the platform
         supports it — the post itself. The copy above already told the reader
         which of those three will happen for this clip's platform. */
      onConfirm: async () => {
        const form = new FormData();
        form.set('id', clip.id);
        await deleteClip(form);
        router.refresh();
      },
    });
  };

  return (
    <article
      className={cn(
        'flex flex-col overflow-hidden rounded-card border bg-white transition-[border-color,box-shadow] duration-240 ease-brand hover:border-ink-200 hover:shadow-hair',
        held ? 'border-warning-line' : 'border-ink-150',
      )}
    >
      <div className="flex gap-3 p-3">
        <div className="w-[86px] shrink-0">
          <VerticalPreview clip={clip} source={source} size="sm" />
        </div>

        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <div className="flex flex-wrap items-start gap-2">
            <StatusPill tone={status.tone}>{status.label}</StatusPill>

            {/* "Needs review" is a claim about what is BLOCKING, not a restatement
                of the status — so it appears only while the review policy is
                actually on. With `allowPublishWithoutReview` a draft can publish,
                and badging it as waiting on the owner would be false. The policy
                lives on /content/settings and the badge links there, so the reader
                can see why it is there and turn it off in one move. */}
            {needsReview ? (
              <Link href="/content/settings" className="outline-offset-2">
                <StatusPill tone="warn" icon="eye">
                  Needs review
                </StatusPill>
              </Link>
            ) : null}

            {held ? (
              <StatusPill tone="warn" icon="spinner">
                Publishing…
              </StatusPill>
            ) : null}
            <span className="ms-auto flex items-center gap-[5px] font-mono text-mono-lg text-ink-700 tabular-nums">
              <Icon name="trending-up" size={12} className={clip.viralityScore >= 85 ? 'text-brand-600' : 'text-ink-400'} />
              {clip.viralityScore}
            </span>
          </div>

          <p className="line-clamp-2 text-card font-semibold leading-snug">{clip.caption}</p>

          <p className="ltr-num font-mono text-mono-lg text-ink-500 tabular-nums">{span(clip.startSec, clip.endSec)}</p>

          {!compactMode ? (
            <div className="flex flex-wrap gap-1">
              {clip.hashtags.map((h) => (
                <span
                  key={h}
                  className="bidi-isolate rounded-sm border border-ink-150 bg-ink-50 px-[6px] py-px font-mono text-mono-sm text-ink-500"
                >
                  #{h}
                </span>
              ))}
            </div>
          ) : null}

          <div className="flex flex-wrap items-center gap-2 pt-1">
            {!clip.hasCaptions ? <Tag className="border-warning-line text-warning-ink">No captions</Tag> : null}
            {!clip.hasThumbnail ? <Tag>No thumbnail</Tag> : null}
            <span className="ms-auto text-xs text-ink-500">{since(clip.createdAt, locale)}</span>
          </div>
        </div>
      </div>

      {/* where it landed — a platform icon only ever means a real published row */}
      {publishedOn.length > 0 || failedOn.length > 0 ? (
        <div className="flex flex-wrap items-center gap-2 border-t border-ink-150 bg-ink-50/60 px-3 py-2">
          <span className="eyebrow">Published on</span>
          {publishedOn.map((p) => (
            <span
              key={p.id}
              title={`${L.platform(p.platform)} · ${p.externalPostId ?? ''}`}
              className="flex items-center gap-[5px] rounded-sm border border-ink-150 bg-white px-[6px] py-[2px] text-xs text-ink-700"
            >
              <span aria-hidden className={cn('h-[7px] w-[7px] rounded-full', platformBg(p.platform))} />
              {L.platform(p.platform)}
              {capability(ANALYTICS_CAPABILITY[p.platform]).state === 'planned' ? (
                <Icon name="minus" size={9} className="text-ink-400" />
              ) : null}
            </span>
          ))}
          {failedOn.map((p) => (
            <span
              key={p.id}
              title={p.error ?? ''}
              className="flex items-center gap-[5px] rounded-sm border border-critical-line bg-critical-wash px-[6px] py-[2px] text-xs text-critical-ink"
            >
              <Icon name="alert" size={10} />
              {L.platform(p.platform)} failed
            </span>
          ))}
        </div>
      ) : null}

      {/**
       * A delivered TikTok upload lands in the mobile app's Inbox as a system
       * notification and NEVER appears under Profile → Drafts. Naming the exact
       * path is not decoration: the owner searched Drafts, found nothing, and
       * concluded the upload had failed.
       */}
      {onTikTok && !compactMode ? (
        <p className="flex items-start gap-2 border-t border-ink-150 bg-ink-50/60 px-3 py-2 text-xs leading-relaxed text-ink-600">
          <Icon name="info" size={13} className="mt-[2px] shrink-0 text-success-ink" />
          <span>
            Delivered to TikTok — it will not appear in <strong className="font-semibold">Drafts</strong>. Open the mobile app →{' '}
            <strong className="font-semibold ltr">Inbox</strong> →{' '}
            <strong className="font-semibold ltr">System notifications</strong> → “TikTok Platform” and finish publishing
            from there.
          </span>
        </p>
      ) : null}

      {/* the action set — derived from the machine, never from a prop */}
      <footer className="flex flex-wrap items-center gap-2 border-t border-ink-150 px-3 py-[10px]">
        {clip.status === 'draft' ? (
          <>
            {/* With review turned off a draft is publishable, so the affordance
                appears — the guard would allow the click. While review is on it
                stays absent: a button that will be refused is worse than no
                button, which is the rule this whole footer is built on. */}
            {!needsReview ? (
              <Button size="sm" variant="solid" icon="upload" onClick={() => openOverlay({ kind: 'publish', clip })}>
                Publish
              </Button>
            ) : null}
            <Button
              size="sm"
              variant={needsReview ? 'solid' : 'outline'}
              icon="check"
              disabled={moving}
              onClick={() => void move('approve')}
            >
              Approve
            </Button>
            <Button size="sm" variant="outline" icon="x-circle" disabled={moving} onClick={() => void move('reject')}>
              Reject
            </Button>
            <Button size="sm" variant="ghost" icon="edit" onClick={() => setEditing(true)}>
              Edit
            </Button>
          </>
        ) : null}

        {clip.status === 'approved' ? (
          <>
            <Button size="sm" variant="solid" icon="upload" onClick={() => openOverlay({ kind: 'publish', clip })}>
              Publish
            </Button>
            <Button size="sm" variant="ghost" icon="history" disabled={moving} onClick={() => void move('reset')}>
              Return to draft
            </Button>
          </>
        ) : null}

        {/* Unscheduling is the same write as a reset — the clip returns to the
            review queue and the run that would have published it finds nothing
            approved to claim. */}
        {clip.status === 'scheduled' ? (
          <Button size="sm" variant="outline" icon="close" disabled={moving} onClick={() => void move('reset')}>
            Unschedule
          </Button>
        ) : null}

        {clip.status === 'rejected' || clip.status === 'failed' ? (
          <Button size="sm" variant="ghost" icon="history" disabled={moving} onClick={() => void move('reset')}>
            Return to draft
          </Button>
        ) : null}

        <Button size="sm" variant="ghost" icon="trash" className="ms-auto text-ink-500" onClick={confirmDelete}>
          Delete
        </Button>
      </footer>

      {editing ? <EditDialog clip={clip} onClose={() => setEditing(false)} /> : null}
    </article>
  );
}

/**
 * The clip's own title, caption and hashtags.
 *
 * These are the values the publish sheet seeds every platform from, which is why
 * editing them here is worth a dialog: fixing a caption once beats fixing it five
 * times at publish time. Per-platform overrides still happen in the sheet.
 *
 * Mounted only while open, so each opening seeds from the current row rather than
 * from whatever the last edit left in state.
 */
function EditDialog({ clip, onClose }: { clip: Clip; onClose: () => void }): React.ReactElement {
  const { toast } = useStudio();
  const router = useRouter();

  const [title, setTitle] = useState(clip.title);
  const [caption, setCaption] = useState(clip.caption);
  const [hashtags, setHashtags] = useState(clip.hashtags.map((h) => `#${h}`).join(' '));
  const [busy, setBusy] = useState(false);

  const submit = async (): Promise<void> => {
    if (busy) return;
    setBusy(true);
    const form = new FormData();
    form.set('id', clip.id);
    form.set('title', title);
    form.set('caption', caption);
    form.set('hashtags', hashtags);
    const res = await saveClipMetadata(null, form);
    setBusy(false);
    /* The server's own words, success or failure — a fixed string here would be a
       claim, and the validation refusals it hides are exactly what the owner
       needs to read. */
    toast(res?.ok ? 'ok' : 'bad', res?.message ?? 'Could not save changes.');
    if (!res?.ok) return;
    onClose();
    router.refresh();
  };

  return (
    <Modal
      open
      onClose={onClose}
      title="Edit clip"
      sub="These default values prefill the publish sheet across every platform"
      width={520}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="solid" icon="check" disabled={busy} onClick={() => void submit()}>
            {busy ? 'Saving…' : 'Save'}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-5">
        <FormRow label="Title" htmlFor={`clip-title-${clip.id}`}>
          <input
            id={`clip-title-${clip.id}`}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className={fieldClass}
          />
        </FormRow>

        <FormRow label="Caption" htmlFor={`clip-caption-${clip.id}`}>
          <textarea
            id={`clip-caption-${clip.id}`}
            rows={4}
            value={caption}
            onChange={(e) => setCaption(e.target.value)}
            className={cn(areaClass, 'bidi-isolate')}
          />
        </FormRow>

        <FormRow
          label="Hashtags"
          hint="Separate with spaces or commas — # is optional."
          htmlFor={`clip-tags-${clip.id}`}
        >
          <input
            id={`clip-tags-${clip.id}`}
            value={hashtags}
            onChange={(e) => setHashtags(e.target.value)}
            className={cn(fieldClass, 'ltr-num bidi-isolate')}
          />
        </FormRow>
      </div>
    </Modal>
  );
}
