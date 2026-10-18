'use client'

import { useEffect, useState } from 'react'
import { useFormState, useFormStatus } from 'react-dom'
import { motion, useReducedMotion } from 'framer-motion'
import { ChevronDown, KeyRound, Loader2, Sparkles } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { SecretKey } from '@/lib/secrets'
import type { OAuthPlatform } from '@/lib/oauth'
import type { PlatformMeta, PlatformStatus } from '@/lib/platforms/types'
import { disconnectPlatform } from '@/app/(dashboard)/connections/platform-actions'
import { saveOAuthAppCredentials } from '@/app/(dashboard)/connections/oauth-actions'
import { PlatformIcon } from './platform-icons'
import { openOAuthPopup } from './oauth-popup'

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
    labelAr: 'Sign in with TikTok',
    clientId: { vaultKey: 'tiktok_client_key', labelAr: 'Client Key', placeholder: 'aw…' },
    clientSecret: { vaultKey: 'tiktok_client_secret', labelAr: 'Client Secret', placeholder: '••••' },
  },
  youtube: {
    labelAr: 'Sign in with YouTube',
    clientId: {
      vaultKey: 'youtube_oauth_client_id',
      labelAr: 'OAuth Client ID',
      placeholder: '…apps.googleusercontent.com',
    },
    clientSecret: { vaultKey: 'youtube_oauth_client_secret', labelAr: 'OAuth Client Secret', placeholder: 'GOCSPX-…' },
  },
  facebook: {
    labelAr: 'Sign in with Facebook',
    clientId: { vaultKey: 'meta_app_id', labelAr: 'Meta App ID', placeholder: '1234567890' },
    clientSecret: { vaultKey: 'meta_app_secret', labelAr: 'Meta App Secret', placeholder: '••••' },
  },
  instagram: {
    labelAr: 'Sign in with Instagram',
    // Instagram authenticates through the SAME Meta App as Facebook — same keys.
    clientId: { vaultKey: 'meta_app_id', labelAr: 'Meta App ID', placeholder: '1234567890' },
    clientSecret: { vaultKey: 'meta_app_secret', labelAr: 'Meta App Secret', placeholder: '••••' },
  },
  snapchat: {
    labelAr: 'Sign in with Snapchat',
    clientId: { vaultKey: 'snapchat_client_id', labelAr: 'OAuth2 Client ID', placeholder: '……' },
    clientSecret: { vaultKey: 'snapchat_client_secret', labelAr: 'OAuth2 Client Secret', placeholder: '••••' },
  },
}

/**
 * Can the OAuth round-trip even start?
 *
 * `getAppCredentials` needs BOTH the client id and the secret — either one
 * missing makes the start route bounce straight back. This asks the same
 * question the server will ask, from the same data, one render earlier, and it
 * lives here because both the drawer and the tile need the answer and a second
 * copy of `OAUTH_UI` is a second copy to drift.
 *
 * The day this was missing cost a real one: the Meta App Secret had never been
 * saved, so "sign in with Facebook" bounced silently while the card claimed a
 * connection from a hand-pasted token (ADR-043).
 */
export function oauthAppReady(platformId: OAuthPlatform, status: PlatformStatus): boolean {
  const config = OAUTH_UI[platformId]
  return (
    status.setKeys.includes(config.clientId.vaultKey) &&
    status.setKeys.includes(config.clientSecret.vaultKey)
  )
}

/** The two App-credential labels, for copy that has to name them. */
export function appCredLabels(platformId: OAuthPlatform): [string, string] {
  const config = OAUTH_UI[platformId]
  return [config.clientId.labelAr, config.clientSecret.labelAr]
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
 * "Connect <platform>" — the one action on this card, and it should look like it.
 *
 * It was `btn-pop`, the same generic primary as "save to vault" two panels below,
 * which made the page's single consequential control indistinguishable from its
 * housekeeping. Now it carries the ink ground the shell uses for its own primary
 * surfaces, the platform's mark on the leading edge, and one sheen that crosses
 * the surface on hover with two sparkles rising beside it.
 *
 * The sheen is a single composited transform on a pseudo-free span rather than a
 * per-element animation, and the whole flourish is withheld under
 * `prefers-reduced-motion` — where the button keeps its colour change and loses
 * only the movement.
 */
export function SignInButton({ platform, label }: { platform: OAuthPlatform; label: string }) {
  /**
   * A child window, not a navigation.
   *
   * The drawer is the one place where the connection you are making is also the
   * thing you are looking at — leaving the page to make it and coming back to a
   * re-mounted drawer is the "why is it still saying disconnected" the owner hit. The
   * popup keeps this window alive, and `/auth/done` posts the result into it
   * (the grid listens). Blocked popup ⇒ fall back to the navigation this used to
   * be, which still works end to end.
   */
  const openChild = (event: React.MouseEvent<HTMLAnchorElement>) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey) return // let the browser have it
    if (openOAuthPopup(platform)) event.preventDefault()
  }

  return (
    <a
      href={`/api/connections/${platform}/oauth/start`}
      onClick={openChild}
      className={cn(
        'group relative flex min-h-[52px] w-full items-center justify-center gap-3 overflow-hidden',
        'rounded-card bg-ink-900 px-5 py-3.5 text-base font-semibold text-white',
        'shadow-card transition-[transform,box-shadow] duration-240 ease-brand',
        'hover:shadow-lift motion-safe:hover:-translate-y-0.5 active:translate-y-0',
      )}
    >
      {/* Sparkles that live IN the surface rather than beside the label, and
          breathe on their own — the button should look alive before it is
          touched, because it is the one thing on this screen to press. */}
      <Sparkfield />

      {/* One sheen crossing on hover — a single composited transform. */}
      <span
        aria-hidden
        className="pointer-events-none absolute inset-y-0 left-[-60%] w-[45%] -skew-x-12 bg-white/20 opacity-0 transition-[transform,opacity] duration-700 ease-brand group-hover:translate-x-[420%] group-hover:opacity-100 motion-reduce:hidden"
      />

      <span className="relative flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/10">
        <PlatformIcon platform={platform} className="h-[18px] w-[18px]" />
      </span>
      <span className="relative">{label}</span>
      <Sparkles aria-hidden className="relative h-4 w-4 text-white/60" />
    </a>
  )
}

/** Where each spark sits inside the button, and how far apart in time. */
const SPARKS = [
  { x: '12%', y: '28%', size: 8, delay: 0 },
  { x: '25%', y: '68%', size: 5, delay: 0.7 },
  { x: '71%', y: '24%', size: 6, delay: 1.4 },
  { x: '87%', y: '64%', size: 9, delay: 2.1 },
  { x: '48%', y: '16%', size: 4, delay: 2.8 },
]

function Sparkfield() {
  const reduce = useReducedMotion()
  if (reduce) return null
  return (
    <span aria-hidden className="pointer-events-none absolute inset-0">
      {SPARKS.map((s) => (
        <motion.span
          key={`${s.x}-${s.y}`}
          className="absolute rounded-full bg-white"
          style={{ left: s.x, top: s.y, width: s.size, height: s.size }}
          initial={{ opacity: 0, scale: 0.4 }}
          animate={{ opacity: [0, 0.85, 0], scale: [0.4, 1, 0.4] }}
          transition={{
            duration: 2.6,
            delay: s.delay,
            repeat: Infinity,
            repeatDelay: 0.9,
            ease: 'easeInOut',
          }}
        />
      ))}
    </span>
  )
}

/**
 * The disconnect action, as a form that reports back.
 *
 * It owns the server action; the drawer's gear menu supplies the trigger.
 * `onDone` is what makes the grid re-read the vault instead of showing a
 * connection that no longer exists until the next poll.
 */
export function DisconnectForm({
  platformId,
  onDone,
  children,
}: {
  platformId: string
  onDone: () => void
  children: React.ReactNode
}) {
  const [state, action] = useFormState(disconnectPlatform, null)

  useEffect(() => {
    if (state?.ok) onDone()
  }, [state, onDone])

  return (
    <form action={action}>
      <input type="hidden" name="platform" value={platformId} />
      <button
        type="submit"
        onClick={(e) => {
          if (!confirm('Disconnect and remove the platform token from the vault?')) e.preventDefault()
        }}
        className="w-full text-start"
      >
        {children}
      </button>
      {state && !state.ok && <p className="px-3 pb-1 text-xs text-danger">{state.message}</p>}
    </form>
  )
}

/* `DisconnectButton` lived here and is gone. Disconnecting is no longer a button
   sitting beside a working connection — an invitation to end it by accident — it
   is one item behind the drawer's gear, driven by `DisconnectForm` above. */

function CredsSubmitButton() {
  const { pending } = useFormStatus()
  return (
    <button
      type="submit"
      disabled={pending}
      className="btn-pop inline-flex min-h-11 items-center gap-1.5 px-5 py-2.5 text-sm"
    >
      {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <KeyRound className="h-4 w-4" />}
      Save to vault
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
        {isSet && <span className="shrink-0 text-xs text-success">Saved ✓</span>}
      </div>
      <input
        id={`${platformId}-${field.vaultKey}`}
        name={field.vaultKey}
        type={field.vaultKey.includes('secret') ? 'password' : 'text'}
        placeholder={isSet ? '•••• Leave blank to keep saved value' : field.placeholder}
        autoComplete="off"
        className="input-base ltr w-full text-sm"
      />
    </div>
  )
}

/**
 * Enter the App's Client ID + Secret once.
 *
 * `defaultOpen` exists because this is no longer always an "advanced" aside. In
 * the automatic door it is the FIRST STEP when the credentials are missing — the
 * thing standing between you and a sign-in button — and a first step folded away
 * behind a chevron is a first step nobody takes. It stays collapsed where it is
 * genuinely optional.
 *
 * `onSaved` matters more than it looks: without it the form succeeds, the vault
 * has the keys, and the surrounding UI still believes it does not — because the
 * status it reads is client state fetched from `/api/connections/status`, not
 * something a `revalidatePath` can reach.
 */
export function DeveloperCreds({
  platformId,
  status,
  docsUrl,
  defaultOpen = false,
  onSaved,
}: {
  platformId: OAuthPlatform
  status: PlatformStatus
  docsUrl: string
  defaultOpen?: boolean
  onSaved?: () => void
}) {
  const config = OAUTH_UI[platformId]
  const [open, setOpen] = useState(defaultOpen)
  const [saveState, saveAction] = useFormState(saveOAuthAppCredentials, null)
  const redirectUri = REDIRECT_HINT.replace('{platform}', platformId)

  useEffect(() => {
    if (saveState?.ok) onSaved?.()
  }, [saveState, onSaved])

  return (
    // Nested on the drawer's glass, so it takes the tile material — a lighter
    // fill and a brighter specular edge, never a second backdrop blur.
    <div className="glass-tile overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex min-h-11 w-full items-center justify-between gap-2 px-4 py-3 text-start text-sm font-medium text-muted transition-colors hover:bg-white/40 hover:text-fg"
      >
        <span className="inline-flex items-center gap-2">
          <KeyRound className="h-4 w-4 shrink-0" /> Developer settings (one-time)
        </span>
        <ChevronDown className={cn('h-4 w-4 shrink-0 transition-transform', open && 'rotate-180')} />
      </button>

      {open && (
        <div className="border-t border-white/55 p-4">
          <p className="mb-4 text-xs leading-relaxed text-muted">
            In the app console, set the Redirect URI to:
            <code className="ltr mx-1 rounded-md border border-border/60 bg-card2/80 px-1.5 py-0.5 text-xs text-brand-dark">
              {redirectUri}
            </code>
            (and for local testing: <span className="ltr">http://localhost:3000/auth/{platformId}/callback</span>), then paste
            your Client ID and Secret here once.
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
                Platform docs ↗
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

/* `ConnectPanel` lived here and is deleted, not commented out.
   `connect-flow.tsx` owns the not-connected surface now, and it says the same
   things in a better order: the App credentials are a STEP on the automatic
   path rather than a yellow warning box parked above a button that has been
   withheld. The box was accurate and it was still the wrong shape — being told
   what is missing is not the same as being handed the field to fill in, and a
   warning that appears every single time you open an unconfigured platform is a
   scold rather than a step. Instagram's "it comes with Facebook" sentence also
   moved there, beside the platform it names. */
