'use client';

import { motion } from 'framer-motion';
import Image from 'next/image';
import { useEffect, useState, type ReactNode } from 'react';
import { useFormStatus } from 'react-dom';

import { googleOAuthAction } from '../login/actions';
import { PLATFORM_MARKS } from '@/app/_site/content';
import { PlatformGlyph } from '@/app/_site/PlatformMarks';
import { Icon, Logomark } from '@/components/ui/Icon';
import { inputClass } from '@/components/ui/Modal';
import { useMascot } from '@/components/uwu/useMascot';
import { cn } from '@/lib/cn';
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
            {isAr ? 'استوديو الأتمتة والمحتوى الذكي' : 'AI Content & Automation Studio'}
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
          {isAr
            ? 'محمي بتشفير AES-256-GCM وبروتوكول OAuth 2.0 PKCE'
            : 'AES-256-GCM Vault & OAuth 2.0 PKCE Security'}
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
 * The dark showcase side panel (`lg:`) featuring the monumental animated UwUMat9
 * brand logo centerpiece with orbital rings, levitation, and 4-point starlight.
 */
export function AuthAsidePanel() {
  const { locale } = usePrefs();
  const isAr = locale === 'ar';

  return (
    <aside
      aria-hidden
      className="on-ink relative hidden overflow-hidden bg-ink-900 lg:flex lg:flex-col lg:justify-between lg:p-10"
      style={{ backgroundColor: '#0E0D10' }}
    >
      {/* Ambient warm persimmon + subtle gold/cobalt radial aura (no white fade) */}
      <span
        aria-hidden
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'radial-gradient(65% 55% at 50% 42%, rgba(217,84,43,0.22), transparent 70%), radial-gradient(55% 45% at 80% 10%, rgba(255,138,92,0.14), transparent 65%), radial-gradient(55% 45% at 15% 90%, rgba(107,166,232,0.12), transparent 68%)',
        }}
      />
      <span aria-hidden className="pat-cut pointer-events-none absolute inset-0 opacity-30" />

      {/* Monumental Animated Brand Logo Centerpiece */}
      <div className="relative z-10 my-auto flex flex-col items-center justify-center py-6 text-center">
        <div
          className="relative flex items-center justify-center"
          style={{ width: 300, height: 300 }}
        >
          {/* Breathing warm radial core aura */}
          <motion.span
            aria-hidden
            animate={{
              scale: [0.9, 1.08, 0.9],
              opacity: [0.55, 0.9, 0.55],
            }}
            transition={{
              duration: 5.2,
              repeat: Infinity,
              ease: 'easeInOut',
            }}
            className="pointer-events-none absolute rounded-full"
            style={{
              width: 240,
              height: 240,
              background:
                'radial-gradient(circle, rgba(255,138,92,0.34) 0%, rgba(217,84,43,0.16) 48%, transparent 74%)',
              filter: 'blur(18px)',
            }}
          />

          {/* Outer rotating orbital ring (284px) with satellite light nodes */}
          <motion.div
            aria-hidden
            animate={{ rotate: 360 }}
            transition={{ duration: 24, repeat: Infinity, ease: 'linear' }}
            className="pointer-events-none absolute rounded-full border border-white/10"
            style={{ width: 284, height: 284 }}
          >
            {/* Top-right glowing persimmon satellite */}
            <span
              className="absolute rounded-full bg-brand-lift"
              style={{
                width: 9,
                height: 9,
                top: 34,
                right: 34,
                boxShadow: '0 0 16px 4px rgba(255, 138, 92, 0.85)',
              }}
            />
            {/* Bottom-left soft gold satellite */}
            <span
              className="absolute rounded-full"
              style={{
                width: 7,
                height: 7,
                bottom: 36,
                left: 36,
                backgroundColor: '#FFE0C2',
                boxShadow: '0 0 14px 3px rgba(255, 224, 194, 0.7)',
              }}
            />
          </motion.div>

          {/* Middle counter-rotating etched ring (232px) */}
          <motion.div
            aria-hidden
            animate={{ rotate: -360 }}
            transition={{ duration: 32, repeat: Infinity, ease: 'linear' }}
            className="pointer-events-none absolute rounded-full border border-dashed border-white/15"
            style={{ width: 232, height: 232 }}
          />

          {/* Floating 4-point star sparkles echoing the logo's star cutout */}
          <motion.svg
            viewBox="0 0 24 24"
            width={22}
            height={22}
            aria-hidden
            animate={{
              y: [0, -8, 0],
              scale: [0.85, 1.18, 0.85],
              opacity: [0.6, 1, 0.6],
            }}
            transition={{ duration: 3.4, repeat: Infinity, ease: 'easeInOut' }}
            className="pointer-events-none absolute text-brand-lift"
            style={{ top: 22, right: 48 }}
          >
            <path
              fill="currentColor"
              d="M12 1.5C13.1 7.6 16.4 10.9 22.5 12C16.4 13.1 13.1 16.4 12 22.5C10.9 16.4 7.6 13.1 1.5 12C7.6 10.9 10.9 7.6 12 1.5Z"
            />
          </motion.svg>

          <motion.svg
            viewBox="0 0 24 24"
            width={16}
            height={16}
            aria-hidden
            animate={{
              y: [0, 7, 0],
              scale: [1, 0.8, 1],
              opacity: [0.45, 0.95, 0.45],
            }}
            transition={{ duration: 4.1, repeat: Infinity, ease: 'easeInOut', delay: 1.1 }}
            className="pointer-events-none absolute"
            style={{ bottom: 28, left: 42, color: '#FFE0C2' }}
          >
            <path
              fill="currentColor"
              d="M12 1.5C13.1 7.6 16.4 10.9 22.5 12C16.4 13.1 13.1 16.4 12 22.5C10.9 16.4 7.6 13.1 1.5 12C7.6 10.9 10.9 7.6 12 1.5Z"
            />
          </motion.svg>

          {/* Sculpted 3D Squircle Emblem Pedestal (188px) with entrance + levitation */}
          <motion.div
            initial={{ scale: 0.76, opacity: 0, y: 18 }}
            animate={{
              scale: 1,
              opacity: 1,
              y: [0, -10, 0],
              rotateZ: [0, 1.4, -1.4, 0],
            }}
            transition={{
              scale: { duration: 0.7, ease: [0.22, 1, 0.36, 1] },
              opacity: { duration: 0.55 },
              y: { duration: 5.6, repeat: Infinity, ease: 'easeInOut' },
              rotateZ: { duration: 7.2, repeat: Infinity, ease: 'easeInOut' },
            }}
            className="relative flex items-center justify-center border border-white/15 bg-ink-850"
            style={{
              width: 188,
              height: 188,
              borderRadius: 44,
              background:
                'radial-gradient(120% 120% at 30% 18%, #231F26 0%, #141318 58%, #0E0D10 100%)',
              boxShadow:
                '0 28px 60px -12px rgba(0, 0, 0, 0.75), 0 0 44px -8px rgba(217, 84, 43, 0.32), inset 0 1.5px 1px rgba(255, 255, 255, 0.22), inset 0 -4px 12px rgba(0, 0, 0, 0.65)',
            }}
          >
            {/* Top specular dome highlight */}
            <span
              aria-hidden
              className="pointer-events-none absolute inset-x-4 top-2 h-12 rounded-t-card"
              style={{
                borderRadius: 32,
                background:
                  'linear-gradient(180deg, rgba(255, 255, 255, 0.12) 0%, rgba(255, 255, 255, 0) 100%)',
              }}
            />

            {/* The Giant UwUMat9 Master Logo */}
            <motion.div
              animate={{ scale: [1, 1.045, 1] }}
              transition={{ duration: 5.6, repeat: Infinity, ease: 'easeInOut' }}
              className="relative flex items-center justify-center"
            >
              <Image
                src="/brand/logo.png"
                alt="UwUMat9"
                width={138}
                height={138}
                priority
                draggable={false}
                className="select-none object-contain"
                style={{
                  filter: 'drop-shadow(0 12px 24px rgba(217, 84, 43, 0.38))',
                }}
              />
            </motion.div>
          </motion.div>
        </div>

        {/* Centered Brand Headline & Universal Automation Broker Positioning */}
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6, delay: 0.15 }}
          className="mt-4 max-w-[44ch]"
        >
          <span className="inline-block font-mono text-xs font-semibold uppercase tracking-widest text-brand-lift">
            UwUMat9
          </span>
          <h2 className="mt-2 text-hero font-bold leading-tight tracking-tight text-white">
            {isAr
              ? 'سمسار الأتمتة الذكي لكل فكرة تخطر ببالك'
              : 'The Intelligent Broker for Every Automation You Imagine'}
          </h2>
          <p className="mt-3 text-body leading-relaxed text-white/70">
            {isAr
              ? 'قُد وكلاء الذكاء الاصطناعي ومحركات الأتمتة العالمية والأنظمة السحابية من مركز قيادة واحد — وحوّل أي فكرة أو عملية معقدة إلى منظومة تعمل ذاتيًا بلا حدود.'
              : 'Orchestrate autonomous AI agents, multi-engine workflows, cloud APIs, and cross-network pipelines from one cognitive command center — turning any idea into self-running reality.'}
          </p>
        </motion.div>
      </div>

      {/* Bottom Connected Ecosystem & Channels Bar */}
      <div className="relative z-10 flex flex-wrap items-center justify-between gap-3 rounded-card border border-white/10 bg-ink-850 px-5 py-3.5">
        <span className="text-xs font-medium text-white/70">
          {isAr
            ? 'أتمتة شاملة للأنظمة والوكلاء وقنوات النشر:'
            : 'Universal orchestration across AI, APIs & channels:'}
        </span>
        <div className="flex items-center gap-2">
          {PLATFORM_MARKS.map((mark) => (
            <span
              key={mark.key}
              title={mark.label}
              className="grid h-8 w-8 place-items-center rounded-in border border-white/15 bg-ink-900 text-white"
            >
              <PlatformGlyph mark={mark} size={15} />
            </span>
          ))}
        </div>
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
    label: isAr ? 'جاهز لتسجيل الدخول الآمن' : 'Ready for secure sign-in',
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
 */
export function GoogleOAuthButton({
  label,
  labelEn,
}: {
  label?: string;
  labelEn?: string;
}) {
  const { locale } = usePrefs();
  const isAr = locale === 'ar';
  const resolved = isAr
    ? (label ?? 'المتابعة باستخدام Google')
    : (labelEn ?? 'Continue with Google');

  return (
    <form action={googleOAuthAction} className="w-full">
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


