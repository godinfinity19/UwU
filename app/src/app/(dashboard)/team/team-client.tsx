'use client';

import { useState, useTransition, type ReactNode } from 'react';

import type { ActionResult } from '@/lib/action-result';
import { answered } from '@/lib/answered';
import { fullDate } from '@/lib/format';
import { keepTyped } from '@/lib/keep-typed';
import { changeRole, inviteMember, removeMember, revokeInvite } from '@/lib/org/actions';
import { can, canInviteAs, canRemoveMember, MEMBER_ROLES, type MemberRole, type OrgSummary } from '@/lib/org/types';
import type { PendingInvite, RosterUnread, RosterMember } from '@/lib/org/roster';
import { useLocale, useT } from '@/lib/prefs';
import { RevealBlock } from '@/components/motion/Reveal';
import { PageHeader } from '@/components/shell/PageHeader';
import { Avatar } from '@/components/ui/Avatar';
import { Callout } from '@/components/ui/Callout';
import { Card, CardHead } from '@/components/ui/Card';
import { Icon } from '@/components/ui/Icon';
import { inputClass } from '@/components/ui/Modal';
import { StatusPill } from '@/components/ui/Pill';
import { SpringSelect } from '@/components/ui/SpringSelect';
import { UndoButton } from '@/components/ui/UndoButton';

/**
 * The roster, the invitations, and what a role actually buys.
 *
 * Every control is shown by the same rules the server actions refuse by —
 * `can`, `canInviteAs`, `canRemoveMember` from `lib/org/types.ts` — so the page
 * cannot offer what the server would refuse, nor hide what it would allow.
 */
export function TeamClient({
  org,
  myRole,
  myUserId,
  members,
  invites,
  pendingCount,
  unread = { names: false, invites: false },
}: {
  org: OrgSummary;
  myRole: MemberRole;
  myUserId: string;
  members: RosterMember[];
  invites: PendingInvite[];
  pendingCount: number | null;
  unread?: RosterUnread;
}) {
  const t = useT();
  const locale = useLocale();
  const [result, setResult] = useState<ActionResult | null>(null);
  const [pending, start] = useTransition();

  const mayInvite = can(myRole, 'org.invite');
  const mayChangeRole = can(myRole, 'org.changeRole');
  const owners = members.filter((m) => m.role === 'owner');
  const invitable = MEMBER_ROLES.filter((r) => canInviteAs(myRole, r));

  /** Runs one change and says how it went, a request that never came back included; the answer is what an undo button waits for. */
  const attempt = (fn: () => Promise<ActionResult>) =>
    new Promise<boolean>((done) =>
      start(async () => {
        const answer = await answered('team.change', fn)();
        setResult(answer);
        done(answer.ok);
      }),
    );
  const run = (fn: () => Promise<ActionResult>) => void attempt(fn);

  return (
    <>
      <PageHeader title={t('team.title')} lede={t('team.lede', { org: org.name })} />

      <RevealBlock>
        <Card>
          <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            <Stat k={t('team.stat.members')} v={members.length} d={t('team.stat.membersSub', { org: org.name })} />
            <Stat k={t('team.stat.owners')} v={owners.length} d={t('team.stat.ownersSub')} />
            <Stat k={t('team.stat.pending')} v={pendingCount ?? '—'} d={t('team.stat.pendingSub')} />
            <Stat k={t('team.stat.you')} v={t(`role.${myRole}`)} d={t('team.stat.youSub')} />
          </dl>
        </Card>
      </RevealBlock>

      {result ? (
        <RevealBlock>
          <Callout tone={result.ok ? 'ok' : 'bad'} icon={result.ok ? 'check' : 'alert'} title={result.ok ? t('team.done') : t('team.failed')}>
            <span className="break-all">{t(result.key, result.params)}</span>
          </Callout>
        </RevealBlock>
      ) : null}

      <RevealBlock>
        <Card>
          <CardHead title={t('team.members')} sub={`${members.length}`} />
          {unread.names ? (
            <Callout tone="warn" icon="alert">
              {t('team.unread.names')}
            </Callout>
          ) : (
            <ul className="flex flex-col">
              {members.map((m) => {
                const name = m.name ?? t('team.noProfile');
                const isMe = m.userId === myUserId;
                return (
                  // The person keeps a line of their own on a phone — name wrapped, never cut to a letter — and the controls drop below.
                  <li key={m.userId} className="rule-dotted flex flex-wrap items-center gap-x-3 gap-y-2 py-3">
                    <div className="flex min-w-[min(100%,14rem)] flex-1 items-center gap-3">
                      <Avatar name={name} size={36} />
                      <div className="min-w-0 flex-1">
                        <p className="break-words text-card font-semibold text-ink-900">
                          <bdi>{name}</bdi>
                          {isMe ? <span className="text-ink-600"> — {t('team.you')}</span> : null}
                        </p>
                        <p className="ltr-num align-page truncate font-mono text-mono-sm text-ink-600">
                          {m.handle ? `@${m.handle} · ` : ''}
                          {m.email}
                        </p>
                      </div>
                    </div>

                    <div className="ms-auto flex flex-wrap items-center justify-end gap-2">
                      {m.joinedAt ? (
                        <span className="text-xs text-ink-600">{t('team.joined', { when: fullDate(m.joinedAt, locale) })}</span>
                      ) : null}

                      {mayChangeRole && !isMe ? (
                        <SpringSelect<MemberRole>
                          aria-label={t('team.roleFor', { name })}
                          defaultValue={m.role}
                          disabled={pending}
                          float
                          size="sm"
                          className="w-auto shrink-0"
                          onChange={(next) => run(() => changeRole(m.userId, next))}
                          options={MEMBER_ROLES.map((r) => ({ value: r, label: t(`role.${r}`) }))}
                        />
                      ) : (
                        <StatusPill
                          tone={m.role === 'owner' ? 'info' : 'neutral'}
                          icon={m.role === 'owner' ? 'shield' : m.role === 'viewer' ? 'eye' : 'user'}
                        >
                          {t(`role.${m.role}`)}
                        </StatusPill>
                      )}

                      {/* hidden, not offered-then-refused: the last owner, yourself, and anyone above your rank */}
                      {!isMe && canRemoveMember(myRole, m.role) && !(m.role === 'owner' && owners.length === 1) ? (
                        <UndoButton
                          label={t('action.remove')}
                          doneLabel={t('undo.removed')}
                          icon="trash"
                          tone="danger"
                          context={name}
                          disabled={pending}
                          onCommit={() => attempt(() => removeMember(m.userId))}
                        />
                      ) : null}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      </RevealBlock>

      {mayInvite ? (
        <RevealBlock>
          <Card>
            <CardHead title={t('team.invite.title')} sub={t('team.invite.sub')} />
            {/* No mail transport exists, so nothing here claims to send: it makes a real single-use link. */}
            <p className="mb-3 flex items-start gap-2 rounded-in bg-ink-50 px-3 py-2 text-xs leading-relaxed text-ink-600">
              <Icon name="info" size={13} className="mt-[2px] shrink-0" />
              {t('team.invite.note')}
            </p>

            <form ref={keepTyped} data-done={result?.ok} className="flex flex-wrap items-end gap-2" action={(fd) => run(() => inviteMember(fd))}>
              <label className="flex min-w-[200px] flex-1 flex-col gap-1">
                <span className="eyebrow">{t('team.email')}</span>
                <input name="email" type="email" required dir="ltr" placeholder="name@example.com" className={inputClass} />
              </label>
              <label className="flex flex-col gap-1">
                <span className="eyebrow">{t('team.role')}</span>
                <SpringSelect<MemberRole> name="role" defaultValue="member" float options={invitable.map((r) => ({ value: r, label: t(`role.${r}`) }))} />
              </label>
              <button
                type="submit"
                disabled={pending}
                className="h-[38px] brand-fill rounded-full px-4 text-body font-medium transition-transform duration-150 ease-brand active:scale-[0.97] disabled:opacity-60"
              >
                {pending ? t('action.working') : t('team.invite.submit')}
              </button>
            </form>

            {unread.invites ? (
              <div className="mt-4">
                <Callout tone="warn" icon="alert">
                  {t('team.unread.invites')}
                </Callout>
              </div>
            ) : null}

            {invites.length > 0 ? (
              <ul className="mt-4 flex flex-col">
                {invites.map((i) => (
                  <li key={i.id} className="rule-dotted flex flex-wrap items-center gap-3 py-[10px]">
                    <Icon name="link" size={14} className="shrink-0 text-ink-600" />
                    <span className="ltr-num align-page min-w-0 flex-1 truncate font-mono text-mono-lg text-ink-900">{i.email}</span>
                    <StatusPill tone="neutral">{t(`role.${i.role}`)}</StatusPill>
                    <span className="shrink-0 text-xs text-ink-600">{t('team.invite.expires', { when: fullDate(i.expiresAt, locale) })}</span>
                    {i.token ? (
                      <>
                        <code className="ltr-num max-w-[220px] shrink-0 truncate rounded-sm bg-ink-50 px-[6px] py-[2px] font-mono text-mono-sm text-ink-600">
                          /invite/{i.token}
                        </code>
                        <UndoButton
                          label={t('team.invite.revoke')}
                          doneLabel={t('undo.revoked')}
                          icon="unlink"
                          tone="danger"
                          context={i.email}
                          disabled={pending}
                          onCommit={() => attempt(() => revokeInvite(i.id))}
                        />
                      </>
                    ) : (
                      <span className="shrink-0 text-xs text-ink-600">{t('team.invite.linkOwnerOnly')}</span>
                    )}
                  </li>
                ))}
              </ul>
            ) : null}
          </Card>
        </RevealBlock>
      ) : null}

      <RevealBlock>
        <Card>
          <CardHead title={t('team.roles.title')} />
          <dl>
            {MEMBER_ROLES.map((r) => (
              <div key={r} className="rule-dotted flex items-baseline justify-between gap-4 py-[7px]">
                <dt className="shrink-0 text-xs font-medium text-ink-900">{t(`role.${r}`)}</dt>
                <dd className="min-w-0 text-end text-xs leading-relaxed text-ink-600">{t(`role.${r}.can`)}</dd>
              </div>
            ))}
          </dl>
        </Card>
      </RevealBlock>
    </>
  );
}

function Stat({ k, v, d }: { k: string; v: ReactNode; d?: string }) {
  return (
    <div className="min-w-0">
      <dt className="eyebrow">{k}</dt>
      <dd>
        <p className="mt-2 truncate text-stat font-bold tabular-nums text-ink-900">{v}</p>
        {d ? <p className="mt-1 truncate text-xs text-ink-600">{d}</p> : null}
      </dd>
    </div>
  );
}
