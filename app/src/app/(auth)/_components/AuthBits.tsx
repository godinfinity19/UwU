'use client';

import { motion } from 'framer-motion';
import { useEffect, useState, type ReactNode } from 'react';
import { useFormStatus } from 'react-dom';

import { googleOAuthAction } from '../login/actions';
import { Icon, Logomark } from '@/components/ui/Icon';
import { inputClass } from '@/components/ui/Modal';
import { useMascot } from '@/components/uwu/useMascot';
import { cn } from '@/lib/cn';
import { engineNameParams } from '@/lib/engines/names';
import { usePrefs } from '@/lib/prefs';

/**
 * Crisp 42px input class for auth screens — matches the exact height and
 * 10px (`rounded-in`) radius of Google OAuth and the primary submit button.
 */
export const authInputClass = cn(
  inputClass,
  'h-[42px] rounded-in border-ink-900/[0.08] bg-white/60 px-3.5 text-body text-ink-900 backdrop-blur-glass transition-colors placeholder:text-ink-400 hover:border-ink-900/[0.16] focus:border-brand-500 focus:bg-white/90',
);

export function AuthHeaderBar({ mainSiteUrl }: { mainSiteUrl: string }) {
  const { locale, setLocale } = usePrefs();
  const isAr = locale === 'ar';

  return (
    <header className="relative z-10 flex items-center justify-between gap-3">
      <a
        href={mainSiteUrl}
        className="group inline-flex items-center gap-2.5 rounded-in focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-600"
      >
        <Logomark size={34} />
        <div className="flex flex-col">
          <span className="text-sub font-bold leading-none tracking-tight text-ink-900">
            UwUMat9
          </span>
          <span className="mt-1 text-xs leading-none text-ink-500">
            {isAr ? 'سمسار الأتمتة' : 'The automation broker'}
          </span>
        </div>
      </a>

      <div className="flex items-center gap-2">
        {/* Segmented EN / عربي language switcher */}
        <div
          role="group"
          aria-label="Language switcher"
          className="inline-flex h-[32px] items-center rounded-pill border border-white/70 bg-white/55 p-0.5 shadow-hair backdrop-blur-glass"
        >
          <button
            type="button"
            onClick={() => setLocale('en')}
            aria-pressed={!isAr}
            className={cn(
              'h-full rounded-pill px-2.5 text-xs font-semibold transition-colors',
              !isAr ? 'bg-ink-900 text-white' : 'text-ink-600 hover:text-ink-900',
            )}
          >
            EN
          </button>
          <button
            type="button"
            onClick={() => setLocale('ar')}
            aria-pressed={isAr}
            className={cn(
              'h-full rounded-pill px-2.5 text-xs font-semibold transition-colors',
              isAr ? 'bg-ink-900 text-white' : 'text-ink-600 hover:text-ink-900',
            )}
          >
            عربي
          </button>
        </div>

        <a
          href={mainSiteUrl}
          className="inline-flex h-[32px] items-center gap-1.5 rounded-pill border border-white/70 bg-white/55 px-3.5 text-xs font-medium text-ink-700 shadow-hair backdrop-blur-glass transition-colors hover:bg-white/80 hover:text-ink-900"
        >
          <span>{isAr ? 'الموقع الرئيسي' : 'Main Website'}</span>
          <Icon name="arrow-up-right" size={13} />
        </a>
      </div>
    </header>
  );
}

export function AuthFooterBar({ mainSiteUrl }: { mainSiteUrl: string }) {
  const { locale } = usePrefs();
  const isAr = locale === 'ar';

  return (
    <footer className="relative z-10 flex flex-wrap items-center justify-between gap-3 text-xs text-ink-500">
      <div className="flex items-center gap-1.5">
        <Icon name="shield" size={14} className="text-success-ink" />
        <span>
          {isAr ? 'اعتماداتك مشفّرة بـ AES-256-GCM وجلساتك آمنة' : 'Credentials encrypted with AES-256-GCM · secure sessions'}
        </span>
      </div>
      <div className="flex items-center gap-4">
        <a href={`${mainSiteUrl}/terms`} className="hover:text-ink-900 hover:underline">
          {isAr ? 'الشروط والأحكام' : 'Terms of Service'}
        </a>
        <a href={`${mainSiteUrl}/privacy`} className="hover:text-ink-900 hover:underline">
          {isAr ? 'سياسة الخصوصية' : 'Privacy Policy'}
        </a>
      </div>
    </footer>
  );
}

/**
 * The side panel (`lg:`): a glass pane on the cloud field that says what the
 * product does in three honest lines. No channel logos, no claims the
 * dashboard behind it cannot keep.
 */
export function AuthAsidePanel() {
  const { locale } = usePrefs();
  const isAr = locale === 'ar';
  const names = engineNameParams(locale);
  const points = isAr
    ? [
        ['engine', 'اربط محرّكك', `حسابك على ${names.builtOr} اليوم، ثم ${names.soon}`],
        ['branch', 'ثبّت مسار عمل', 'من الكتالوج، أو نبنيه معك'],
        ['history', 'راقبه يعمل', 'التشغيلات تُزامَن بحالتها وتوقيتها — لا بياناتها'],
      ]
    : [
        ['engine', 'Connect your engine', `Your own ${names.builtOr} today; ${names.soon} next`],
        ['branch', 'Install a workflow', 'From the catalogue, or built with you'],
        ['history', 'Watch it run', 'Runs sync with status and timing — never the data inside'],
      ];

  return (
    <aside aria-hidden className="relative hidden overflow-hidden lg:flex lg:flex-col lg:justify-center lg:p-10">
      <div className="sheet relative mx-auto w-full max-w-[460px] rounded-canvas p-8">
        <div className="flex items-center gap-3">
          <Logomark size={40} />
          <div>
            <p className="text-card font-semibold text-ink-900">UwUMat9</p>
            <p className="eyebrow">{isAr ? 'سمسار الأتمتة' : 'The automation broker'}</p>
          </div>
        </div>

        <h2 className="mt-7 text-hero font-semibold tracking-tight text-ink-900">
          {isAr ? 'اربط محرّكًا. ثبّت مسارًا. راقبه يعمل.' : 'Connect an engine. Install a workflow. Watch it run.'}
        </h2>
        <p className="mt-2 text-body leading-relaxed text-ink-500">
          {isAr
            ? 'من غير ما تفهم nodes ولا HTTP ولا APIs — لوحة تحكّم بسيطة لكل مسار وهو شغّال.'
            : 'Without nodes, HTTP or APIs — a simple control panel for every workflow while it runs.'}
        </p>

        <ol className="mt-6 flex flex-col gap-3">
          {points.map(([icon, title, sub], i) => (
            <motion.li
              key={title}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.12 + i * 0.08, duration: 0.42, ease: [0.32, 0.72, 0, 1] }}
              className="glass-tile flex items-start gap-3 rounded-card p-3.5"
            >
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-white text-brand-600 shadow-hair">
                <Icon name={icon === 'engine' ? 'engine' : icon === 'branch' ? 'branch' : 'history'} size={16} />
              </span>
              <span>
                <span className="block text-body font-semibold text-ink-900">{title}</span>
                <span className="mt-[2px] block text-xs leading-relaxed text-ink-500">{sub}</span>
              </span>
            </motion.li>
          ))}
        </ol>
      </div>
    </aside>
  );
}

export function AuthMascotBadge({
  subtitle,
  subtitleEn,
}: {
  subtitle?: string;
  subtitleEn?: string;
}) {
  const mascot = useMascot('welcome');
  const { locale } = usePrefs();
  const isAr = locale === 'ar';

  const defaultCopy = {
    label: isAr ? 'جاهز للدخول' : 'Ready to sign in',
    dot: 'bg-success-lift',
  };
  const statusCopy: Record<string, { label: string; dot: string }> = {
    welcome: defaultCopy,
    working: {
      label: isAr ? 'جارٍ التحقق وتأمين الجلسة…' : 'Verifying credentials & securing session…',
      dot: 'bg-brand-500',
    },
    login: {
      label: isAr ? 'تم التحقق بنجاح — أهلًا بك!' : 'Verified — welcome back!',
      dot: 'bg-success-lift',
    },
    email: {
      label: isAr ? 'راجع صندوق الوارد في بريدك الإلكتروني' : 'Check your email inbox to continue',
      dot: 'bg-info-lift',
    },
    problem: {
      label: isAr
        ? 'يرجى التحقق من البيانات والمحاولة مجددًا'
        : 'Please check your details and try again',
      dot: 'bg-critical-lift',
    },
  };

  const active = statusCopy[mascot.state] ?? defaultCopy;
  const customSubtitle = isAr ? subtitle : (subtitleEn ?? subtitle);
  const displayLabel = customSubtitle ?? active.label;

  return (
    <div className="mb-3 flex flex-col items-center text-center">
      <div className="inline-flex items-center gap-1.5 rounded-pill border border-ink-150 bg-paper px-3 py-1 text-xs font-medium text-ink-700">
        <span className={cn('h-2 w-2 rounded-full', active.dot)} />
        <span>{displayLabel}</span>
      </div>
    </div>
  );
}

/**
 * Google OAuth button wired to `googleOAuthAction` (Supabase OAuth PKCE).
 * `next` is the page the sign-in started from; the action re-checks it.
 */
export function GoogleOAuthButton({
  label,
  labelEn,
  next,
}: {
  label?: string;
  labelEn?: string;
  next?: string;
}) {
  const { locale } = usePrefs();
  const isAr = locale === 'ar';
  const resolved = isAr
    ? (label ?? 'المتابعة باستخدام Google')
    : (labelEn ?? 'Continue with Google');

  return (
    <form action={googleOAuthAction} className="w-full">
      {next ? <input type="hidden" name="next" value={next} /> : null}
      <GoogleOAuthInnerButton label={resolved} isAr={isAr} />
    </form>
  );
}

function GoogleOAuthInnerButton({ label, isAr }: { label: string; isAr: boolean }) {
  const { pending } = useFormStatus();
  const mascot = useMascot('welcome');

  useEffect(() => {
    if (pending) {
      mascot.flash('working', 8000);
    }
  }, [pending, mascot]);

  return (
    <button
      type="submit"
      disabled={pending}
      aria-busy={pending}
      className="flex h-[42px] w-full items-center justify-center gap-2.5 rounded-full border border-white/70 bg-white/60 px-4 text-card font-semibold text-ink-900 shadow-hair backdrop-blur-glass transition-[background-color,transform] duration-150 ease-brand hover:bg-white/85 active:scale-[0.98] focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-600 disabled:cursor-not-allowed disabled:opacity-60"
    >
      {pending ? (
        <Icon name="spinner" size={18} className="animate-spin text-brand-500" />
      ) : (
        <GoogleLogo />
      )}
      <span>{pending ? (isAr ? 'جارٍ التحويل إلى Google…' : 'Redirecting to Google…') : label}</span>
    </button>
  );
}

function GoogleLogo() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path
        fill="#4285F4"
        d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.13-1.57.38-2.29V6.62H1.29a11.99 11.99 0 0 0 0 10.76l3.98-3.09Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96Z"
      />
    </svg>
  );
}

/**
 * Symmetrical divider between OAuth and email/password forms.
 * Uses two `flex-1` hairlines so the text is always dead-center in both LTR and RTL.
 */
export function AuthDivider({ text, textEn }: { text?: string; textEn?: string }) {
  const { locale } = usePrefs();
  const isAr = locale === 'ar';
  const resolved = isAr ? (text ?? 'أو عبر البريد الإلكتروني') : (textEn ?? 'or continue with email');

  return (
    <div className="my-4 flex items-center gap-3">
      <span className="h-px flex-1 bg-ink-200/80" />
      <span className="shrink-0 text-xs font-medium text-ink-500">
        {resolved}
      </span>
      <span className="h-px flex-1 bg-ink-200/80" />
    </div>
  );
}

/** a password field with a real reveal toggle and optional header action (e.g. Forgot password?) */
export function PasswordField({
  label,
  name,
  autoComplete,
  hint,
  placeholder = '••••••••',
  labelEnd,
}: {
  label: string;
  name: string;
  autoComplete: string;
  hint?: string;
  placeholder?: string;
  labelEnd?: ReactNode;
}) {
  const [shown, setShown] = useState(false);
  const { locale } = usePrefs();
  const isAr = locale === 'ar';

  return (
    <label className="block">
      <span className="mb-1.5 flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-ink-800">{label}</span>
        {labelEnd}
      </span>
      <span className="relative block">
        <input
          name={name}
          type={shown ? 'text' : 'password'}
          autoComplete={autoComplete}
          placeholder={placeholder}
          required
          className={cn(authInputClass, 'pe-10 text-start')}
        />
        <button
          type="button"
          onClick={() => setShown((s) => !s)}
          aria-pressed={shown}
          aria-label={
            shown
              ? isAr
                ? 'إخفاء كلمة السر'
                : 'Hide password'
              : isAr
                ? 'إظهار كلمة السر'
                : 'Show password'
          }
          className="absolute end-1.5 top-1/2 grid h-[30px] w-[30px] -translate-y-1/2 place-items-center rounded-sm text-ink-500 transition-colors duration-150 ease-brand hover:bg-ink-100/60 hover:text-ink-900"
        >
          <Icon name="eye" size={16} />
        </button>
      </span>
      {hint ? <span className="mt-1.5 block text-xs leading-relaxed text-ink-500">{hint}</span> : null}
    </label>
  );
}

/**
 * Clean auth field wrapper with crisp label weight matching `PasswordField`.
 */
export function AuthField({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-xs font-semibold text-ink-800">{label}</span>
      {children}
      {hint ? <span className="mt-1.5 block text-xs leading-relaxed text-ink-500">{hint}</span> : null}
    </label>
  );
}

/**
 * The submit button — matches the exact `rounded-in` (10px) geometry and `h-[42px]`
 * height of the inputs and Google OAuth button, with honest pending state.
 */
export function AuthSubmit({ label, pending }: { label: string; pending: string }) {
  const { pending: busy } = useFormStatus();
  const mascot = useMascot('welcome');

  useEffect(() => {
    if (busy) {
      mascot.flash('working', 6000);
    }
  }, [busy, mascot]);

  return (
    <button
      type="submit"
      aria-busy={busy}
      disabled={busy}
      className="inline-flex h-[42px] w-full items-center justify-center gap-2 rounded-full bg-brand-600 px-4 text-card font-semibold text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.28)] transition-[background-color,transform] duration-150 ease-brand hover:bg-brand-700 active:scale-[0.98] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600 disabled:cursor-not-allowed disabled:opacity-60"
    >
      {busy ? <Icon name="spinner" size={16} className="animate-spin text-brand-lift" /> : null}
      <span>{busy ? pending : label}</span>
    </button>
  );
}


