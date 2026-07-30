import type { Metadata } from 'next';
import Link from 'next/link';


import { Field, inputClass } from '@/components/ui/Modal';

export const metadata: Metadata = { title: 'استعادة كلمة السر' };

export default function ForgotPage() {
  return (
    <>
      <p className="eyebrow">استعادة</p>
      <h1 className="mt-2 text-page font-semibold tracking-tight">نرجّعلك الدخول</h1>
      <p className="mt-2 max-w-[38ch] text-body leading-relaxed text-ink-500">
        اكتب إيميلك ونبعتلك لينك يخلّيك تحدّد كلمة سر جديدة.
      </p>

      <form className="mt-8 flex flex-col gap-5">
        <Field label="الإيميل">
          <input disabled name="email" type="email" autoComplete="email" placeholder="you@studio.com" required className={inputClass} />
        </Field>

        {/* Deliberately inert. Wiring this needs resetPasswordForEmail AND a page to
            set the new password; half of that flow mails a link to a dead URL. */}
          <button
            type="button"
            disabled
            className="btn-pop w-full cursor-not-allowed opacity-50"
          >
            لسه مش متاح
          </button>
          <p role="note" className="rounded-in border border-warning-line bg-warning-wash p-3 text-xs leading-relaxed text-warning-ink">
            استعادة كلمة السر لسه مش مركّبة في النظام. لو مش قادر تدخل، استخدم
            «الدخول برابط على الإيميل» من صفحة تسجيل الدخول — بيوصّلك لحسابك من غير
            كلمة سر.
          </p>

        {/*
          The copy says "if there is an account" deliberately. A reset screen that
          answers "this email is not registered" tells anyone who asks which
          addresses have accounts here, so the message is identical either way.
        */}
        <p className="text-xs leading-relaxed text-ink-500">
          لو فيه حساب على الإيميل ده، هيوصلك لينك في دقيقة. اللينك صالح ساعة واحدة، ومرة واحدة بس.
        </p>
      </form>

      <p className="mt-6 text-body text-ink-500">
        فكرتها؟{' '}
        <Link href="/login" className="font-medium text-brand-600 hover:text-brand-700">
          ارجع لتسجيل الدخول
        </Link>
      </p>
    </>
  );
}
