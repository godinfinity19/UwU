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

function SignInButton({ platform, brandColor, label }: { platform: OAuthPlatform; brandColor: string; label: string }) {
  return (
    <a
      href={`/api/connections/${platform}/oauth/start`}
      className="flex w-full items-center justify-center gap-2.5 rounded-xl px-4 py-3 text-sm font-bold text-white shadow-card ring-1 ring-inset ring-white/15 transition hover:brightness-110"
      style={{ backgroundColor: brandColor }}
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
      className="inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium text-danger transition hover:bg-danger/10 disabled:opacity-50"
    >
      {pending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Unplug className="h-3.5 w-3.5" />}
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
      className="inline-flex items-center gap-1.5 rounded-lg bg-brand px-3 py-2 text-xs font-semibold text-white transition hover:bg-brand/90 disabled:opacity-50"
    >
      {pending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <KeyRound className="h-3.5 w-3.5" />}
      حفظ في الخزنة
    </button>
  )
}

function CredField({ platformId, field, isSet }: { platformId: OAuthPlatform; field: OAuthFieldConfig; isSet: boolean }) {
  return (
    <div>
      <div className="mb-1 flex items-center justify-between">
        <label htmlFor={`${platformId}-${field.vaultKey}`} className="text-[11px] font-semibold text-fg">
          {field.labelAr}
        </label>
        {isSet && (
          <span className="rounded-full bg-success/10 px-2 py-0.5 text-[10px] font-medium text-success">محفوظ ✓</span>
        )}
      </div>
      <input
        id={`${platformId}-${field.vaultKey}`}
        name={field.vaultKey}
        type={field.vaultKey.includes('secret') ? 'password' : 'text'}
        placeholder={isSet ? '•••• اتركه فارغًا للإبقاء على المحفوظ' : field.placeholder}
        autoComplete="off"
        className="input-base ltr w-full text-xs"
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
    <div className="rounded-xl border border-border input-glass">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full items-center justify-between gap-2 px-3 py-2.5 text-start text-[11px] font-semibold text-muted hover:text-fg"
      >
        <span className="inline-flex items-center gap-1.5">
          <KeyRound className="h-3.5 w-3.5" /> إعدادات المطوّر (مرة واحدة)
        </span>
        <ChevronDown className={cn('h-4 w-4 transition-transform', open && 'rotate-180')} />
      </button>

      {open && (
        <div className="border-t border-border/70 p-3">
          <p className="mb-2 text-[10px] leading-relaxed text-muted">
            من كونسول التطبيق، اضبط الـ Redirect URI على:
            <code className="ltr mx-1 rounded bg-white/5 px-1 py-0.5 text-[10px] text-fg">{redirectUri}</code>
            (وللتجربة محليًا: <span className="ltr">http://localhost:3000/auth/{platformId}/callback</span>) ثم الصق
            الـ Client ID و Secret هنا مرة واحدة.
          </p>
          <form action={saveAction} className="space-y-2.5">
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
            <div className="flex items-center justify-between pt-1">
              <CredsSubmitButton />
              <a
                href={docsUrl}
                target="_blank"
                rel="noreferrer"
                className="text-[10px] text-muted underline-offset-2 hover:text-brand hover:underline"
              >
                وثائق المنصة ↗
              </a>
            </div>
            {saveState && (
              <p className={`text-[11px] font-medium ${saveState.ok ? 'text-success' : 'text-danger'}`}>
                {saveState.message}
              </p>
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

  // Instagram is provisioned by the Facebook connection (same Meta app, Path A):
  // no sign-in button and no App-credentials form of its own — its token + business
  // id are derived when Facebook connects. Show a derived status instead.
  if (platformId === 'instagram') {
    return (
      <div className="space-y-3">
        {connected ? (
          <div className="flex items-center gap-2 rounded-xl border border-success/30 bg-success/10 px-3 py-3">
            <span className="inline-flex items-center gap-2 text-sm font-bold text-success">
              <PlatformIcon platform={platformId} className="h-5 w-5" />
              متصل ✅ (عبر فيسبوك)
            </span>
          </div>
        ) : (
          <div className="rounded-xl border border-border bg-white/5 px-3 py-3 text-[11px] leading-relaxed text-muted">
            إنستجرام بيتفعّل تلقائيًا مع فيسبوك — اربط <span className="font-semibold text-fg">فيسبوك</span> الأول،
            ولازم يكون حساب إنستجرام (أعمال/Creator) مربوط بصفحة الفيسبوك. بعد الربط هيظهر «متصل ✅» هنا لوحده.
          </div>
        )}
      </div>
    )
  }

  return (
    <div className="space-y-3">
      {connected ? (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-success/30 bg-success/10 px-3 py-3">
          <span className="inline-flex items-center gap-2 text-sm font-bold text-success">
            <PlatformIcon platform={platformId} className="h-5 w-5" />
            متصل ✅
          </span>
          <form action={discAction}>
            <input type="hidden" name="platform" value={platformId} />
            <DisconnectButton />
          </form>
        </div>
      ) : (
        <SignInButton platform={platformId} brandColor={meta.brandColor} label={config.labelAr} />
      )}

      {discState && !discState.ok && <p className="text-[11px] text-danger">{discState.message}</p>}

      <DeveloperCreds platformId={platformId} config={config} status={status} docsUrl={meta.docsUrl} />

      <p className="text-[10px] leading-relaxed text-muted">
        تسجيل الدخول بيوجّهك لصفحة المنصة وبيرجّعك هنا — والتوكن بيتخزّن مشفّرًا في الخزنة تلقائيًا.
      </p>
    </div>
  )
}
