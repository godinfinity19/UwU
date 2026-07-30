'use client';

import type { ReactNode } from 'react';

import { cn } from '@/lib/cn';
import { fullDate, group, since } from '@/lib/format';
import { usePrefs, useT } from '@/lib/prefs';
import { useStudio } from '@/lib/studio/provider';
import { RevealBlock, RevealGroup, RevealItem } from '@/components/motion/Reveal';
import { PageHeader } from '@/components/shell/PageHeader';
import { Avatar } from '@/components/ui/Avatar';
import { Callout } from '@/components/ui/Callout';
import { CapabilityNote } from '@/components/ui/Capability';
import { Card, CardHead, LinkCard } from '@/components/ui/Card';
import { Icon } from '@/components/ui/Icon';
import { StatusPill } from '@/components/ui/Pill';
import { Empty } from '@/components/ui/States';

/**
 * The team — the org's `profiles` rows, and what a role actually buys.
 *
 * The design source described this page as "roles are enforced in the database,
 * not in the interface". Read against the migrations, that sentence is false
 * here: `0002_rls.sql` grants `authenticated` full DML on every table and every
 * policy keys on `auth_org_id()` alone, so RLS enforces *tenant* separation and
 * nothing reads `profiles.role` at all. Printing the original claim would have
 * made this page a security assurance the schema does not back — worse than a
 * dead button, because nobody re-checks a reassurance. So the intended role
 * model and the enforced constraint are stated as two different things.
 *
 * The invite control is gone for the same reason: nothing writes an invitation,
 * so the capability registry's note takes the button's place.
 */
export default function TeamPage() {
  const { view } = useStudio();
  const { locale } = usePrefs();
  const t = useT();

  const members = view.data.members;
  const owners = members.filter((m) => m.role === 'owner');

  return (
    <>
      <PageHeader
        title={t('nav.team')}
        lede="مين ليه صلاحية إيه في النموذج المقصود — واللي مفروض فعلًا في قاعدة البيانات هو فصل المؤسسات، مش فصل الأدوار."
      />

      <RevealBlock>
        <Card>
          <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            <Stat k={t('team.stat.members')} v={group(members.length, locale)} d={t('team.stat.membersSub')} />
            {/* Everyone is an owner today — see the notice below — so more than
                one is the normal reading, not an anomaly. It is still flagged,
                because "how many people can enter secrets" is the number that
                matters most on this page. */}
            <Stat
              k={t('team.stat.owners')}
              v={group(owners.length, locale)}
              d={t('team.stat.ownersSub')}
              tone={owners.length > 1 ? 'warn' : undefined}
            />
            <Stat
              k={t('team.stat.viewers')}
              v={group(members.length - owners.length, locale)}
              d={t('team.stat.viewersSub')}
            />
            {/* The source counted "active today" off `lastSeen`, which no code
                writes — that cell could only ever have rendered a zero that
                reads as "nobody is here". It states the gap instead. */}
            <Stat k="آخر ظهور" v="—" d="مفيش حاجة بتكتب الحضور" />
          </dl>
        </Card>
      </RevealBlock>

      <RevealBlock>
        <Callout tone="bad" icon="shield" title="خطر أمني مفتوح: أي تسجيل جديد بياخد ملكية">
          التريجر <code className="ltr-num font-mono">handle_new_user()</code> بيحطّ كل حساب جديد في نفس المؤسسة
          بدور <code className="ltr-num font-mono">owner</code>. يعني أي حد يقدر يفتح صفحة التسجيل بياخد ملكية كاملة على
          نفس البيانات. الإصلاح: إما قفل التسجيل العام، أو الدور الافتراضي يبقى{' '}
          <code className="ltr-num font-mono">member</code> وتنضاف سياسات بتقرا الدور.
        </Callout>
      </RevealBlock>

      {members.length === 0 ? (
        <Card>
          <CardHead title={t('team.stat.members')} />
          {/* Not a "no data yet" state: `profiles` is a required read and the
              signed-in user always has a row. An empty list means rows were
              dropped at the boundary, and the copy says so. */}
          <Empty
            icon="team"
            headline="مفيش أعضاء ظاهرين"
            body="كل صف في profiles لازم يكون له بريد صالح — الصفوف الناقصة بتتشال قبل العرض. الإصلاح في قاعدة البيانات، مش من هنا."
          />
        </Card>
      ) : (
        <RevealGroup className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {members.map((m) => (
            /* `flex` on the item is what lets the card's own `flex-1` equalise
               heights across the row — the grid cell stretches, the card fills. */
            <RevealItem key={m.id} className="flex">
              <LinkCard href={`/team/${m.id}`} label={m.name} className="gap-3">
                <span className="flex items-center gap-3">
                  <Avatar name={m.name} size={38} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-card font-semibold">{m.name}</span>
                    <span className="ltr-num block truncate font-mono text-mono-sm text-ink-500">{m.email}</span>
                  </span>
                </span>

                <span className="flex flex-wrap items-center gap-2">
                  <StatusPill
                    tone={m.role === 'owner' ? 'info' : 'neutral'}
                    icon={m.role === 'owner' ? 'shield' : 'eye'}
                  >
                    {t(m.role === 'owner' ? 'role.owner' : 'role.member')}
                  </StatusPill>
                </span>

                <span className="mt-auto flex flex-wrap items-baseline gap-x-2 border-t border-ink-150 pt-3 text-xs text-ink-500">
                  <span>
                    {t('team.joined')} {fullDate(m.joinedAt, locale)}
                  </span>
                  <span aria-hidden>·</span>
                  {/* `lastSeen` is nullable and nothing fills it, so the null
                      branch must not imply a session that was never recorded. */}
                  <span>{m.lastSeen ? t('team.lastSeen', { t: since(m.lastSeen, locale) }) : 'لم يُشاهد'}</span>
                </span>
              </LinkCard>
            </RevealItem>
          ))}
        </RevealGroup>
      )}

      <RevealBlock>
        <Card>
          <CardHead title={t('team.permissions')} sub="النموذج المقصود" />
          <dl>
            <KV k={t('role.owner')} v={t('team.perm.owner')} />
            <KV k={t('role.member')} v={t('team.perm.member')} />
          </dl>

          <p className="mt-3 flex items-start gap-2 text-xs leading-relaxed text-ink-500">
            <Icon name="lock" size={13} className="mt-[2px] shrink-0" />
            <span>
              المفروض فعلًا هو الفصل بين المؤسسات: كل جدول عليه RLS بشرط{' '}
              <code className="ltr-num font-mono">org_id</code>، والخزنة مسحوبة الصلاحيات من{' '}
              <code className="ltr-num font-mono">anon</code> و<code className="ltr-num font-mono">authenticated</code> —
              حتى JWT مسروق بيرجّع 401 عليها، مش صف واحد. لكن مفيش سياسة واحدة بتقرا{' '}
              <code className="ltr-num font-mono">profiles.role</code>، فالجدول اللي فوق نموذج مقصود مش قيد منفّذ.
            </span>
          </p>

          {/* Replaces the source's invite button: the registry already owns the
              sentence, so the page cannot drift from it. */}
          <CapabilityNote id="team.invite" className="mt-3" />
        </Card>
      </RevealBlock>
    </>
  );
}

/** one cell of the head strip — the eyebrow/stat ladder used on /overview */
function Stat({ k, v, d, tone }: { k: string; v: ReactNode; d?: string; tone?: 'warn' }) {
  return (
    <div className="min-w-0">
      <dt className="eyebrow">{k}</dt>
      <dd>
        <p
          className={cn(
            'mt-2 truncate text-stat font-bold tabular-nums',
            tone === 'warn' ? 'text-warning-ink' : 'text-ink-900',
          )}
        >
          {v}
        </p>
        {d ? <p className="mt-1 truncate text-xs text-ink-500">{d}</p> : null}
      </dd>
    </div>
  );
}

/** a labelled line inside a card — the dotted rule is the separator, not a box */
function KV({ k, v }: { k: string; v: ReactNode }) {
  return (
    <div className="rule-dotted flex items-baseline justify-between gap-4 py-[7px]">
      <dt className="shrink-0 text-xs text-ink-500">{k}</dt>
      <dd className="min-w-0 text-end text-xs font-medium leading-relaxed text-ink-900">{v}</dd>
    </div>
  );
}
