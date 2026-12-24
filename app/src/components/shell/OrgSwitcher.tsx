'use client';

import { AnimatePresence, motion } from 'framer-motion';
import Link from 'next/link';
import { useRef, useState, useTransition } from 'react';

import { hangBelow, pageDirection, useAnchorRect } from '@/lib/anchor';
import { cn } from '@/lib/cn';
import { joinNames } from '@/lib/engines/names';
import type { Locale } from '@/lib/i18n';
import { keepTyped } from '@/lib/keep-typed';
import { EASE } from '@/lib/motion';
import { createOrg, switchOrg } from '@/lib/org/actions';
import type { OrgSummary } from '@/lib/org/types';
import { useLocale, useT } from '@/lib/prefs';
import { useSteadyId } from '@/lib/steady-id';
import { initialOf, isolate } from '@/lib/text';
import { useWork } from '@/lib/use-work';
import { useMenu } from '@/lib/usePopover';
import { isSending, type Upload } from '@/app/(dashboard)/workflows/upload/upload-model';
import { useUploads } from '@/app/(dashboard)/workflows/upload/upload-provider';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { Field, inputClass, Modal } from '@/components/ui/Modal';
import { Portal } from '@/components/ui/Portal';
import { requestKeyFor } from '@/components/shell/org-request';

/** The menu's width before a phone narrows it. */
const MENU_WIDTH = 286;

/**
 * The organization switcher — the topbar's identity control.
 *
 * ## What changed conceptually
 *
 * The avatar that used to live here was the *person*. It is now the *tenant*,
 * and the person moved to the sidebar. That split is the whole point of the
 * feature: one login, several agencies, and at any moment the header answers
 * "which workspace am I looking at" rather than "who am I" — because the second
 * question never changes during a session and the first one now can.
 *
 * ## Why the selection is safe to keep in a cookie
 *
 * It is an INDEX, not a claim. `getActiveOrg()` reads the cookie and then picks
 * from the caller's membership list with `find` — an org the database does not
 * already say you belong to cannot be selected, so a forged or stale value falls
 * back to your default rather than granting anything. That is what allows the
 * cookie to share the session's zone-wide `Domain` without being signed.
 *
 * ## The role pill is real state
 *
 * It reads `memberships.role`, which the server actions check on every call;
 * the org-scoped data tables check it again in Postgres, and the tenancy tables
 * are written by the server only (migration 0017).
 */

export function OrgSwitcher({ active, orgs }: { active: OrgSummary; orgs: OrgSummary[] }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  /** the workspace chosen while a file is being sent: asked about before it stops the upload */
  const [switching, setSwitching] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useWork();
  const trigger = useRef<HTMLButtonElement>(null);
  const listId = useSteadyId();
  const { uploads } = useUploads();

  /*
   * Focus on the first organization as it opens, the arrows, Escape and Tab
   * back to the button, a click outside (W-29). Portalled and hung under the
   * button (`lib/anchor.ts`): inside the blurred top bar the menu could not blur
   * the page, and the page's words showed through it.
   */
  const { panelRef, closeToTrigger, onMenuKey } = useMenu({ open, onClose: () => setOpen(false), trigger });
  const rect = useAnchorRect(trigger, open);

  function pick(id: string) {
    if (id === active.id) {
      closeToTrigger();
      return;
    }
    if (isSending(uploads)) {
      // focus goes back to the button first, so the dialog hands it back there when it closes
      closeToTrigger();
      setSwitching(id);
      return;
    }
    setError(null);
    start(async () => {
      const res = await switchOrg(id);
      if (!res.ok) setError(t(res.key, res.params));
      else setOpen(false);
    });
  }

  /*
   * The form is a dialog of its own, not fields inside the menu: a menu holds
   * items to choose, and arrow keys, Tab and typing all mean something else in
   * a form. Focus goes back to the button first, so the dialog hands it back
   * there when it closes.
   */
  function startCreating() {
    closeToTrigger();
    setCreating(true);
  }

  return (
    <div>
      <button
        ref={trigger}
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-haspopup="menu"
        aria-controls={open ? listId : undefined}
        aria-label={t('org.current', { name: active.name })}
        className="flex items-center gap-2 rounded-in border border-ink-200 bg-white/70 py-[3px] pe-2 ps-[3px] transition-colors duration-150 ease-brand hover:border-ink-300"
      >
        <OrgMark org={active} size={26} />
        <span className="hidden max-w-[120px] truncate text-xs font-medium text-ink-900 sm:block">
          {active.name}
        </span>
        <Icon name="chevron-down" size={12} className="text-ink-600" />
      </button>

      <AnimatePresence>
        {open && rect ? (
          <Portal>
            <motion.div
              ref={panelRef}
              id={listId}
              role="menu"
              aria-label={t('org.list')}
              onKeyDown={onMenuKey}
              initial={{ opacity: 0, y: -4, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -4, scale: 0.98 }}
              transition={{ duration: 0.16, ease: EASE }}
              style={hangBelow(rect, { width: MENU_WIDTH, dir: pageDirection(), viewport: window.innerWidth })}
              className="sheet rounded-card p-2 shadow-pop"
            >
              <p aria-hidden className="eyebrow px-2 pb-1 pt-1">
                {t('org.list')}
              </p>

              <div role="group" className="flex max-h-[240px] flex-col gap-px overflow-y-auto">
                {orgs.map((o) => (
                  <button
                    key={o.id}
                    type="button"
                    role="menuitemradio"
                    aria-checked={o.id === active.id}
                    disabled={pending}
                    onClick={() => pick(o.id)}
                    className={cn(
                      'flex items-center gap-[10px] rounded-in px-2 py-[7px] text-start transition-colors duration-150 ease-brand disabled:opacity-60',
                      o.id === active.id ? 'bg-ink-100' : 'hover:bg-ink-50',
                    )}
                  >
                    <OrgMark org={o} size={28} />
                    <span className="min-w-0 flex-1">
                      <span dir="auto" className="block truncate text-body font-medium text-ink-900 align-page">{o.name}</span>
                      <span className="ltr-num block truncate font-mono text-mono-sm text-ink-600">
                        @{o.slug} · {t('org.members', { n: o.memberCount })}
                      </span>
                    </span>
                    <span className="shrink-0 rounded-full bg-ink-100 px-[7px] py-[1px] font-mono text-mono-xs text-ink-600">
                      {t(`role.${o.role}`)}
                    </span>
                    {o.id === active.id ? <Icon name="check" size={13} className="shrink-0 text-brand-600" /> : null}
                  </button>
                ))}
              </div>

              {error ? (
                <p role="alert" className="mt-1 rounded-in bg-critical-wash px-2 py-[6px] text-xs text-critical-ink">
                  {error}
                </p>
              ) : null}

              <div role="separator" className="my-1 h-px bg-ink-150" />

              <button
                type="button"
                role="menuitem"
                onClick={startCreating}
                className="flex w-full items-center gap-2 rounded-in px-2 py-[7px] text-body text-ink-600 transition-colors duration-150 ease-brand hover:bg-ink-50 hover:text-ink-900"
              >
                <Icon name="plus" size={14} /> {t('org.create')}
              </button>
              <Link
                href="/team"
                role="menuitem"
                onClick={() => setOpen(false)}
                className="flex w-full items-center gap-2 rounded-in px-2 py-[7px] text-body text-ink-600 transition-colors duration-150 ease-brand hover:bg-ink-50 hover:text-ink-900"
              >
                <Icon name="team" size={14} /> {t('org.membersLink')}
              </Link>
            </motion.div>
          </Portal>
        ) : null}
      </AnimatePresence>

      {creating ? <CreateOrgDialog onClose={() => setCreating(false)} /> : null}
      {switching ? <SwitchOrgDialog orgId={switching} onClose={() => setSwitching(null)} /> : null}
    </div>
  );
}

const sendingOf = (uploads: readonly Upload[]): readonly Upload[] => uploads.filter((upload) => upload.state === 'sending');

/** The files' names, as the sentence about stopping their upload says them. */
const namesOf = (uploads: readonly Upload[], locale: Locale): string =>
  joinNames(
    uploads.map((upload) => isolate(upload.name)),
    locale,
  );

/** Switching workspaces stops what is being sent: said first, with the way out. */
function SwitchOrgDialog({ orgId, onClose }: { orgId: string; onClose: () => void }) {
  const t = useT();
  const locale = useLocale();
  const { uploads, stop } = useUploads();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  // as they were when the dialog opened: stopping them must not empty the sentence that names them
  const [sending] = useState(() => sendingOf(uploads));
  const names = namesOf(sending, locale);

  const confirm = () => {
    if (pending) return;
    setError(null);
    sending.forEach((upload) => stop(upload.runId));
    start(async () => {
      const res = await switchOrg(orgId);
      if (res.ok) onClose();
      else setError(t(res.key, res.params));
    });
  };

  return (
    <Modal open onClose={onClose} title={t('upload.switch.title')} width={440}>
      <div className="flex flex-col gap-4">
        <p className="text-body text-ink-700">{t('upload.switch.body', { name: names })}</p>
        {error ? (
          <p role="alert" className="rounded-in bg-critical-wash px-3 py-2 text-xs text-critical-ink">
            {error}
          </p>
        ) : null}
        <div className="flex justify-end gap-2">
          <Button type="button" size="sm" variant="ghost" onClick={onClose}>
            {t('action.cancel')}
          </Button>
          {/* `aria-disabled`: a button that disables itself under the finger drops focus to the page */}
          <Button type="button" size="sm" aria-disabled={pending || undefined} onClick={confirm}>
            {pending ? t('action.working') : t('upload.switch.confirm')}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

/** A new organization: its name and, optionally, its slug — the server answers with the key of what went wrong, shown here. */
function CreateOrgDialog({ onClose }: { onClose: () => void }) {
  const t = useT();
  const locale = useLocale();
  // the new workspace becomes the active one, which stops what is being sent from this one: said before it is made
  const { uploads } = useUploads();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  // the keys this opening has sent: read only by the next press, never drawn, so a ref and not state
  const sent = useRef(new Map<string, string>());

  const submit = (fd: FormData) => {
    fd.set('request', requestKeyFor(sent.current, fd));
    setError(null);
    start(async () => {
      const res = await createOrg(fd);
      if (res.ok) onClose();
      else setError(t(res.key, res.params));
    });
  };

  return (
    <Modal open onClose={onClose} title={t('org.create')} width={440}>
      <form ref={keepTyped} action={submit} className="flex flex-col gap-4">
        <Field label={t('org.form.name')}>
          <input name="name" required minLength={2} maxLength={80} placeholder="Acme Studio" className={inputClass} />
        </Field>
        <Field label={t('org.form.slug')}>
          <input
            name="slug"
            dir="ltr"
            pattern="[a-z0-9][a-z0-9\-]{1,38}[a-z0-9]"
            placeholder="acme-studio"
            className={cn(inputClass, 'ltr-num font-mono')}
          />
        </Field>
        {error ? (
          <p role="alert" className="rounded-in bg-critical-wash px-3 py-2 text-xs text-critical-ink">
            {error}
          </p>
        ) : null}
        {isSending(uploads) ? <p className="text-body text-ink-700">{t('upload.switch.body', { name: namesOf(sendingOf(uploads), locale) })}</p> : null}
        <div className="flex justify-end gap-2">
          <Button type="button" size="sm" variant="ghost" onClick={onClose}>
            {t('action.cancel')}
          </Button>
          <Button type="submit" size="sm" disabled={pending}>
            {pending ? t('action.working') : t('org.form.create')}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

/**
 * An agency's mark: its image when it has one, otherwise the first letter of its
 * name on a tint derived from the slug.
 *
 * The tint is HASHED, not random and not stored — so it is stable across
 * reloads, across devices and across users without a column to keep in sync, and
 * two agencies are told apart at a glance before either uploads a logo.
 */
export function OrgMark({ org, size = 28 }: { org: OrgSummary; size?: number }) {
  if (org.avatarUrl) {
    return (
      // reason: an arbitrary remote logo URL — next/image needs every host allow-listed up front.
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={org.avatarUrl}
        alt=""
        width={size}
        height={size}
        className="shrink-0 rounded-md object-cover"
        style={{ width: size, height: size }}
      />
    );
  }

  let h = 0;
  for (const ch of org.slug || org.id) h = (h * 31 + ch.charCodeAt(0)) % 360;

  /* painted by CSS, not text — see PersonMark */
  return (
    <span
      aria-hidden
      data-initial={initialOf(org.name)}
      className="grid shrink-0 place-items-center rounded-md font-semibold text-white before:content-[attr(data-initial)]"
      style={{
        width: size,
        height: size,
        fontSize: Math.round(size * 0.42),
        backgroundColor: `hsl(${h} 42% 34%)`,
      }}
    />
  );
}
