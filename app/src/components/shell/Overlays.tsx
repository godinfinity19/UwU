'use client';

import { AnimatePresence, motion } from 'framer-motion';
import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';

import { disconnectPlatform } from '@/app/(dashboard)/connections/platform-actions';
import { publishClipToTargets, startClipJob } from '@/app/(dashboard)/pipeline/actions';

import { ANALYTICS_CAPABILITY, capability } from '@/lib/capability';
import { cn } from '@/lib/cn';
import { evaluatePublishGuard, type GuardVerdict } from '@/lib/studio/derive';
import { clock, span } from '@/lib/format';
import { T } from '@/lib/motion';
import { nowInstant } from '@/lib/now';
import type { MessageKey } from '@/lib/messages';
import { usePrefs, useLabels, useT } from '@/lib/prefs';
import { platformBg } from '@/lib/series';
import { useStudio } from '@/lib/studio/provider';
import type { TikTokOptions } from '@/lib/publishing/tiktok-options';
import { PLATFORMS, type Platform } from '@/lib/types';
import { TikTokOptionsPanel } from '@/components/publish/TikTokOptions';
import { GuardRefusal } from '@/components/ui/GuardRefusal';
import { Button, ButtonLink } from '@/components/ui/Button';
import { CapabilityNote } from '@/components/ui/Capability';
import { ConfirmDialog } from '@/components/ui/Confirm';
import { Drawer, DrawerSection } from '@/components/ui/Drawer';
import { areaClass, fieldClass, FormRow, Toggle } from '@/components/ui/Form';
import { Icon } from '@/components/ui/Icon';
import { Modal, Field, inputClass } from '@/components/ui/Modal';
import { StatusPill } from '@/components/ui/Pill';
import { Segmented } from '@/components/ui/Segmented';
import { VerticalPreview } from '@/components/ui/VerticalPreview';
import { useMascot } from '@/components/uwu/useMascot';

/** every overlay in the product, mounted once beside the shell */
export function Overlays() {
  const { overlay, closeOverlay } = useStudio();

  return (
    <>
      <PublishSheet />
      <PlatformDrawer />
      <AppConfigDrawer />
      <ManualUrlDialog />
      {overlay.kind === 'confirm' ? (
        <ConfirmDialog
          open
          onClose={closeOverlay}
          onConfirm={overlay.onConfirm}
          title={overlay.title}
          body={overlay.body}
          confirmLabel={overlay.confirmLabel}
          tone={overlay.tone}
        />
      ) : null}
    </>
  );
}

/* ═════════════════════════════════════════════════════════════════════════════
   THE PUBLISH SHEET — the most consequential dialog in the product
   ═══════════════════════════════════════════════════════════════════════════ */

type PerPlatform = { on: boolean; title: string; hashtags: string };

/**
 * Five platforms, five different sets of rules, one action.
 *
 * The design problem: publishing is a fan-out, but the owner thinks in one
 * gesture. So the sheet keeps the single gesture and makes each platform's
 * divergence visible *only where it diverges* — a per-platform title exists
 * because YouTube wants a description and TikTok wants a caption, and both are
 * pre-filled from the clip so the common case stays one click.
 *
 * Every row runs through `evaluatePublishGuard` before it can be enabled. A row
 * the guard refuses is not hidden and not silently skipped — it states which
 * rule refused and links to it. Silently dropping a platform from a fan-out is
 * how someone discovers a week later that half their posts never went out.
 */
function PublishSheet() {
  const { overlay, closeOverlay, view, toast } = useStudio();
  const { locale } = usePrefs();
  const L = useLabels();
  const open = overlay.kind === 'publish';
  const clip = open ? overlay.clip : null;

  const router = useRouter();
  const mascot = useMascot();
  const [when, setWhen] = useState<'now' | 'later'>('now');
  const [at, setAt] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [state, setState] = useState<Record<Platform, PerPlatform>>(() => blank());

  /* TikTok's per-post choices live beside the row state rather than inside it,
     because no other platform has them and widening `PerPlatform` with four
     TikTok-only fields would put them on YouTube and Facebook too. `null` until
     the panel has read the creator's account. */
  const [tiktok, setTiktok] = useState<TikTokOptions | null>(null);
  const [tiktokReady, setTiktokReady] = useState(false);

  function blank(): Record<Platform, PerPlatform> {
    return Object.fromEntries(PLATFORMS.map((p) => [p, { on: false, title: '', hashtags: '' }])) as Record<
      Platform,
      PerPlatform
    >;
  }

  /* Verdicts are computed per platform, from the same function the server path
     uses. There is no second copy of "can this publish" anywhere in the UI. */
  const verdicts = useMemo<Record<Platform, GuardVerdict>>(() => {
    const out = {} as Record<Platform, GuardVerdict>;
    for (const platform of PLATFORMS) {
      out[platform] = evaluatePublishGuard({
        platform,
        connections: view.data.connections,
        settings: view.data.settings,
        publishedToday: view.todayCount,
        clipStatus: clip?.status ?? 'draft',
      });
    }
    return out;
  }, [view.data.connections, view.data.settings, view.todayCount, clip?.status]);

  /* Default the switches from the connections, once per clip. Defaulting from
     `settings.defaultPlatforms` would be the obvious move and would be a lie —
     that setting is written and never read (see the capability registry), so
     the sheet defaults from what can actually publish. */
  const [seeded, setSeeded] = useState<string | null>(null);
  if (open && clip && seeded !== clip.id) {
    const next = blank();
    for (const platform of PLATFORMS) {
      const row = next[platform];
      row.on = verdicts[platform].allowed;
      row.title = clip.caption;
      row.hashtags = clip.hashtags.map((h) => `#${h}`).join(' ');
    }
    setState(next);
    setSeeded(clip.id);
    setWhen('now');
  }

  if (!clip) return null;

  /**
   * A platform counts as chosen only if the guard still allows it *now*.
   *
   * `state[p].on` is seeded once per clip id and then survives a close, so a
   * connection that expires between two openings of the same clip leaves its
   * toggle switched on. The row correctly swaps to a "blocked" pill, but the
   * count did not: the footer offered to publish to five platforms, the
   * confirmation listed the dead one by name, and the toast reported five posts
   * on their way. Re-checking the verdict here means the number, the list and
   * the claim cannot disagree with the guard.
   */
  const chosen = PLATFORMS.filter((p) => state[p].on && verdicts[p].allowed);
  const blocked = PLATFORMS.filter((p) => !verdicts[p].allowed);
  const needsConfirm =
    verdicts[chosen[0] ?? 'youtube']?.allowed && (verdicts[chosen[0] ?? 'youtube'] as { requiresConfirmation: boolean }).requiresConfirmation;

  /**
   * The real fan-out.
   *
   * The design source ended here with `toast('ok', '3 posts on their way')` and
   * published nothing — a claim with no action behind it, which is the single
   * worst kind of dead button because the reader has no reason to check. It calls
   * `publishClipToTargets`, which re-runs the same guard server-side and holds a
   * per-(clip, platform) lock so re-opening the sheet cannot double-post.
   *
   * The toast now reports what the SERVER said, success or failure — never a
   * pre-written success string.
   */
  const submit = async () => {
    if (needsConfirm && !confirming) {
      setConfirming(true);
      return;
    }
    if (busy) return;

    /* TikTok refuses a post whose required choices are incomplete, and it refuses
       it AFTER the upload. Catching it here means the creator is told which rule
       is unmet while they can still fix it, instead of watching a publish fail. */
    if (chosen.includes('tiktok') && !tiktokReady) {
      mascot.flash('problem', 4000);
      toast('bad', 'TikTok is waiting for your selection — review the publish options in its row.');
      return;
    }

    setBusy(true);
    mascot.startWorking();
    const scheduledAt = when === 'later' && at ? new Date(at).toISOString() : null;
    const targets = chosen.map((platform) => ({
      platform,
      title: state[platform].title.trim() || null,
      hashtags: state[platform].hashtags
        .split(/[\s,]+/)
        .map((h) => h.replace(/^#/, '').trim())
        .filter(Boolean)
        .slice(0, 30),
      scheduledAt,
      /* The TikTok choices travel WITH the target. The server judges them again
         against a fresh creator_info before anything is scheduled or sent — this
         sheet's own check above is a courtesy, not the gate (PRD-1). */
      ...(platform === 'tiktok' && tiktok ? { tiktok } : {}),
    }));

    // `true`: the owner saw every platform, its title and the schedule in this
    // sheet and asked for it. See the param's doc in the action.
    const res = await publishClipToTargets(clip.id, targets, true);
    mascot.stopWorking();
    setBusy(false);
    mascot.flash(res?.ok ? 'project_success' : 'problem', res?.ok ? 5000 : 4000);
    toast(res?.ok ? 'ok' : 'bad', res?.message ?? 'Could not publish — please try again.');
    if (!res?.ok) return;

    setConfirming(false);
    setSeeded(null);
    closeOverlay();
    router.refresh();
  };

  return (
    <Modal
      open={open}
      onClose={() => {
        setConfirming(false);
        closeOverlay();
      }}
      title="Publish clip"
      sub={`${chosen.length} of ${PLATFORMS.length} platforms selected`}
      width={640}
      footer={
        <>
          <Button variant="ghost" onClick={closeOverlay}>
            Cancel
          </Button>
          <Button variant="solid" icon={when === 'now' ? 'upload' : 'calendar'} disabled={chosen.length === 0} onClick={submit}>
            {confirming
              ? 'Confirm publish'
              : when === 'now'
                ? `Publish to ${chosen.length}`
                : `Schedule to ${chosen.length}`}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-5">
        {/* what is being published — never make the reader remember */}
        <div className="flex gap-3 rounded-lg border border-ink-150 bg-ink-50/60 p-3">
          <VerticalPreview clip={clip} size="sm" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-body font-semibold">{clip.caption}</p>
            <p className="ltr-num mt-1 font-mono text-mono-lg text-ink-500 tabular-nums">
              {span(clip.startSec, clip.endSec)}
            </p>
            <div className="mt-2 flex flex-wrap gap-1">
              {clip.hashtags.map((h) => (
                <span key={h} className="bidi-isolate rounded-sm border border-ink-150 bg-white px-[6px] py-px font-mono text-mono-sm text-ink-500">
                  #{h}
                </span>
              ))}
            </div>
          </div>
        </div>

        {confirming ? (
          <div className="flex items-start gap-3 rounded-lg border border-warning-line bg-warning-wash/70 p-4">
            <Icon name="alert" size={16} className="mt-[2px] shrink-0 text-warning-ink" />
            <div>
              <p className="text-body font-semibold text-ink-900">Confirm before publishing</p>
              <p className="mt-1 text-xs leading-relaxed text-warning-ink">
                Will publish to {chosen.map((p) => L.platform(p)).join(' · ')}
                {when === 'later' && at ? ` at ${at}` : ' immediately'}. Publishing cannot be undone.
              </p>
              <CapabilityNote id="settings.publishConfirmation" className="mt-2" />
            </div>
          </div>
        ) : null}

        {/* the platforms */}
        <div className="flex flex-col gap-2">
          <p className="eyebrow">Platforms</p>
          {PLATFORMS.map((platform) => {
            const verdict = verdicts[platform];
            const row = state[platform];
            const allowed = verdict.allowed;

            return (
              <div
                key={platform}
                className={cn(
                  'rounded-lg border transition-colors duration-240 ease-brand',
                  row.on ? 'border-ink-200 bg-white' : 'border-ink-150 bg-ink-50/50',
                )}
              >
                <div className="flex items-center gap-3 p-3">
                  <span aria-hidden className={cn('h-[9px] w-[9px] shrink-0 rounded-full', platformBg(platform))} />
                  <span className="min-w-0 flex-1 text-body font-medium">{L.platform(platform)}</span>

                  {capability(ANALYTICS_CAPABILITY[platform]).state === 'planned' && allowed ? (
                    <span
                      title="Will publish without analytics tracking"
                      className="shrink-0 rounded-sm border border-dashed border-ink-300 px-[6px] py-px font-mono text-mono-sm text-ink-500"
                    >
                      No analytics
                    </span>
                  ) : null}

                  {allowed ? (
                    <Toggle
                      checked={row.on}
                      label={`Publish to ${L.platform(platform)}`}
                      onChange={(next) => setState((s) => ({ ...s, [platform]: { ...s[platform], on: next } }))}
                    />
                  ) : (
                    <StatusPill tone="muted">Blocked</StatusPill>
                  )}
                </div>

                {/* the refusal, in place — never a silently skipped row */}
                {!allowed ? (
                  <div className="border-t border-ink-150 p-3">
                    <GuardRefusal verdict={verdict} />
                  </div>
                ) : null}

                <AnimatePresence initial={false}>
                  {allowed && row.on ? (
                    <motion.div
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: 'auto', opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      transition={T.swap}
                      className="overflow-hidden"
                    >
                      <div className="flex flex-col gap-3 border-t border-ink-150 p-3">
                        <FormRow label="Title on this platform" hint="Leave empty to use the clip's caption as-is.">
                          <input
                            value={row.title}
                            onChange={(e) => setState((s) => ({ ...s, [platform]: { ...s[platform], title: e.target.value } }))}
                            className={fieldClass}
                          />
                        </FormRow>
                        <FormRow label="Hashtags">
                          <textarea
                            rows={2}
                            value={row.hashtags}
                            onChange={(e) =>
                              setState((s) => ({ ...s, [platform]: { ...s[platform], hashtags: e.target.value } }))
                            }
                            className={cn(areaClass, 'bidi-isolate min-h-[54px]')}
                          />
                        </FormRow>
                        {/*
                          TikTok's required publish controls, in the row that
                          publishes to TikTok. They are not a separate step and
                          not a settings page: the audience, the interaction
                          switches and the commercial disclosure are decisions
                          about THIS post, and TikTok requires them to be made
                          per post — the audience is not even allowed a default.
                        */}
                        {platform === 'tiktok' ? (
                          <TikTokOptionsPanel
                            value={tiktok}
                            onChange={setTiktok}
                            onReadyChange={setTiktokReady}
                          />
                        ) : null}
                        {platform === 'youtube' ? (
                          <p className="flex items-start gap-2 text-xs text-ink-500">
                            <Icon name="lock" size={12} className="mt-[2px] shrink-0" />
                            YouTube always publishes the clip as <strong className="font-semibold">private</strong> — make it public on YouTube directly.
                          </p>
                        ) : null}
                        {platform === 'tiktok' ? (
                          <p className="flex items-start gap-2 text-xs text-ink-500">
                            <Icon name="info" size={12} className="mt-[2px] shrink-0" />
                            TikTok receives an <strong className="font-semibold">inbox draft</strong> only — there is no public link yet.
                          </p>
                        ) : null}
                      </div>
                    </motion.div>
                  ) : null}
                </AnimatePresence>
              </div>
            );
          })}
        </div>

        {blocked.length > 0 ? (
          <p className="flex items-center gap-2 text-xs text-ink-500">
            <Icon name="info" size={13} className="shrink-0" />
            {blocked.length} of {PLATFORMS.length} blocked — the reason is shown next to each.
          </p>
        ) : null}

        {/* timing */}
        <div className="flex flex-col gap-3">
          <p className="eyebrow">Timing</p>
          <Segmented
            label="Publish time"
            grow={false}
            value={when}
            onChange={setWhen}
            items={[
              { key: 'now', label: 'Publish now' },
              { key: 'later', label: 'Schedule' },
            ]}
          />
          {when === 'later' ? (
            <Field label="Scheduled time" hint={`Cairo time — currently ${clock(nowInstant().toISOString(), locale)}`}>
              <input type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} className={cn(inputClass, 'ltr-num')} />
            </Field>
          ) : null}
        </div>
      </div>
    </Modal>
  );
}

/* ═════════════════════════════════════════════════════════════════════════════
   PLATFORM & APP-CONFIG DRAWERS
   ═══════════════════════════════════════════════════════════════════════════ */

function PlatformDrawer() {
  const { overlay, closeOverlay, view, openOverlay, toast } = useStudio();
  const t = useT();
  const L = useLabels();
  const router = useRouter();
  const open = overlay.kind === 'platform';
  const platform = open ? overlay.platform : null;
  const conn = platform ? view.connections.all.find((c) => c.platform === platform) : null;
  const health = platform ? view.connections.health.find((h) => h.connection.platform === platform) : null;

  if (!platform || !conn) return null;

  const posts = view.data.posts.filter((p) => p.platform === platform && p.status === 'published');
  const analyticsKey = ANALYTICS_CAPABILITY[platform];

  return (
    <Drawer
      open={open}
      onClose={closeOverlay}
      title={L.platform(platform)}
      sub={conn.accountName ?? 'Not connected'}
      footer={
        conn.status === 'connected' ? (
          <Button
            variant="danger"
            icon="unlink"
            onClick={() =>
              openOverlay({
                kind: 'confirm',
                title: `Disconnect ${L.platform(platform)}`,
                body: 'This will delete the encrypted token and stop publishing to this platform.',
                confirmLabel: 'Disconnect',
                tone: 'danger',
                // Real: deletes every vault key the platform registry lists for
                // this platform. The design source only toasted "disconnected".
                onConfirm: async () => {
                  const form = new FormData();
                  form.set('platform', platform);
                  const res = await disconnectPlatform(null, form);
                  toast(res?.ok ? 'ok' : 'bad', res?.message ?? 'Could not disconnect.');
                  if (res?.ok) {
                    closeOverlay();
                    router.refresh();
                  }
                },
              })
            }
          >
            Disconnect account
          </Button>
        ) : (
          /* A plain link, not a click handler: the start route 302-redirects to
             the platform's consent screen, and it must be a real navigation so
             the CSRF `state` cookie it sets is committed before we leave. The
             design source toasted "opening sign-in…" and stayed put. */
          <ButtonLink href={`/api/connections/${platform}/oauth/start`} variant="solid" icon="link">
            Sign in with {L.platform(platform)}
          </ButtonLink>
        )
      }
    >
      <DrawerSection title="Status">
        <div className="flex flex-wrap items-center gap-2">
          <StatusPill tone={conn.status === 'connected' ? 'ok' : conn.status === 'expired' ? 'bad' : 'muted'}>
            {conn.status === 'connected' ? 'Connected' : conn.status === 'expired' ? 'Expired' : 'Disconnected'}
          </StatusPill>
          {health ? (
            <StatusPill tone={health.willAutoRenew ? 'info' : 'warn'} icon={health.willAutoRenew ? 'refresh' : 'lock'}>
              {health.willAutoRenew ? 'Auto-renew' : 'No auto-renew'}
            </StatusPill>
          ) : null}
        </div>
        {conn.blockedBy ? (
          <p className="mt-3 rounded-in border border-warning-line bg-warning-wash/70 px-3 py-2 text-xs leading-relaxed text-warning-ink">
            {t(conn.blockedBy.reasonKey as MessageKey, conn.blockedBy.reasonParams)}
          </p>
        ) : null}
      </DrawerSection>

      <DrawerSection title="Analytics" hint="What this platform actually returns in numbers.">
        {capability(analyticsKey).state === 'live' ? (
          <dl className="grid grid-cols-3 gap-3">
            <Metric k="Posts" v={posts.length} />
            <Metric k="Views" v={posts.reduce((a, p) => a + (p.views ?? 0), 0)} />
            <Metric k="Engagement" v={posts.reduce((a, p) => a + (p.likes ?? 0) + (p.comments ?? 0), 0)} />
          </dl>
        ) : (
          <>
            <dl className="grid grid-cols-3 gap-3">
              <Metric k="Posts" v={posts.length} />
            </dl>
            <CapabilityNote id={analyticsKey} className="mt-3" />
          </>
        )}
      </DrawerSection>

      <DrawerSection title="App credentials" hint="Entered once. Stored encrypted and never returned to the browser.">
        <div className="flex items-center justify-between gap-3 rounded-in border border-ink-150 bg-ink-50 px-3 py-2">
          <span className="text-xs text-ink-600">{conn.appConfigured ? 'Configured' : 'Missing'}</span>
          <Button size="sm" variant="outline" icon="sliders" onClick={() => openOverlay({ kind: 'appConfig', platform })}>
            {conn.appConfigured ? 'Edit' : 'Configure'}
          </Button>
        </div>
      </DrawerSection>

      <DrawerSection title="Disconnect">
        <CapabilityNote id="connections.disconnect" />
      </DrawerSection>
    </Drawer>
  );
}

function Metric({ k, v }: { k: string; v: number }) {
  return (
    <div>
      <dt className="eyebrow">{k}</dt>
      <dd className="mt-1 text-stat font-bold tabular-nums">{v.toLocaleString('en-US')}</dd>
    </div>
  );
}

/**
 * App credentials — the drawer explains, `/connections` does.
 *
 * The design source rendered editable Client ID / Client Secret fields whose save
 * button called `toast('ok', 'saved encrypted')` and wrote nothing. A form that
 * claims to have encrypted a secret it discarded is the most dangerous dead
 * button in this product: the owner would stop looking for the reason connecting
 * kept failing.
 *
 * The real form already exists on `/connections` — it resolves the vault keys
 * from the provider registry server-side, because the client must not be the
 * thing that decides which `SecretKey` a value lands under. Rebuilding it here
 * would be a second copy of that decision (§1 one source of truth), so this
 * drawer keeps the explanation and hands over to it.
 */
function AppConfigDrawer() {
  const { overlay, closeOverlay } = useStudio();
  const L = useLabels();
  const open = overlay.kind === 'appConfig';
  const platform = open ? overlay.platform : null;
  if (!platform) return null;

  return (
    <Drawer
      open={open}
      onClose={closeOverlay}
      title={`${L.platform(platform)} app credentials`}
      sub="Configure once — connect with one click afterward"
      footer={
        // No onClick: ButtonLink is a navigation, and the drawer unmounts with
        // the route change.
        <ButtonLink href="/connections" variant="solid" icon="link">
          Open Connections page
        </ButtonLink>
      }
    >
      <div className="flex flex-col gap-4">
        {/* Deliberately NOT inputs. The values are written on /connections,
            where the server resolves which vault key each one lands under. */}
        <div className="flex flex-col gap-2 rounded-in border border-ink-150 bg-ink-50 px-3 py-3">
          <p className="eyebrow">Required one-time setup</p>
          <p className="text-body leading-relaxed text-ink-700">
            The Client ID and Client Secret for your {L.platform(platform)} app — encrypted with AES-256-GCM before
            reaching the database, and never sent back to the browser.
          </p>
        </div>
        <Field label="Redirect URI" hint="One callback URL for all platforms — register it as-is.">
          <input readOnly value="https://dashboard.uwumat9.com/auth/callback" className={cn(inputClass, 'ltr-num bg-ink-50')} />
        </Field>
        <p className="flex items-start gap-2 rounded-in border border-info-line bg-info-wash/60 px-3 py-2 text-xs leading-relaxed text-info-ink">
          <Icon name="shield" size={13} className="mt-[2px] shrink-0" />
          All secrets live in an encrypted vault, readable only by the service role. Even if a browser token leaks, no
          rows are exposed.
        </p>
      </div>
    </Drawer>
  );
}

/* ═════════════════════════════════════════════════════════════════════════════
   MANUAL URL
   ═══════════════════════════════════════════════════════════════════════════ */

function ManualUrlDialog() {
  const { overlay, closeOverlay, toast } = useStudio();
  const router = useRouter();
  const mascot = useMascot();
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const open = overlay.kind === 'manualUrl';

  const valid = /^https?:\/\/(www\.)?(youtube\.com|youtu\.be)\/.+/i.test(url.trim());
  const touched = url.trim().length > 0;

  /**
   * The design source toasted "the video is queued" and queued nothing.
   *
   * `startClipJob` is the real trigger, and it is deliberately the ONLY path that
   * bypasses the pipeline's dedup: pasting a link by hand is explicit human
   * intent, so a video that was cut before is re-cut rather than silently
   * skipped — the exact bug that once had the owner waiting for drafts that were
   * never coming. Its message says which of the two happened, so it is shown
   * verbatim instead of a fixed string.
   */
  const submit = async () => {
    if (busy || !valid) return;
    setBusy(true);
    mascot.startWorking();
    const form = new FormData();
    form.set('url', url.trim());
    const res = await startClipJob(null, form);
    mascot.stopWorking();
    setBusy(false);
    mascot.flash(res?.ok ? 'project_success' : 'factory_problem', res?.ok ? 5000 : 4000);
    toast(res?.ok ? 'ok' : 'bad', res?.message ?? 'Could not start processing.');
    if (!res?.ok) return;
    setUrl('');
    closeOverlay();
    router.refresh();
  };

  return (
    <Modal
      open={open}
      onClose={closeOverlay}
      title="Process a link"
      sub="Paste a long-form YouTube video URL"
      width={520}
      footer={
        <>
          <Button variant="ghost" onClick={closeOverlay}>
            Cancel
          </Button>
          <Button variant="solid" icon="wand" disabled={!valid || busy} onClick={submit}>
            {busy ? 'Submitting…' : 'Start processing'}
          </Button>
        </>
      }
    >
      <Field
        label="Video URL"
        hint="Must be at least 5 minutes long and landscape. Aspect ratio is verified after download."
      >
        <input
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="https://www.youtube.com/watch?v=…"
          className={cn(inputClass, 'ltr-num')}
        />
      </Field>
      {touched && !valid ? (
        <p role="alert" className="mt-2 flex items-center gap-[6px] text-xs text-critical-ink">
          <Icon name="alert" size={12} /> This is not a valid YouTube link.
        </p>
      ) : null}
      <div className="mt-4">
        <CapabilityNote id="source.dedupeBeforeDownload" />
      </div>
    </Modal>
  );
}

export { ButtonLink };

