import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';

import { LoginCard } from './login-card';
import { isSupabaseConfigured } from '@/lib/env';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { dashboardUrl } from '@/lib/urls';

export const metadata: Metadata = { title: 'تسجيل الدخول' };

export const dynamic = 'force-dynamic';

/**
 * Sign-in, in the product's own frame (`(auth)/layout.tsx` supplies the two
 * panels, the wordmark and the ink side).
 *
 * ⚠️ No `<Suspense>` here, deliberately. The previous version wrapped the form in
 * one because the form read `useSearchParams()`; on the live server that boundary
 * never resolved and the served HTML left the whole form parked in a hidden div,
 * so the page rendered blank. `LoginCard` reads no search params, so there is
 * nothing to suspend on — the form is in the first response, and it works before
 * a single byte of JavaScript arrives.
 */
export default async function LoginPage() {
  // Already signed in? Go to the dashboard. Uses the resilient server client so a
  // flaky auth check never bounces between /login and /overview.
  if (isSupabaseConfigured()) {
    const supabase = createSupabaseServerClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (user) redirect(`${dashboardUrl()}/overview`);
  }

  return (
    <>
      <p className="eyebrow">أهلًا بعودتك</p>
      <h1 className="mt-2 text-page font-semibold tracking-tight">سجّل دخولك</h1>
      <p className="mt-2 max-w-[38ch] text-body leading-relaxed text-ink-500">
        مركز أتمتة المحتوى — مقاطعك وجدولتك ومنصّاتك في مكان واحد.
      </p>

      {/* The one state this page cannot recover from itself: without the public
          Supabase keys there is no auth to attempt, and a form that silently
          fails is worse than a form that says why. */}
      {isSupabaseConfigured() ? null : (
        <p
          role="note"
          className="mt-6 rounded-in border border-warning-line bg-warning-wash p-3 text-xs leading-relaxed text-warning-ink"
        >
          الاتصال بـ Supabase غير مضبوط على هذا الخادم، فلا يمكن تسجيل الدخول. تحتاج{' '}
          <code className="ltr">NEXT_PUBLIC_SUPABASE_URL</code> و{' '}
          <code className="ltr">NEXT_PUBLIC_SUPABASE_ANON_KEY</code> وقت البناء.
        </p>
      )}

      <LoginCard />

      <p className="mt-6 text-body text-ink-500">
        نسيت كلمة السر؟{' '}
        <Link href="/forgot" className="font-medium text-brand-600 hover:text-brand-700">
          استعِد الدخول
        </Link>
      </p>

      <p className="mt-2 text-body text-ink-500">
        ليس لديك حساب؟{' '}
        <Link href="/signup" className="font-medium text-brand-600 hover:text-brand-700">
          أنشئ حسابًا جديدًا
        </Link>
      </p>
    </>
  );
}
