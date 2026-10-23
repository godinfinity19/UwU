'use client';

import { useState, useTransition } from 'react';

import { updateOrg } from '@/lib/org/actions';
import { can, type MemberRole, type OrgSummary } from '@/lib/org/types';
import { OrgMark } from '@/components/shell/OrgSwitcher';
import { Card } from '@/components/ui/Card';

const ROLE_LABEL_EN: Record<MemberRole, string> = {
  owner: 'Owner',
  admin: 'Admin',
  member: 'Member',
  viewer: 'Viewer',
};

/**
 * The organization — the tenant, not the person.
 *
 * ## The permission model, made visible
 *
 * The fields are disabled for a role that cannot rename the org, and the server
 * action refuses the same case. Both read `can()` from `lib/org/types.ts`, which
 * is the single grants table — the UI hiding a control the server would allow
 * (or showing one it refuses) is how permission systems become folklore.
 *
 * Migration 0014 added the second level: `can_administer_org(id)` gates the
 * `update` policy on `organizations`, so a member who forges the request is
 * refused by Postgres and not only by this disabled field. What remains is a
 * duplication to keep in step — the grants table here and the SQL predicate
 * there are two expressions of one rule.
 */
export function OrgForm({ org, role }: { org: OrgSummary; role: MemberRole }) {
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [pending, start] = useTransition();
  const editable = can(role, 'org.rename');

  return (
    <Card>
      <form
        className="flex flex-col gap-4"
        action={(fd) =>
          start(async () => {
            setResult(await updateOrg(fd));
          })
        }
      >
        <header className="flex items-center gap-3">
          <OrgMark org={org} size={46} />
          <div className="min-w-0 flex-1">
            <h2 className="text-sub font-semibold">{org.name}</h2>
            <p className="ltr-num truncate font-mono text-mono-lg text-ink-500">
              @{org.slug} · {org.memberCount} {org.memberCount === 1 ? 'member' : 'members'}
            </p>
          </div>
          <span className="shrink-0 rounded-full bg-ink-100 px-[9px] py-[3px] font-mono text-mono-lg text-ink-600">
            Your role: {ROLE_LABEL_EN[role]}
          </span>
        </header>

        <div className="grid gap-4 sm:grid-cols-2">
          <label className="flex flex-col gap-1">
            <span className="eyebrow">Organization Name</span>
            <input
              name="name"
              required
              disabled={!editable}
              minLength={2}
              maxLength={80}
              defaultValue={org.name}
              className="h-[38px] rounded-in border border-ink-200 bg-white px-3 text-body outline-none focus:border-brand-500 disabled:bg-ink-50 disabled:text-ink-500"
            />
          </label>

          <label className="flex flex-col gap-1">
            <span className="eyebrow">Organization Slug</span>
            <input
              name="slug"
              dir="ltr"
              disabled={!editable}
              defaultValue={org.slug}
              pattern="[a-z0-9][a-z0-9\-]{1,38}[a-z0-9]"
              className="ltr-num h-[38px] rounded-in border border-ink-200 bg-white px-3 font-mono text-mono-lg outline-none focus:border-brand-500 disabled:bg-ink-50 disabled:text-ink-500"
            />
          </label>
        </div>

        {editable ? (
          <div className="flex items-center gap-3">
            <button
              type="submit"
              disabled={pending}
              className="h-[38px] rounded-in bg-ink-900 px-5 text-body font-medium text-white transition-opacity duration-150 disabled:opacity-60"
            >
              {pending ? 'Saving…' : 'Save Organization'}
            </button>
            {result ? (
              <p className={result.ok ? 'text-body text-success-ink' : 'text-body text-critical-ink'}>
                {result.message}
              </p>
            ) : null}
          </div>
        ) : (
          <p className="rounded-in bg-ink-50 px-3 py-2 text-xs leading-relaxed text-ink-600">
            Only the organization owner can edit organization details. Your current role is &ldquo;{ROLE_LABEL_EN[role]}&rdquo;.
          </p>
        )}

        {/* Was a warning; 0014 made it false. Kept as a statement of fact rather
            than deleted, because "who can change this, and where is that
            decided" is worth answering on a form that changes a whole agency. */}
        <p className="rounded-in border border-info-line bg-info-wash px-3 py-2 text-xs leading-relaxed text-info-ink">
          This permission is enforced directly in the database, not just in the UI: the RLS update policy on the
          organizations table rejects any request unless the caller holds the Owner or Admin role.
        </p>
      </form>
    </Card>
  );
}
