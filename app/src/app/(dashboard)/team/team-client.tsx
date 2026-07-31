'use client';

import { useState, useTransition } from 'react';

import { fullDate } from '@/lib/format';
import { changeRole, inviteMember, removeMember, revokeInvite } from '@/lib/org/actions';
import { can, MEMBER_ROLES, ROLE_LABEL_AR, type MemberRole, type OrgSummary } from '@/lib/org/types';
import type { PendingInvite, RosterMember } from '@/lib/org/roster';
import { usePrefs } from '@/lib/prefs';
import { RevealBlock } from '@/components/motion/Reveal';
import { Avatar } from '@/components/ui/Avatar';
import { Callout } from '@/components/ui/Callout';
import { Card, CardHead } from '@/components/ui/Card';
import { Icon } from '@/components/ui/Icon';
import { StatusPill } from '@/components/ui/Pill';

/**
 * The roster, the invitations, and what a role actually buys.
 *
 * Every control here is hidden by `can()` and refused by the server action using
 * **the same grants table** (`lib/org/types.ts`). A UI that hides a control the
 * server would allow, or shows one it refuses, is how a permission model becomes
 * folklore — so there is exactly one list and both sides read it.
 */

const ROLE_MEANS: Record<MemberRole, string> = {
  owner: 'كل شيء: تعديل بيانات المؤسسة، الدعوات، الأدوار، الاشتراك، النشر.',
  admin: 'الدعوات وإزالة الأعضاء، النشر، وتعديل الإعدادات. لا يملك الاشتراك ولا بيانات المؤسسة.',
  member: 'إنشاء المحتوى وتعديله. لا يدعو أحدًا ولا يغيّر الإعدادات.',
  viewer: 'الاطّلاع فقط. لا يكتب شيئًا.',
};

export function TeamClient({
  org,
  myRole,
  myUserId,
  members,
  invites,
}: {
  org: OrgSummary;
  myRole: MemberRole;
  myUserId: string;
  members: RosterMember[];
  invites: PendingInvite[];
}) {
  const { locale } = usePrefs();
  const [msg, setMsg] = useState<{ ok: boolean; message: string } | null>(null);
  const [pending, start] = useTransition();

  const mayInvite = can(myRole, 'org.invite');
  const mayRemove = can(myRole, 'org.removeMember');
  const mayChangeRole = can(myRole, 'org.changeRole');
  const owners = members.filter((m) => m.role === 'owner');

  const run = (fn: () => Promise<{ ok: boolean; message: string }>) =>
    start(async () => setMsg(await fn()));

  return (
    <>
      <RevealBlock>
        <Card>
          <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            <Stat k="الأعضاء" v={members.length} d={`داخل «${org.name}»`} />
            <Stat k="المُلّاك" v={owners.length} d="من يملك الاشتراك والبيانات" />
            <Stat k="دعوات معلّقة" v={invites.length} d="لم تُقبل بعد" />
            <Stat k="دورك" v={ROLE_LABEL_AR[myRole]} d="داخل هذه المؤسسة فقط" />
          </dl>
        </Card>
      </RevealBlock>

      {msg ? (
        <RevealBlock>
          <Callout tone={msg.ok ? 'ok' : 'bad'} icon={msg.ok ? 'check' : 'alert'} title={msg.ok ? 'تم' : 'تعذّر التنفيذ'}>
            <span className="break-all">{msg.message}</span>
          </Callout>
        </RevealBlock>
      ) : null}

      {/* ── the roster ──────────────────────────────────────────────────── */}
      <RevealBlock>
        <Card>
          <CardHead title="الأعضاء" sub={`${members.length}`} />

          <ul className="flex flex-col">
            {members.map((m) => (
              <li key={m.userId} className="rule-dotted flex flex-wrap items-center gap-3 py-3">
                <Avatar name={m.name} size={36} />

                <div className="min-w-0 flex-1">
                  <p className="truncate text-card font-semibold text-ink-900">
                    {m.name}
                    {m.userId === myUserId ? <span className="text-ink-500"> — أنت</span> : null}
                  </p>
                  <p className="ltr-num truncate font-mono text-mono-sm text-ink-500">
                    {m.handle ? `@${m.handle} · ` : ''}
                    {m.email}
                  </p>
                </div>

                {m.joinedAt ? (
                  <span className="shrink-0 text-xs text-ink-500">
                    انضم {fullDate(m.joinedAt, locale)}
                  </span>
                ) : null}

                {/* Changing a role is a select, not a menu of buttons: it is one
                    value with four possibilities, and a select says that. */}
                {mayChangeRole && m.userId !== myUserId ? (
                  <select
                    aria-label={`دور ${m.name}`}
                    defaultValue={m.role}
                    disabled={pending}
                    onChange={(e) => run(() => changeRole(m.userId, e.target.value as MemberRole))}
                    className="h-[30px] shrink-0 rounded-in border border-ink-200 bg-white px-2 text-xs text-ink-900 outline-none focus:border-brand-500"
                  >
                    {MEMBER_ROLES.map((r) => (
                      <option key={r} value={r}>
                        {ROLE_LABEL_AR[r]}
                      </option>
                    ))}
                  </select>
                ) : (
                  <StatusPill
                    tone={m.role === 'owner' ? 'info' : 'neutral'}
                    icon={m.role === 'owner' ? 'shield' : m.role === 'viewer' ? 'eye' : 'user'}
                  >
                    {ROLE_LABEL_AR[m.role]}
                  </StatusPill>
                )}

                {/* The database refuses to leave an org ownerless, so this is
                    hidden for the last owner rather than offered and then
                    rejected — the button that only fails is worse than no button. */}
                {mayRemove && m.userId !== myUserId && !(m.role === 'owner' && owners.length === 1) ? (
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() => run(() => removeMember(m.userId))}
                    className="shrink-0 rounded-in px-2 py-[5px] text-xs text-critical-ink transition-colors duration-150 hover:bg-critical-wash disabled:opacity-50"
                  >
                    إزالة
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        </Card>
      </RevealBlock>

      {/* ── invitations ─────────────────────────────────────────────────── */}
      {mayInvite ? (
        <RevealBlock>
          <Card>
            <CardHead title="دعوة عضو" sub="برابط" />

            {/*
              THE HONEST PART. There is no mail transport in this product — no
              provider, no template, no queue. So this does not claim to send
              anything: it creates a real single-use invitation and hands you the
              link to pass on yourself. "تم إرسال الدعوة" over an invitation
              nobody will receive is the same lie as a success toast over a write
              that did not happen.
            */}
            <p className="mb-3 flex items-start gap-2 rounded-in bg-ink-50 px-3 py-2 text-xs leading-relaxed text-ink-600">
              <Icon name="info" size={13} className="mt-[2px] shrink-0" />
              لا تُرسل المنصّة بريدًا بعد. يُنشأ رابط دعوة صالح لمرة واحدة ولمدة ١٤ يومًا، وترسله بنفسك.
            </p>

            <form
              className="flex flex-wrap items-end gap-2"
              action={(fd) => run(() => inviteMember(fd))}
            >
              <label className="flex min-w-[200px] flex-1 flex-col gap-1">
                <span className="eyebrow">البريد الإلكتروني</span>
                <input
                  name="email"
                  type="email"
                  required
                  dir="ltr"
                  placeholder="name@example.com"
                  className="ltr-num h-[38px] rounded-in border border-ink-200 bg-white px-3 font-mono text-mono-lg outline-none focus:border-brand-500"
                />
              </label>

              <label className="flex flex-col gap-1">
                <span className="eyebrow">الدور</span>
                <select
                  name="role"
                  defaultValue="member"
                  className="h-[38px] rounded-in border border-ink-200 bg-white px-2 text-body outline-none focus:border-brand-500"
                >
                  {MEMBER_ROLES.filter((r) => r !== 'owner' || myRole === 'owner').map((r) => (
                    <option key={r} value={r}>
                      {ROLE_LABEL_AR[r]}
                    </option>
                  ))}
                </select>
              </label>

              <button
                type="submit"
                disabled={pending}
                className="h-[38px] rounded-in bg-ink-900 px-4 text-body font-medium text-white transition-opacity duration-150 disabled:opacity-60"
              >
                {pending ? 'جارٍ الإنشاء…' : 'إنشاء رابط دعوة'}
              </button>
            </form>

            {invites.length > 0 ? (
              <ul className="mt-4 flex flex-col">
                {invites.map((i) => (
                  <li key={i.id} className="rule-dotted flex flex-wrap items-center gap-3 py-[10px]">
                    <Icon name="mail" size={14} className="shrink-0 text-ink-500" />
                    <span className="ltr-num min-w-0 flex-1 truncate font-mono text-mono-lg text-ink-900">
                      {i.email}
                    </span>
                    <StatusPill tone="neutral">{ROLE_LABEL_AR[i.role]}</StatusPill>
                    <span className="shrink-0 text-xs text-ink-500">
                      تنتهي {fullDate(i.expiresAt, locale)}
                    </span>
                    <code className="ltr-num max-w-[220px] shrink-0 truncate rounded-sm bg-ink-50 px-[6px] py-[2px] font-mono text-mono-sm text-ink-600">
                      /invite/{i.token}
                    </code>
                    <button
                      type="button"
                      disabled={pending}
                      onClick={() => run(() => revokeInvite(i.id))}
                      className="shrink-0 rounded-in px-2 py-[5px] text-xs text-critical-ink transition-colors duration-150 hover:bg-critical-wash disabled:opacity-50"
                    >
                      إلغاء
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
          </Card>
        </RevealBlock>
      ) : null}

      {/* ── what a role means ───────────────────────────────────────────── */}
      <RevealBlock>
        <Card>
          <CardHead title="ما الذي يعنيه كل دور" />
          <dl>
            {MEMBER_ROLES.map((r) => (
              <div key={r} className="rule-dotted flex items-baseline justify-between gap-4 py-[7px]">
                <dt className="shrink-0 text-xs font-medium text-ink-900">{ROLE_LABEL_AR[r]}</dt>
                <dd className="min-w-0 text-end text-xs leading-relaxed text-ink-600">{ROLE_MEANS[r]}</dd>
              </div>
            ))}
          </dl>

          {/*
            This callout has now been rewritten TWICE as the ground moved, and
            both rewrites were the same discipline rather than housekeeping.

            v1 warned that any new signup took ownership of the shared org. 0013
            made that false and it was deleted rather than left to cry wolf.
            v2 warned that roles were application-level only and that the blanket
            write grants were still open. **0014 is applied now**, so that is
            false too: `can_write_org(org_id)` gates insert/update/delete on every
            org-scoped table, and `can_administer_org(id)` gates the org, its
            memberships and its invitations. A viewer is refused by Postgres, not
            by a hidden button.

            So this is no longer a warning. What replaces it is the caveat that IS
            live — the same rule is written twice, once in SQL and once in
            `lib/org/types.ts`, and the two can drift.
          */}
          <p className="mt-3 flex items-start gap-2 rounded-in border border-info-line bg-info-wash px-3 py-2 text-xs leading-relaxed text-info-ink">
            <Icon name="shield" size={13} className="mt-[2px] shrink-0" />
            <span>
              فصل المؤسسات والأدوار كلاهما مفروض في قاعدة البيانات نفسها بعد التهجير{' '}
              <code className="ltr-num font-mono">0014</code>: لا تمرّ كتابةٌ أو حذفٌ إلا إذا سمح دورك
              بذلك، ويُرفض ما عداه على مستوى الصف لا على مستوى الواجهة. وتبقى ملاحظة واحدة قائمة — جدول
              الصلاحيات في الواجهة صورةٌ ثانية للقاعدة نفسها، فأي تغيير في الأدوار يلزم أن يقع في
              الموضعين معًا.
            </span>
          </p>
        </Card>
      </RevealBlock>
    </>
  );
}

function Stat({ k, v, d }: { k: string; v: React.ReactNode; d?: string }) {
  return (
    <div className="min-w-0">
      <dt className="eyebrow">{k}</dt>
      <dd>
        <p className="mt-2 truncate text-stat font-bold tabular-nums text-ink-900">{v}</p>
        {d ? <p className="mt-1 truncate text-xs text-ink-500">{d}</p> : null}
      </dd>
    </div>
  );
}
