'use client'

import { useState } from 'react'
import { useFormState, useFormStatus } from 'react-dom'
import { ChevronDown, KeyRound, Loader2, LogIn, Unplug } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { SecretKey } from '@/lib/secrets'
import type { OAuthPlatform } from '@/lib/oauth'
import type { PlatformMeta, PlatformStatus } from '@/lib/platforms/types'
import { disconnectPlatform } from '@/app/(dashboard)/connections/platform-actions'
import { saveOAuthAppCredentials } from '@/app/(dashboard)/connections/oauth-actions'
import { PlatformIcon } from './platform-icons'

/**
 * OAuth connect surface for the four dashboard-OAuth platforms. It shows a
 * prominent "sign in with <platform>" button (a plain <a> — the start route
 * 302-redirects to the platform) and, once connected, a "connected" chip + a
 * disconnect button. Under an advanced disclosure it hosts the owner's one-time
 * App-credentials form (Client ID / Secret) that makes the button work.
 *
 * Why a local config map instead of importing OAUTH_PROVIDERS: the providers
 * module pulls server-only code (resilient-fetch → node:dns), so a client
 * component must not import it. We keep a small client-safe map here; the vault
 * keys are typed against SecretKey (type-only import) so a typo won't compile.
 */

type OAuthFieldConfig = {
  vaultKey: SecretKey
  labelAr: string
  placeholder: string
}

type OAuthUiConfig = {
  labelAr: string
  clientId: OAuthFieldConfig
  clientSecret: OAuthFieldConfig
}

// The redirect URI the owner must register in each platform's App console. The
// dashboard is the OAuth handler now (not n8n) — see registry.ts copy.
const REDIRECT_HINT = 'https://dashboard.uwumat9.com/auth/{platform}/callback'

const OAUTH_UI: Record<OAuthPlatform, OAuthUiConfig> = {
  tiktok: {
    labelAr: 'تسجيل الدخول بتيك توك',
    clientId: { vaultKey: 'tiktok_client_key', labelAr: 'Client Key', placeholder: 'aw…' },
    clientSecret: { vaultKey: 'tiktok_client_secret', labelAr: 'Client Secret', placeholder: '••••' },
  },
  youtube: {
    labelAr: 'تسجيل الدخول بيوتيوب',
    clientId: {
      vaultKey: 'youtube_oauth_client_id',
      labelAr: 'OAuth Client ID',
      placeholder: '…apps.googleusercontent.com',
    },
    clientSecret: { vaultKey: 'youtube_oauth_client_secret', labelAr: 'OAuth Client Secret', placeholder: 'GOCSPX-…' },
  },
  facebook: {
    labelAr: 'تسجيل الدخول بفيسبوك',
    clientId: { vaultKey: 'meta_app_id', labelAr: 'Meta App ID', placeholder: '1234567890' },
    clientSecret: { vaultKey: 'meta_app_secret', labelAr: 'Meta App Secret', placeholder: '••••' },
  },
  instagram: {
    labelAr: 'تسجيل الدخول بإنستجرام',
    // Instagram authenticates through the SAME Meta App as Facebook — same keys.
    clientId: { vaultKey: 'meta_app_id', labelAr: 'Meta App ID', placeholder: '1234567890' },
    clientSecret: { vaultKey: 'meta_app_secret', labelAr: 'Meta App Secret', placeholder: '••••' },
  },
  snapchat: {
    labelAr: 'تسجيل الدخول بسناب شات',
    clientId: { vaultKey: 'snapchat_client_id', labelAr: 'OAuth2 Client ID', placeholder: '……' },
    clientSecret: { vaultKey: 'snapchat_client_secret', labelAr: 'OAuth2 Client Secret', placeholder: '••••' },
  },
}

/** Type guard: is this platform one of the four dashboard-OAuth platforms? */
export function isOAuthPlatform(id: string): id is OAuthPlatform {
  return (
    id === 'tiktok' ||
    id === 'youtube' ||
    id === 'facebook' ||
    id === 'instagram' ||
    id === 'snapchat'
  )
}

/**
 * "Sign in with <platform>" — the violet primary gradient, like every other
 * primary CTA. The mark rides on currentColor so it stays white on the
 * gradient; the platform's own colour would fight the accent pair here.
 */
function SignInButton({ platform, label }: { platform: OAuthPlatform; label: string }) {
  return (
    <a
      href={`/api/connections/${platform}/oauth/start`}
      className="btn-pop flex min-h-[44px] w-full items-center justify-center gap-2.5 px-5 py-3 text-base"
    >
      <PlatformIcon platform={platform} className="h-5 w-5" />
      {label}
      <LogIn className="h-4 w-4 opacity-80" />
    </a>
  )
}

function DisconnectButton() {
  const { pending } = useFormStatus()
  return (
    <button
      type="submit"
      disabled={pending}
      onClick={(e) => {
        if (!confirm('قطع الاتصال ومسح توكن المنصة من الخزنة؟')) e.preventDefault()
      }}
      className="inline-flex min-h-11 items-center gap-1.5 rounded-button border border-danger/40 px-4 py-2 text-sm font-bold text-danger transition-colors hover:bg-danger-fill/10 disabled:opacity-50"
    >
      {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Unplug className="h-4 w-4" />}
      قطع الاتصال
    </button>
  )
}

function CredsSubmitButton() {
  const { pending } = useFormStatus()
  return (
    <button
      type="submit"
      disabled={pending}
      className="btn-pop inline-flex min-h-11 items-center gap-1.5 px-5 py-2.5 text-sm"
    >
      {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <KeyRound className="h-4 w-4" />}
      حفظ في الخزنة
    </button>
  )
}

function CredField({ platformId, field, isSet }: { platformId: OAuthPlatform; field: OAuthFieldConfig; isSet: boolean }) {
  return (
    <div>
      <div className="mb-2 flex items-center justify-between gap-2">
        <label htmlFor={`${platformId}-${field.vaultKey}`} className="text-sm font-medium text-fg">
          {field.labelAr}
        </label>
        {isSet && <span className="shrink-0 text-xs text-success">محفوظ ✓</span>}
      </div>
      <input
        id={`${platformId}-${field.vaultKey}`}
        name={field.vaultKey}
        type={field.vaultKey.includes('secret') ? 'password' : 'text'}
        placeholder={isSet ? '•••• اتركه فارغًا للإبقاء على المحفوظ' : field.placeholder}
        autoComplete="off"
        className="input-base ltr w-full text-sm"
      />
    </div>
  )
}

/** Owner-only advanced disclosure: enter the App's Client ID + Secret once. */
function DeveloperCreds({
  platformId,
  config,
  status,
  docsUrl,
}: {
  platformId: OAuthPlatform
  config: OAuthUiConfig
  status: PlatformStatus
  docsUrl: string
}) {
  const [open, setOpen] = useState(false)
  const [saveState, saveAction] = useFormState(saveOAuthAppCredentials, null)
  const redirectUri = REDIRECT_HINT.replace('{platform}', platformId)

  return (
    // Nested inside the drawer, so it takes the card material without a second
    // glowing ring.
    <div className="card card-static border-border/40 overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex min-h-11 w-full items-center justify-between gap-2 px-4 py-3 text-start text-sm font-medium text-muted transition-colors hover:text-fg"
      >
        <span className="inline-flex items-center gap-2">
          <KeyRound className="h-4 w-4 shrink-0" /> إعدادات المطوّر (مرة واحدة)
        </span>
        <ChevronDown className={cn('h-4 w-4 shrink-0 transition-transform', open && 'rotate-180')} />
      </button>

      {open && (
        <div className="border-t border-divider/25 p-4">
          <p className="mb-4 text-xs leading-relaxed text-muted">
            من كونسول التطبيق، اضبط الـ Redirect URI على:
            <code className="ltr mx-1 rounded-md border border-border/60 bg-card2/80 px-1.5 py-0.5 text-xs text-brand-dark">
              {redirectUri}
            </code>
            (وللتجربة محليًا: <span className="ltr">http://localhost:3000/auth/{platformId}/callback</span>) ثم الصق
            الـ Client ID و Secret هنا مرة واحدة.
          </p>
          <form action={saveAction} className="space-y-4">
            <input type="hidden" name="platform" value={platformId} />
            <CredField
              platformId={platformId}
              field={config.clientId}
              isSet={status.setKeys.includes(config.clientId.vaultKey)}
            />
            <CredField
              platformId={platformId}
              field={config.clientSecret}
              isSet={status.setKeys.includes(config.clientSecret.vaultKey)}
            />
            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <CredsSubmitButton />
              <a
                href={docsUrl}
                target="_blank"
                rel="noreferrer"
                className="text-xs text-brand-dark underline-offset-2 hover:underline"
              >
                وثائق المنصة ↗
              </a>
            </div>
            {saveState && (
              <p className={`text-sm ${saveState.ok ? 'text-success' : 'text-danger'}`}>{saveState.message}</p>
            )}
          </form>
        </div>
      )}
    </div>
  )
}

/**
 * OAuth connect block: sign-in button (or connected chip + disconnect) plus the
 * collapsible owner App-credentials form. Rendered instead of ManualConnectForm
 * for the four OAuth platforms.
 */
export function OAuthConnect({
  platformId,
  meta,
  status,
}: {
  platformId: OAuthPlatform
  meta: PlatformMeta
  status: PlatformStatus
}) {
  const config = OAUTH_UI[platformId]
  const connected = status.state === 'connected'
  const [discState, discAction] = useFormState(disconnectPlatform, null)

  /**
   * Can the OAuth round-trip even start?
   *
   * `getAppCredentials` needs BOTH keys — either one missing makes the start
   * route bounce. `status.setKeys` already carries the App keys (see the
   * `appKeys` note in `lib/platforms/status.ts`), so this asks the same question
   * the server will ask, from the same data, one render earlier.
   */
  const appReady =
    status.setKeys.includes(config.clientId.vaultKey) &&
    status.setKeys.includes(config.clientSecret.vaultKey)

  // Instagram is provisioned by the Facebook connection (same Meta app, Path A):
  // no sign-in button and no App-credentials form of its own — its token + business
  // id are derived when Facebook connects. Show a derived status instead.
  if (platformId === 'instagram') {
    return (
      <div className="space-y-4">
        {connected ? (
          <div className="card card-static border-border/40 flex items-center gap-3 px-4 py-4">
            <span className="bg-gradient-info flex h-10 w-10 shrink-0 items-center justify-center rounded-button text-white">
              <PlatformIcon platform={platformId} className="h-5 w-5" />
            </span>
            <span className="inline-flex items-center gap-2 text-base font-medium text-success">
              <span
                aria-hidden
                className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-success-fill ring-2 ring-success-fill/25"
              />
              متصل ✅ (عبر فيسبوك)
            </span>
          </div>
        ) : (
          <div className="card card-static border-border/40 px-4 py-4 text-sm leading-relaxed text-muted">
            {/* The derivation's own sentence when the vault has one — it
                distinguishes "Facebook is not linked" from "Facebook is linked
                but the Page has no professional Instagram account on it", which
                are different problems with different fixes. */}
            {status.noteAr ?? (
              <>
                إنستجرام يُفعَّل تلقائيًا مع فيسبوك — اربط{' '}
                <span className="font-medium text-fg">فيسبوك</span> أولًا، ويجب أن يكون حساب إنستجرام
                (أعمال/Creator) مربوطًا بصفحة الفيسبوك.
              </>
            )}
          </div>
        )}
      </div>
    )
  }

  return (
    <div className="space-y-4">
      {connected ? (
        <div className="card card-static border-border/40 flex flex-wrap items-center justify-between gap-3 px-4 py-4">
          <span className="inline-flex min-w-0 items-center gap-3">
            <span className="bg-gradient-info flex h-10 w-10 shrink-0 items-center justify-center rounded-button text-white">
              <PlatformIcon platform={platformId} className="h-5 w-5" />
            </span>
            {/*
              WHICH account, not just "connected".

              A green tick over a platform with several pages answers the wrong
              question: this workspace's Meta token carries `pages_show_list` for
              TWO pages, so "متصل" alone leaves the owner unable to tell which one
              a publish will land on. The name comes from the token row's own
              meta, so it can only ever say what the exchange actually recorded —
              and stays silent rather than guessing when it recorded nothing.
            */}
            <span className="flex min-w-0 flex-col">
              <span className="inline-flex items-center gap-2 text-base font-medium text-success">
                <span
                  aria-hidden
                  className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-success-fill ring-2 ring-success-fill/25"
                />
                متصل
              </span>
              {status.accountName && (
                <span className="mt-0.5 truncate text-sm text-muted" title={status.accountName}>
                  {status.accountName}
                </span>
              )}
            </span>
          </span>
          <form action={discAction}>
            <input type="hidden" name="platform" value={platformId} />
            <DisconnectButton />
          </form>
        </div>
      ) : appReady && status.reason === 'expired' ? (
        /**
         * Was connected, and is not any more.
         *
         * "Never connected" and "the token died" are two different situations
         * with two different feelings, and the product used to render them
         * identically — an owner whose Facebook connection had simply aged out
         * was shown the same first-time button as somebody who had never linked
         * anything, with no hint that a working connection had ever existed.
         *
         * `reason === 'expired'` is the only case we can state with certainty:
         * the token row is still there and its recorded expiry has passed. A
         * disconnect DELETES the row, so afterwards there is genuinely nothing
         * left to remember — and inventing "you were connected once" from an
         * absence would be a guess.
         */
        <div className="space-y-3">
          <div className="card card-static border-warning-line bg-warning-wash px-4 py-4">
            <p className="text-sm font-medium text-warning-ink">انقطع الاتصال — انتهت صلاحية التوكن</p>
            <p className="mt-1 text-sm leading-relaxed text-warning-ink/80">
              {status.accountName
                ? `كان مربوطًا بـ«${status.accountName}». `
                : ''}
              سجّل الدخول من جديد لاستعادته — لن تفقد أي إعداد أو محتوى.
            </p>
          </div>
          <SignInButton platform={platformId} label={`إعادة ربط ${meta.labelAr}`} />
        </div>
      ) : appReady ? (
        <SignInButton platform={platformId} label={config.labelAr} />
      ) : (
        /**
         * ⚠️ A sign-in button whose prerequisites are missing is not a button.
         *
         * `/api/connections/[platform]/oauth/start` calls `getAppCredentials`,
         * which returns null unless BOTH the client id and the client secret are
         * in the vault — and then bounces straight back to this page. From the
         * owner's side that is a button that "does nothing", and it cost a real
         * day: the Meta App Secret had never been saved (the field is optional in
         * the manual form), so BOTH Facebook and Instagram sign-in silently
         * bounced while the card said «متصل» from a hand-entered Page token.
         *
         * So the button does not exist until it can work, and what replaces it
         * says which value is missing and where to put it.
         */
        <div className="card card-static border-warning-line bg-warning-wash px-4 py-4">
          <p className="text-sm font-medium text-warning-ink">
            تسجيل الدخول غير متاح بعد — بيانات تطبيق {meta.labelAr} ناقصة
          </p>
          <p className="mt-1 text-sm leading-relaxed text-warning-ink/80">
            أدخل <span className="font-medium">{config.clientId.labelAr}</span> و
            <span className="font-medium"> {config.clientSecret.labelAr}</span> في «إعدادات المطوّر»
            أسفل هذه البطاقة، ثم سيظهر زر تسجيل الدخول.
          </p>
        </div>
      )}

      {discState && !discState.ok && <p className="text-sm text-danger">{discState.message}</p>}

      <DeveloperCreds platformId={platformId} config={config} status={status} docsUrl={meta.docsUrl} />

      <p className="text-xs leading-relaxed text-muted">
        تسجيل الدخول يوجّهك إلى صفحة المنصة ثم يعيدك هنا — والتوكن يُخزَّن مشفّرًا في الخزنة تلقائيًا.
      </p>
    </div>
  )
}
