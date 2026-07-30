'use client';

import { notFound, useParams } from 'next/navigation';
import type { ReactNode } from 'react';

import { cn } from '@/lib/cn';
import { fullDate, since } from '@/lib/format';
import { usePrefs, useT } from '@/lib/prefs';
import { useStudio } from '@/lib/studio/provider';
import type { MessageKey } from '@/lib/messages';
import { RevealBlock, RevealGroup, RevealItem } from '@/components/motion/Reveal';
import { PageHeader } from '@/components/shell/PageHeader';
import { Avatar } from '@/components/ui/Avatar';
import { Card, CardHead } from '@/components/ui/Card';
import { Icon } from '@/components/ui/Icon';
import { StatusPill } from '@/components/ui/Pill';

/**
 * One member.
 *
 * The capability matrix below is the role model the product intends, and it is
 * labelled as exactly that. `profiles.role` is stored and constrained, but no
 * RLS policy reads it and `authenticated` holds full DML on every table — so a
 * `member` row is a *description*, not a restriction. Rendering the source's
 * "enforced by RLS" caption would have turned this page into a false assurance.
 *
 * There is likewise no server action that writes a role, so the role control is
 * a statement of where the change actually happens rather than a select that
 * reports success and changes nothing.
 */

/** the intended split, per role — labels are message keys, not strings */
const CAN: { labelKey: MessageKey; owner: boolean; member: boolean }[] = [
  { labelKey: 'team.can.view', owner: true, member: true },
  { labelKey: 'team.can.review', owner: true, member: false },
  { labelKey: 'team.can.publish', owner: true, member: false },
  { labelKey: 'team.can.connect', owner: true, member: false },
  { labelKey: 'team.can.secrets', owner: true, member: false },
  { labelKey: 'team.can.settings', owner: true, member: false },
];

export default function MemberPage() {
  const params = useParams<{ id: string }>();
  const { view } = useStudio();
  const { locale } = usePrefs();
  const t = useT();

  const member = view.data.members.find((m) => m.id === params.id);
  if (!member) notFound();

  const isOwner = member.role === 'owner';

  return (
    <>
      {/* `back` and `eyebrow` are mutually exclusive in PageHeader — the back
          link wins — so the address lives in the account card, isolated LTR,
          instead of being passed here and silently dropped. */}
      <PageHeader
        title={member.name}
        back={{ href: '/team', label: t('nav.team') }}
        actions={
          <StatusPill tone={isOwner ? 'info' : 'neutral'} icon={isOwner ? 'shield' : 'eye'}>
            {t(isOwner ? 'role.owner' : 'role.member')}
          </StatusPill>
        }
      />

      <RevealGroup className="grid gap-4 lg:grid-cols-12">
        <RevealItem className="flex lg:col-span-5">
          <Card>
            <CardHead title={t('team.account')} />
            <div className="mb-4 flex items-center gap-3">
              <Avatar name={member.name} size={46} />
              <div className="min-w-0">
                <p className="truncate text-sub font-semibold">{member.name}</p>
                <p className="ltr-num truncate font-mono text-mono-lg text-ink-500">{member.email}</p>
              </div>
            </div>
            <dl>
              <KV k={t('team.role')} v={t(isOwner ? 'role.owner' : 'role.member')} />
              <KV k={t('team.joined')} v={fullDate(member.joinedAt, locale)} />
              <KV
                k="آخر ظهور"
                v={member.lastSeen ? since(member.lastSeen, locale) : 'لم يُشاهد'}
              />
              <KV k={t('team.id')} v={<span className="ltr-num">{member.id}</span>} mono />
            </dl>
            {member.lastSeen === null ? (
              /* Self-removing: the moment something writes the column, the row
                 above carries a real time and this line stops rendering. */
              <p className="mt-3 text-xs leading-relaxed text-ink-500">
                مفيش حاجة بتكتب <code className="ltr-num font-mono">last_seen_at</code>، فالقيمة فاضية دايمًا — مش معناها
                إن العضو مدخلش.
              </p>
            ) : null}
          </Card>
        </RevealItem>

        <RevealItem className="flex lg:col-span-7">
          <Card>
            <CardHead title={t('team.permissions')} sub="النموذج المقصود" />
            <ul className="flex flex-col gap-1">
              {CAN.map((row) => {
                const allowed = isOwner ? row.owner : row.member;
                return (
                  <li key={row.labelKey} className="rule-dotted flex items-center gap-3 py-[9px]">
                    {/* glyph + colour + the row's own text — never colour alone */}
                    <span
                      className={cn(
                        'grid h-[20px] w-[20px] shrink-0 place-items-center rounded-full border',
                        allowed
                          ? 'border-success-line bg-success-wash text-success-ink'
                          : 'border-ink-200 text-ink-400',
                      )}
                    >
                      <Icon name={allowed ? 'check' : 'close'} size={11} strokeWidth={2.2} />
                    </span>
                    <span className={cn('min-w-0 flex-1 text-body', allowed ? 'text-ink-900' : 'text-ink-500')}>
                      {t(row.labelKey)}
                    </span>
                  </li>
                );
              })}
            </ul>

            <p className="mt-4 flex items-start gap-2 text-xs leading-relaxed text-ink-500">
              <Icon name="lock" size={13} className="mt-[2px] shrink-0" />
              <span>
                دي الخطة، مش القيد: RLS بيفرض <code className="ltr-num font-mono">org_id</code> على كل جدول، ومفيش سياسة
                واحدة بتقرا <code className="ltr-num font-mono">profiles.role</code> — فأي حساب مسجّل في المؤسسة عنده نفس
                الصلاحيات فعليًا.
              </span>
            </p>
          </Card>
        </RevealItem>
      </RevealGroup>

      <RevealBlock>
        <Card>
          <CardHead title={t('team.changeRole')} sub="مش من الواجهة" />
          <p className="text-body leading-relaxed text-ink-700">
            مفيش إجراء في الواجهة بيكتب <code className="ltr-num font-mono">profiles.role</code> — الدور بيتغيّر من قاعدة
            البيانات مباشرة. الزر هيظهر هنا لما الإجراء يتنفّذ.
          </p>
          <p className="mt-3 flex items-start gap-2 text-xs leading-relaxed text-ink-500">
            <Icon name="alert" size={13} className="mt-[2px] shrink-0" />
            <span>
              الترقية لمالك معناها — في النموذج المقصود — صلاحية إدخال وقراءة أسرار التطبيقات، ومفيش مستوى وسط بينهم. وطالما
              الدور نفسه مش مفروض، الصلاحية دي متاحة لأي حساب في المؤسسة أصلًا؛ ودي المشكلة اللي تستاهل تتحل قبل ما الأدوار
              يبقى لها معنى.
            </span>
          </p>
        </Card>
      </RevealBlock>
    </>
  );
}

/** a labelled line inside a card — the dotted rule is the separator, not a box */
function KV({ k, v, mono = false }: { k: string; v: ReactNode; mono?: boolean }) {
  return (
    <div className="rule-dotted flex items-baseline justify-between gap-4 py-[7px]">
      <dt className="shrink-0 text-xs text-ink-500">{k}</dt>
      <dd className={cn('min-w-0 truncate text-xs font-medium text-ink-900', mono && 'font-mono tabular-nums')}>{v}</dd>
    </div>
  );
}
