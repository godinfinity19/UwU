'use client'

import { useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { ArrowRight, ChevronDown, ShieldCheck } from 'lucide-react'

import { cn } from '@/lib/utils'
import { manualFieldKeys } from '@/lib/platforms/keys'
import type { PlatformMeta, PlatformStatus } from '@/lib/platforms/types'
import { MechanicalKeyIcon, SparkleIcon } from './connect-icons'
import { ManualConnectForm } from './manual-connect-form'
import {
  DeveloperCreds,
  SignInButton,
  appCredLabels,
  isOAuthPlatform,
  oauthAppReady,
} from './oauth-connect'

const EASE = [0.22, 1, 0.36, 1] as const

/**
 * Connecting a platform, as a journey with two doors.
 *
 * ## Why a chooser rather than one page
 *
 * The old surface put everything on one screen: a sign-in button, a warning
 * about credentials, and a collapsed "developer settings" drawer holding a
 * different kind of form. Three things competing, and the reader had to work out
 * which of them applied to them. But there are only ever two ways in, and which
 * one you want is something you know before you read anything:
 *
 *   · **تلقائي** — you own the account and you are willing to sign in. One
 *     click, the platform's own consent screen, done.
 *   · **يدوي** — you have keys already (an agency handed them over, or the
 *     platform's automatic path does not cover what you need).
 *
 * Asking that question first makes the next screen contain ONLY what that answer
 * needs. And the answer is skipped entirely when a platform has one door: TikTok
 * and Snapchat cannot be connected with pasted keys at all, and Threads has no
 * dashboard OAuth — offering a door that opens onto an apology is worse than not
 * drawing it.
 *
 * ## The credentials are a step, not a warning
 *
 * A sign-in button that cannot succeed is never drawn (ADR-043) — but what
 * replaced it was a yellow box explaining what was missing, above a button that
 * was not there. Being told what is missing is not the same as being handed the
 * field. So on the automatic path, missing App credentials simply ARE the first
 * step: the form opens, and the sign-in button appears underneath the moment
 * both values are saved.
 */

type Door = 'choose' | 'manual' | 'auto'

export function ConnectFlow({
  meta,
  status,
  onChanged,
}: {
  meta: PlatformMeta
  status: PlatformStatus
  /** The vault changed — re-read it, so `appReady` and the faces follow. */
  onChanged?: () => void
}) {
  /**
   * ⚠️ BOTH doors, on every platform. This used to compute which doors a
   * platform "deserved" and skip the chooser when there was one — TikTok landed
   * straight on the automatic path, Threads straight on the manual one, and
   * Facebook was the only place the pattern was visible at all. That is a
   * per-platform special case wearing the clothes of a helpful shortcut, and it
   * turned a PRODUCT PATTERN into a thing that happens on one screen.
   *
   * The two doors are the way this product connects anything. What varies is
   * what is BEHIND each door, and each door says so on its own face — an
   * automatic path a platform does not offer says that, in one line, instead of
   * being erased and taking the pattern with it.
   */
  const autoAvailable = isOAuthPlatform(meta.id)
  /* Can pasted keys alone finish the job? For TikTok and Snapchat, no: their
     registry "fields" are the App registration, and the publish token only ever
     comes from a sign-in. The manual door still exists and still saves them — it
     just does not pretend the connection ends there. */
  const manualCompletes =
    manualFieldKeys(
      meta.id,
      meta.fields.map((f) => f.vaultKey),
    ).length > 0

  const [door, setDoor] = useState<Door>('choose')

  /* Instagram is not a thing you connect: it arrives with Facebook (ADR-030
     Path A — same Meta app, same exchange, same token). A door here would be a
     second entrance to one room, and it is the entrance the owner pressed while
     concluding the product was broken. */
  if (meta.id === 'instagram') {
    return (
      <Stage keyName="derived">
        <h3 className="text-lead font-semibold text-fg">إنستجرام يأتي مع فيسبوك</h3>
        <p className="mt-2 max-w-[52ch] text-sm leading-relaxed text-muted">
          {status.noteAr ??
            'إنستجرام لا يُربط وحده — يُفعَّل تلقائيًا عند ربط فيسبوك، بشرط أن يكون حساب إنستجرام (أعمال أو Creator) مرتبطًا بصفحة الفيسبوك نفسها.'}
        </p>
        <HowTo steps={meta.manualStepsAr} label="كيف أربط إنستجرام؟" defaultOpen />
      </Stage>
    )
  }

  return (
    <AnimatePresence mode="wait" initial={false}>
      {door === 'choose' && (
        <Stage keyName="choose" from="end">
          <h3 className="text-lead font-semibold text-fg">كيف تريد ربط {meta.labelAr}؟</h3>
          <p className="mt-2 max-w-[52ch] text-sm leading-relaxed text-muted">
            الطريقتان تنتهيان بالمكان نفسه — القيم مشفّرة في الخزنة. الفرق هو من يجلبها.
          </p>

          <div className="mt-6 grid gap-4 sm:grid-cols-2">
            <DoorCard
              title="الربط التلقائي"
              lede={
                autoAvailable
                  ? `سجّل الدخول على ${meta.labelAr} ووافق على الصلاحيات. نحن لا نرى كلمة مرورك.`
                  : `${meta.labelAr} لا يوفّر تسجيل دخول من الداشبورد بعد — الربط عنده بالمفاتيح.`
              }
              badge={autoAvailable ? 'الأسرع' : 'غير متاح بعد'}
              tone={autoAvailable ? 'ready' : 'muted'}
              icon={<SparkleIcon className="h-11 w-11" />}
              onClick={() => setDoor('auto')}
            />
            <DoorCard
              title="الربط اليدوي"
              lede={
                manualCompletes
                  ? 'عندك المفاتيح بالفعل؟ الصقها هنا وتُحفظ مشفّرة فورًا.'
                  : `مفاتيح تطبيقك على ${meta.labelAr} — تُدخَل مرة واحدة، وتُفعِّل الربط التلقائي.`
              }
              badge={manualCompletes ? undefined : 'خطوة تمهيدية'}
              tone={manualCompletes ? 'ready' : 'muted'}
              icon={<MechanicalKeyIcon className="h-11 w-11" />}
              onClick={() => setDoor('manual')}
            />
          </div>

          <p className="mt-5 flex items-start gap-2 text-xs leading-relaxed text-ink-500">
            <ShieldCheck className="mt-[2px] h-3.5 w-3.5 shrink-0" />
            في الحالتين: القيم تُشفَّر بـ AES-256 قبل أن تلمس قاعدة البيانات، ولا تعود إلى المتصفح
            بعد الحفظ — ولا حتى إليك.
          </p>
        </Stage>
      )}

      {door === 'auto' && (
        <Stage keyName="auto" from="start">
          <BackLink onClick={() => setDoor('choose')} />
          {autoAvailable ? (
            <AutoDoor meta={meta} status={status} onChanged={onChanged} />
          ) : (
            <>
              <h3 className="text-lead font-semibold text-fg">
                لا يوجد تسجيل دخول لـ{meta.labelAr} بعد
              </h3>
              <p className="mt-2 max-w-[52ch] text-sm leading-relaxed text-muted">
                {meta.labelAr} لم يُبنَ له مسار OAuth في الداشبورد حتى الآن، فالطريق الوحيد اليوم هو
                المفاتيح. هذا بند مفتوح عندنا، لا حدّ من المنصة.
              </p>
              <button
                type="button"
                onClick={() => setDoor('manual')}
                className="btn-pop mt-5 inline-flex min-h-11 items-center gap-2 px-5 py-2.5 text-sm"
              >
                <MechanicalKeyIcon className="h-4 w-4" />
                افتح الربط اليدوي
              </button>
            </>
          )}
        </Stage>
      )}

      {door === 'manual' && (
        <Stage keyName="manual" from="start">
          <BackLink onClick={() => setDoor('choose')} />
          <h3 className="text-lead font-semibold text-fg">مفاتيح {meta.labelAr}</h3>
          <p className="mt-2 max-w-[52ch] text-sm leading-relaxed text-muted">
            {manualCompletes
              ? meta.descriptionAr
              : `هذه القيم تسجّل تطبيقنا لدى ${meta.labelAr} ولا تربط حسابًا بذاتها — ${meta.labelAr} لا يمنح توكن نشر إلا بتسجيل الدخول. احفظها هنا، ثم ارجع وافتح «الربط التلقائي».`}
          </p>
          <div className="mt-5">
            <ManualConnectForm meta={meta} status={status} onSaved={onChanged} />
          </div>
          <HowTo steps={meta.manualStepsAr} label={`كيف أحصل على مفاتيح ${meta.labelAr}؟`} />
        </Stage>
      )}
    </AnimatePresence>
  )
}

/**
 * The automatic path, in the only two states it has.
 *
 * The order is the point: when the App credentials are missing they are not an
 * error message, they are step one — the form is open, the reason is one line,
 * and the sign-in button appears below it the moment both values land.
 */
function AutoDoor({
  meta,
  status,
  onChanged,
}: {
  meta: PlatformMeta
  status: PlatformStatus
  onChanged?: () => void
}) {
  if (!isOAuthPlatform(meta.id)) return null
  const platformId = meta.id
  /**
   * ⚠️ `status.appReady`, computed on the SERVER — not `oauthAppReady(status)`.
   *
   * The old check asked "has this CUSTOMER saved a Client Secret", so pressing
   * «الربط التلقائي» opened a form demanding a Meta App Secret. A customer does
   * not have our App Secret and never should: those two values identify THIS
   * PRODUCT to the platform, they are configured once on the server, and the
   * whole point of the automatic path is that there is nothing to fill in.
   * `appReady` is true when the deployment carries them (the normal case) or
   * when an agency has registered its own app as an override.
   */
  const ready = status.appReady
  const [idLabel, secretLabel] = appCredLabels(platformId)
  const expired = status.reason === 'expired'

  return (
    <>
      <h3 className="text-lead font-semibold text-fg">
        {expired ? `أعد ربط ${meta.labelAr}` : `اربط حسابك على ${meta.labelAr}`}
      </h3>
      <p className="mt-2 max-w-[52ch] text-sm leading-relaxed text-muted">
        {expired
          ? `انتهت صلاحية الاتصال${status.accountName ? ` بـ«${status.accountName}»` : ''}. سجّل الدخول من جديد لاستعادته — لن تفقد أي إعداد أو محتوى.`
          : `ستُفتح نافذة ${meta.labelAr} للموافقة، ثم تُغلق وحدها وتتحدّث الحالة هنا فورًا. لا نرى كلمة مرورك، والتوكن يُخزَّن مشفّرًا في الخزنة.`}
      </p>

      <div className="mt-6 space-y-5">
        <AnimatePresence mode="wait" initial={false}>
          {ready ? (
            <motion.div
              key="ready"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.26, ease: EASE }}
            >
              <SignInButton
                platform={platformId}
                label={expired ? `إعادة الربط بـ${meta.labelAr}` : `تسجيل الدخول بـ${meta.labelAr}`}
              />
            </motion.div>
          ) : (
            <motion.p
              key="needs-app"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.26, ease: EASE }}
              className="text-sm leading-relaxed text-ink-600"
            >
              <span className="font-semibold text-ink-900">
                تسجيل الدخول بـ{meta.labelAr} غير مُفعَّل على هذا الخادم بعد.
              </span>{' '}
              هذه ليست خطوة عليك — <span className="font-medium">{idLabel}</span> و
              <span className="font-medium"> {secretLabel}</span> هما تعريف هذا المنتج لدى
              {' '}{meta.labelAr}، ويُضبطان مرة واحدة في إعدادات الخادم. إن كنت تدير المنصة
              فأدخلهما أدناه، وإلا فأبلغ الدعم.
            </motion.p>
          )}
        </AnimatePresence>

        {/* ⚠️ Only when the server has NOTHING. This form is an owner/agency
            override — a customer who sees it on the automatic path is looking at
            a bug, which is exactly what shipped before `appReady` moved to the
            server. When sign-in works it is not rendered at all: an "advanced"
            disclosure under a working button is an invitation to break it. */}
        {!ready && (
          <DeveloperCreds
            platformId={platformId}
            status={status}
            docsUrl={meta.docsUrl}
            defaultOpen
            onSaved={onChanged}
          />
        )}
      </div>

      <HowTo steps={meta.manualStepsAr} label={`من أين آتي ببيانات تطبيق ${meta.labelAr}؟`} />
    </>
  )
}

/* ── the pieces ─────────────────────────────────────────────────────────────── */

/**
 * One stage of the journey, sliding in from the direction it came from.
 *
 * `from="end"` for going back and `from="start"` for going forward, in LOGICAL
 * terms — so the motion reads correctly right-to-left without a second set of
 * numbers. framer-motion animates physical `x`, so the sign is flipped here
 * once, in the one place that knows the writing direction.
 */
function Stage({
  keyName,
  from,
  children,
}: {
  keyName: string
  from?: 'start' | 'end'
  children: React.ReactNode
}) {
  const offset = from === 'start' ? 28 : from === 'end' ? -28 : 0
  return (
    <motion.div
      key={keyName}
      initial={{ opacity: 0, x: offset }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: -offset }}
      transition={{ duration: 0.3, ease: EASE }}
    >
      {children}
    </motion.div>
  )
}

function BackLink({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="-ms-2 mb-4 inline-flex min-h-11 items-center gap-1.5 rounded-in px-2 text-sm font-medium text-ink-500 transition-colors hover:text-ink-900"
    >
      <ArrowRight className="h-4 w-4 shrink-0" />
      رجوع للاختيار
    </button>
  )
}

/**
 * A door.
 *
 * Big enough to be a decision rather than a menu item, and the icon does the
 * work: a key that turns, or sparks that breathe. The whole card lifts on hover
 * and its icon animates with it (`whileHover` propagates to the children's
 * `hover` variant), because the two doors have to feel like two objects you are
 * choosing between, not two rows in a list.
 */
function DoorCard({
  title,
  lede,
  badge,
  tone = 'ready',
  icon,
  onClick,
}: {
  title: string
  lede: string
  badge?: string
  /** `muted` = this door opens, and what is behind it is a caveat. */
  tone?: 'ready' | 'muted'
  icon: React.ReactNode
  onClick: () => void
}) {
  return (
    <motion.button
      type="button"
      onClick={onClick}
      initial="rest"
      animate="rest"
      whileHover="hover"
      whileFocus="hover"
      whileTap={{ scale: 0.985 }}
      variants={{ rest: { y: 0 }, hover: { y: -3 } }}
      transition={{ duration: 0.24, ease: EASE }}
      className="glass-tile glass-tile-hover group flex flex-col items-start gap-3 p-5 text-start transition-[background-color,box-shadow] duration-240 hover:shadow-lift"
    >
      <span
        className={cn(
          'flex h-14 w-14 items-center justify-center rounded-in transition-colors',
          tone === 'ready'
            ? 'bg-white/70 text-ink-800 group-hover:text-ink-900'
            : 'bg-white/45 text-ink-500 group-hover:text-ink-700',
        )}
      >
        {icon}
      </span>
      <span className="flex flex-wrap items-center gap-2">
        <span className="text-card font-semibold text-ink-900">{title}</span>
        {badge && (
          <span
            className={cn(
              'rounded-full px-2 py-[2px] text-[11px] font-semibold',
              tone === 'ready' ? 'bg-brand-50 text-brand-700' : 'bg-ink-100 text-ink-600',
            )}
          >
            {badge}
          </span>
        )}
      </span>
      <span className="text-xs leading-relaxed text-ink-600">{lede}</span>
    </motion.button>
  )
}

/**
 * "How do I get these?", per platform, collapsed.
 *
 * Every platform console is laid out differently and calls the thing you are
 * looking for something different, so one generic paragraph helps nobody — the
 * steps come from the registry entry and are written for that console. Collapsed
 * because the person who already has their keys should not have to scroll past
 * six steps to reach the field.
 */
function HowTo({
  steps,
  label,
  defaultOpen = false,
}: {
  steps: string[]
  label: string
  defaultOpen?: boolean
}) {
  const [open, setOpen] = useState(defaultOpen)
  if (steps.length === 0) return null

  return (
    <div className="glass-tile mt-5 overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex min-h-11 w-full items-center justify-between gap-2 px-4 py-3 text-start text-sm font-medium text-ink-600 transition-colors hover:bg-white/40 hover:text-ink-900"
      >
        {label}
        <ChevronDown className={cn('h-4 w-4 shrink-0 transition-transform', open && 'rotate-180')} />
      </button>

      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            key="steps"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.28, ease: EASE }}
          >
            <ol className="border-t border-white/55 px-4 py-4">
              {steps.map((step, i) => (
                <li key={step} className="rule-dotted flex gap-3 py-2.5 last:pb-0">
                  <span className="mt-[1px] grid h-5 w-5 shrink-0 place-items-center rounded-full bg-ink-100 font-mono text-[11px] font-semibold text-ink-700 tabular-nums">
                    {i + 1}
                  </span>
                  <span className="text-xs leading-relaxed text-ink-600">{step}</span>
                </li>
              ))}
            </ol>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
