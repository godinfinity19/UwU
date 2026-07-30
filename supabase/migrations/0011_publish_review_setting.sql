-- 0011 — make "must a human approve before publishing?" a SETTING instead of a
-- hard-coded rule.
--
-- Background: `evaluatePublishGuard` refused any clip that was not `approved`,
-- and its own comment called that "the rule with no setting attached". Meanwhile
-- `publishClipToTargets` allowed a draft through — so the guard and the action
-- disagreed, and the answer to "can I publish a draft?" depended on which door
-- you came in by. The owner's decision is that it should be a switch, surfaced on
-- its own page next to the clips it governs, rather than either hard-coded answer.
--
-- DEFAULT false = review required. That is the safe end, and it matches the
-- product's own declared first rule in `app/src/lib/types.ts`:
--   'مراجعة بشرية. القاعدة الأولى: مفيش نشر بدون موافقة إنسان.'
-- An existing workspace therefore keeps the stricter behaviour until the owner
-- deliberately turns it off, which is the direction a safety switch should fail.

alter table public.settings
  add column if not exists allow_publish_without_review boolean not null default false;

comment on column public.settings.allow_publish_without_review is
  'When true, a clip may be published straight from draft (no human approval step). Read by evaluatePublishGuard and enforced again server-side in publishClipToTargets.';
