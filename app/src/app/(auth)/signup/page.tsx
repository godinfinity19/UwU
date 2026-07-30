import type { Metadata } from 'next';
import Link from 'next/link';

import { AuthSubmit, PasswordField } from '../_components/AuthBits';
import { SignupFormShell } from './signup-form-shell';
import { Field, inputClass } from '@/components/ui/Modal';

export const metadata: Metadata = { title: 'حساب جديد' };

export default function SignupPage() {
  return (
    <>
      <p className="eyebrow">ابدأ من هنا</p>
      <h1 className="mt-2 text-page font-semibold tracking-tight">اعمل حساب جديد</h1>
      <p className="mt-2 max-w-[38ch] text-body leading-relaxed text-ink-500">
        اربط منصّة واحدة على الأقل، وارفع أول فيديو — الباقي بيمشي لوحده.
      </p>

      <SignupFormShell className="mt-8 flex flex-col gap-5">
        <Field label="الاسم">
          <input name="name" autoComplete="name" placeholder="اسمك اللي هيظهر للفريق" required className={inputClass} />
        </Field>

        <Field label="الإيميل">
          <input name="email" type="email" autoComplete="email" placeholder="you@studio.com" required className={inputClass} />
        </Field>

        <PasswordField
          label="كلمة السر"
          name="password"
          autoComplete="new-password"
          placeholder="٨ حروف على الأقل"
          hint="لو بتستعمل مدير كلمات سر، سيبه يولّدها — دي أقوى حاجة تعملها لحسابك."
        />

        <label className="flex cursor-pointer items-start gap-3 text-body leading-relaxed text-ink-600">
          <input type="checkbox" name="terms" required className="mt-[3px] h-4 w-4 shrink-0 accent-brand-500" />
          <span>
            موافق على{' '}
            <Link href="/" className="font-medium text-brand-600 hover:text-brand-700">
              الشروط
            </Link>{' '}
            و
            <Link href="/" className="font-medium text-brand-600 hover:text-brand-700">
              سياسة الخصوصية
            </Link>
          </span>
        </label>

        <AuthSubmit label="اعمل الحساب" pending="بيتعمل…" />

        <p className="text-xs leading-relaxed text-ink-500">
          مش هنبعتلك أي إيميل تسويقي. بس اللي بيخصّ حسابك والتشغيلات.
        </p>
      </SignupFormShell>

      <p className="mt-6 text-body text-ink-500">
        عندك حساب؟{' '}
        <Link href="/login" className="font-medium text-brand-600 hover:text-brand-700">
          سجّل دخولك
        </Link>
      </p>
    </>
  );
}
