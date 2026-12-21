import 'server-only';

import { planView, type ErasurePlanView } from '@/app/(dashboard)/platform/erasure-plan';
import type { Locale } from '@/lib/i18n';
import type { ErasurePlan } from '@/lib/org/erasure';
import { platformCopy } from '@/lib/platform/copy';

/** A plan the platform page's erasure has read: one organization erased with what goes first, one left. */
const PLAN: ErasurePlan = {
  account: { id: 'a1111111-1111-4111-8111-111111111111', email: 'nora@shop.example.com' },
  organizations: [
    {
      id: '11111111-1111-4111-8111-111111111111',
      name: 'Nora Shop',
      fate: 'erase',
      connected: { publishing: 3, engines: 1, clipFiles: 128, servers: 0 },
    },
    { id: '22222222-2222-4222-8222-222222222222', name: 'Partners', fate: 'leave', connected: null },
  ],
};

/** The administrator the preview stands for, who is not the account above. */
const ADMIN = 'f0000000-0000-4000-8000-000000000001';

/** The erasure card's plan, in the preview's language, through the words the action itself uses. */
export function previewErasure(locale: Locale): ErasurePlanView {
  return planView(platformCopy(locale).erasure, PLAN, ADMIN, 'preview-reading');
}
