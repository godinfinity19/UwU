'use client'

import { AnimatePresence, motion } from 'framer-motion'
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { cn } from '@/lib/cn'
import { usePrefs } from '@/lib/prefs'
import { Uwu, type UwuState } from './Uwu'
import { EASE } from '@/lib/motion'

export type IntegrationEngine = 'n8n' | 'zapier' | 'albato' | 'factory'

export interface MascotEventMeta {
  title?: string
  message?: string
}

export interface MascotEventPayload {
  state: UwuState
  durationMs?: number
  title?: string
  message?: string
}

const MASCOT_EVENT_NAME = 'uwu:mascot-event'

/**
 * Imperative helper to trigger the floating air-mascot event popup from anywhere
 * (including StudioProvider.toast, forms, OAuth callbacks, or billing actions).
 */
export function emitMascotEvent(payload: MascotEventPayload): void {
  if (typeof window === 'undefined') return
  window.dispatchEvent(new CustomEvent<MascotEventPayload>(MASCOT_EVENT_NAME, { detail: payload }))
}

interface MascotContextValue {
  /** Current resolved state (highest priority wins) */
  state: UwuState
  /** Trigger a transient state for `durationMs` (defaults to 4000ms) and open the air-mascot event popup */
  flash: (nextState: UwuState, durationMs?: number, meta?: MascotEventMeta) => void
  /** Dismiss the active floating mascot popup immediately */
  dismissPopup: () => void
  /** Track an async promise: sets `working` while pending, then `success` (3s) or `problem` (4s) */
  trackAsync: <T>(
    promise: Promise<T>,
    options?: {
      workingState?: UwuState
      successState?: UwuState
      errorState?: UwuState
      successDurationMs?: number
      errorDurationMs?: number
      successMessage?: string
      errorMessage?: string
    },
  ) => Promise<T>
  /** Set or clear an integration/factory error that persists until fixed */
  setIntegrationError: (engine: IntegrationEngine | null) => void
  /** Update the default resting state for the current view */
  setRestState: (nextState: UwuState) => void
  /** Explicitly start/stop working state */
  startWorking: (message?: string) => void
  stopWorking: () => void
  /** Whether the browser is currently offline */
  isOffline: boolean
}

const MascotContext = createContext<MascotContextValue | null>(null)

interface EventCopy {
  badge: string
  titleEn: string
  titleAr: string
  descEn: string
  descAr: string
  tone: 'ok' | 'warn' | 'bad' | 'brand' | 'info'
}

const EVENT_COPY: Record<UwuState, EventCopy> = {
  payment_done: {
    badge: 'PAYMENT COMPLETE',
    titleEn: 'Payment & Upgrade Confirmed',
    titleAr: 'تم تأكيد الدفع والترقية بنجاح',
    descEn: 'Your workspace quota and premium automation features are now active.',
    descAr: 'تم تفعيل حصتك الجديدة ومزايا الأتمتة المتقدمة في مساحة العمل.',
    tone: 'ok',
  },
  subscription: {
    badge: 'SUBSCRIPTION',
    titleEn: 'Subscription & Plan Tier',
    titleAr: 'الاشتراك ومستوى الباقة',
    descEn: 'Reviewing your active workspace plan and monthly source video allowance.',
    descAr: 'مراجعة باقتك النشطة وحصة الفيديوهات المصدرية الشهرية.',
    tone: 'brand',
  },
  offers: {
    badge: 'SPECIAL OFFER',
    titleEn: 'Creator & Business Upgrade Offers',
    titleAr: 'عروض ترقية باقات المبدع والأعمال',
    descEn: 'Unlock higher monthly clip volume, multi-seat access, and priority pipelines.',
    descAr: 'افتح سعة مقاطع شهرية أعلى ومقاعد إضافية للفريق وأولوية المعالجة.',
    tone: 'brand',
  },
  email: {
    badge: 'CHECK INBOX',
    titleEn: 'Check Your Email Inbox',
    titleAr: 'راجع صندوق الوارد في بريدك',
    descEn: 'We sent a verification link to your email address to complete this step.',
    descAr: 'أرسلنا رابط التحقق إلى بريدك الإلكتروني لإتمام هذه الخطوة.',
    tone: 'info',
  },
  connect_accounts: {
    badge: 'ACCOUNT CONNECTED',
    titleEn: 'Channel & Broker Connected',
    titleAr: 'تم ربط القناة والسمسار بنجاح',
    descEn: 'OAuth credentials encrypted with AES-256-GCM inside the server vault.',
    descAr: 'تم تشفير مفاتيح الربط بمعيار AES-256-GCM وحفظها في الخزنة.',
    tone: 'ok',
  },
  n8n_problem: {
    badge: 'N8N ENGINE ALERT',
    titleEn: 'n8n Automation Engine Alert',
    titleAr: 'تنبيه في محرك الأتمتة n8n',
    descEn: 'Verify your n8n instance URL and webhook secret on the Connections page.',
    descAr: 'تحقّق من رابط خادم n8n ومفتاح الويبهوك في صفحة الاتصالات.',
    tone: 'bad',
  },
  zapier_problem: {
    badge: 'ZAPIER WEBHOOK',
    titleEn: 'Zapier Webhook Check Required',
    titleAr: 'فحص قناة Zapier Webhook',
    descEn: 'Connect your Zapier webhook endpoint to trigger external zaps.',
    descAr: 'اربط نقطة اتصال Zapier Webhook لتفعيل المسارات الخارجية.',
    tone: 'warn',
  },
  albato_problem: {
    badge: 'ALBATO BROKER',
    titleEn: 'Albato Broker Sync Pending',
    titleAr: 'مزامنة وسيط Albato قيد الانتظار',
    descEn: 'Configure your Albato webhook secret for bi-directional event routing.',
    descAr: 'اضبط مفتاح Albato Webhook لتفعيل توجيه الأحداث الثنائي.',
    tone: 'warn',
  },
  factory_problem: {
    badge: 'PIPELINE ALERT',
    titleEn: 'Content Factory Job Alert',
    titleAr: 'تنبيه في خط إنتاج المقاطع',
    descEn: 'A pipeline run encountered an issue — check the run logs to retry.',
    descAr: 'واجهت تشغيلة في المصنع مشكلة — راجع السجل لإعادة المحاولة.',
    tone: 'bad',
  },
  results: {
    badge: 'ANALYTICS READY',
    titleEn: 'Insights & Report Updated',
    titleAr: 'تحديث التقارير والإحصاءات',
    descEn: 'Fresh cross-platform telemetry and performance metrics are ready.',
    descAr: 'تم تحديث بيانات الأداء والإحصاءات عبر المنصات.',
    tone: 'info',
  },
  project_success: {
    badge: 'MILESTONE COMPLETE',
    titleEn: 'Workflow Dispatched Successfully',
    titleAr: 'تم إطلاق مسار العمل بنجاح',
    descEn: 'Your automation pipeline and publishing targets are running smoothly.',
    descAr: 'يعمل خط الأتمتة وأهداف النشر الخاصة بك بنجاح.',
    tone: 'ok',
  },
  success: {
    badge: 'SUCCESS',
    titleEn: 'Action Completed Successfully',
    titleAr: 'تم تنفيذ العملية بنجاح',
    descEn: 'Your changes have been saved and synchronized.',
    descAr: 'تم حفظ التغييرات ومزامنتها في مساحة العمل.',
    tone: 'ok',
  },
  problem: {
    badge: 'ACTION BLOCKED',
    titleEn: 'Attention Required',
    titleAr: 'يرجى الانتباه والمراجعة',
    descEn: 'Could not complete the requested operation — please review the details.',
    descAr: 'تعذّر إتمام العملية المطلوبة — يرجى مراجعة التفاصيل.',
    tone: 'bad',
  },
  login: {
    badge: 'AUTHENTICATED',
    titleEn: 'Welcome Back to UwUMat9',
    titleAr: 'أهلًا بك مجددًا في UwUMat9',
    descEn: 'Your session is verified and encrypted.',
    descAr: 'تم التحقق من جلستك وتأمينها بالكامل.',
    tone: 'ok',
  },
  working: {
    badge: 'PROCESSING',
    titleEn: 'Broker Engine Working…',
    titleAr: 'محرك السمسار يعمل الآن…',
    descEn: 'Executing your request and validating guardrails in real time.',
    descAr: 'جارٍ تنفيذ طلبك والتحقق من قواعد الحماية لحظيًا.',
    tone: 'brand',
  },
  welcome: {
    badge: 'UWUMAT9 BROKER',
    titleEn: 'UwUMat9 Automation Broker',
    titleAr: 'سمسار الأتمتة UwUMat9',
    descEn: 'Ready to orchestrate your workflows and autonomous channels.',
    descAr: 'جاهز لقيادة مسارات الأتمتة والقنوات الذكية.',
    tone: 'brand',
  },
  error404: {
    badge: '404 NOT FOUND',
    titleEn: 'Route Not Found',
    titleAr: 'المسار غير موجود',
    descEn: 'The requested page could not be located.',
    descAr: 'تعذّر العثور على الصفحة المطلوبة.',
    tone: 'warn',
  },
  ai_idle: {
    badge: 'AI ASSISTANT',
    titleEn: 'AI Broker Standing By',
    titleAr: 'المساعد الذكي في وضع الاستعداد',
    descEn: 'Ready for your questions about clips, scheduling, and engine health.',
    descAr: 'جاهز لاستفساراتك حول المقاطع والجدولة وحالة المحركات.',
    tone: 'info',
  },
  ai_listening: {
    badge: 'AI LISTENING',
    titleEn: 'Listening to Your Prompt…',
    titleAr: 'يستمع لما تكتبه الآن…',
    descEn: 'Preparing tool context as you type.',
    descAr: 'يجهّز سياق الأدوات أثناء كتابتك.',
    tone: 'ok',
  },
  ai_thinking: {
    badge: 'AI THINKING',
    titleEn: 'Analyzing & Checking Guardrails…',
    titleAr: 'يحلّل الطلب ويفحص الصلاحيات…',
    descEn: 'Verifying tool contracts before generating a response.',
    descAr: 'يتحقق من عقود الأدوات قبل توليد الإجابة.',
    tone: 'brand',
  },
  ai_speaking: {
    badge: 'AI STREAMING',
    titleEn: 'Streaming Broker Action Plan',
    titleAr: 'يبثّ خطة التنفيذ المقترحة',
    descEn: 'Delivering guarded tool insights and recommendations.',
    descAr: 'يعرض النتائج والتوصيات المحروسة.',
    tone: 'ok',
  },
  ai_error: {
    badge: 'AI GUARDRAIL',
    titleEn: 'Guardrail / Permission Alert',
    titleAr: 'تنبيه حارس الصلاحيات',
    descEn: 'Unauthorized write action blocked by evaluatePublishGuard.',
    descAr: 'تم إيقاف عملية كتابة غير مصرّح بها بواسطة حارس النشر.',
    tone: 'bad',
  },
}

export function MascotProvider({
  children,
  restState = 'welcome',
}: {
  children: React.ReactNode
  restState?: UwuState
}) {
  const [customRestState, setCustomRestState] = useState<UwuState>(restState)
  const [isOffline, setIsOffline] = useState(false)
  const [onlineRecovery, setOnlineRecovery] = useState(false)
  const [integrationError, setIntegrationErrorState] = useState<IntegrationEngine | null>(null)
  const [isWorking, setIsWorking] = useState(false)
  const [workingMessage, setWorkingMessage] = useState<string | undefined>(undefined)
  const [transientState, setTransientState] = useState<UwuState | null>(null)
  const [popupEvent, setPopupEvent] = useState<{
    id: number
    state: UwuState
    title?: string
    message?: string
  } | null>(null)
  const timerRef = useRef<number | null>(null)

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null && typeof window !== 'undefined') {
      window.clearTimeout(timerRef.current)
      timerRef.current = null
    }
  }, [])

  const dismissPopup = useCallback(() => {
    clearTimer()
    setTransientState(null)
    setPopupEvent(null)
  }, [clearTimer])

  const flash = useCallback(
    (nextState: UwuState, durationMs = 4200, meta?: MascotEventMeta) => {
      clearTimer()
      setTransientState(nextState)
      setPopupEvent({
        id: Date.now() + Math.floor(Math.random() * 1000),
        state: nextState,
        title: meta?.title,
        message: meta?.message,
      })
      if (typeof window !== 'undefined' && durationMs > 0) {
        timerRef.current = window.setTimeout(() => {
          setTransientState(null)
          setPopupEvent(null)
          timerRef.current = null
        }, durationMs)
      }
    },
    [clearTimer],
  )

  useEffect(() => {
    if (typeof window === 'undefined') return
    const onCustomEvent = (e: Event) => {
      const detail = (e as CustomEvent<MascotEventPayload>).detail
      if (!detail?.state) return
      flash(detail.state, detail.durationMs ?? 4200, {
        title: detail.title,
        message: detail.message,
      })
    }
    window.addEventListener(MASCOT_EVENT_NAME, onCustomEvent)
    return () => window.removeEventListener(MASCOT_EVENT_NAME, onCustomEvent)
  }, [flash])

  const startWorking = useCallback((message?: string) => {
    setWorkingMessage(message)
    setIsWorking(true)
  }, [])

  const stopWorking = useCallback(() => {
    setIsWorking(false)
    setWorkingMessage(undefined)
  }, [])

  const trackAsync = useCallback(
    async <T,>(
      promise: Promise<T>,
      options?: {
        workingState?: UwuState
        successState?: UwuState
        errorState?: UwuState
        successDurationMs?: number
        errorDurationMs?: number
        successMessage?: string
        errorMessage?: string
      },
    ): Promise<T> => {
      clearTimer()
      setIsWorking(true)
      if (options?.workingState && options.workingState !== 'working') {
        setTransientState(options.workingState)
      }
      try {
        const result = await promise
        setIsWorking(false)
        flash(options?.successState ?? 'success', options?.successDurationMs ?? 3800, {
          message: options?.successMessage,
        })
        return result
      } catch (err) {
        setIsWorking(false)
        flash(options?.errorState ?? 'problem', options?.errorDurationMs ?? 4500, {
          message: options?.errorMessage,
        })
        throw err
      }
    },
    [clearTimer, flash],
  )

  const setIntegrationError = useCallback(
    (engine: IntegrationEngine | null) => {
      setIntegrationErrorState(engine)
      if (engine) {
        const errState: UwuState =
          engine === 'n8n'
            ? 'n8n_problem'
            : engine === 'zapier'
              ? 'zapier_problem'
              : engine === 'albato'
                ? 'albato_problem'
                : 'factory_problem'
        flash(errState, 5000)
      }
    },
    [flash],
  )

  useEffect(() => {
    if (typeof window === 'undefined') return

    const handleOffline = () => {
      setIsOffline(true)
      setOnlineRecovery(false)
    }

    const handleOnline = () => {
      setIsOffline(false)
      setOnlineRecovery(true)
      const t = window.setTimeout(() => {
        setOnlineRecovery(false)
      }, 2800)
      return () => window.clearTimeout(t)
    }

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setIsOffline(true)
    }

    window.addEventListener('offline', handleOffline)
    window.addEventListener('online', handleOnline)
    return () => {
      window.removeEventListener('offline', handleOffline)
      window.removeEventListener('online', handleOnline)
    }
  }, [])

  useEffect(() => () => clearTimer(), [clearTimer])

  const resolvedState = useMemo<UwuState>(() => {
    if (isOffline) return 'problem'
    if (onlineRecovery) return 'success'
    if (integrationError === 'n8n') return 'n8n_problem'
    if (integrationError === 'zapier') return 'zapier_problem'
    if (integrationError === 'albato') return 'albato_problem'
    if (integrationError === 'factory') return 'factory_problem'
    if (isWorking) return 'working'
    if (transientState) return transientState
    return customRestState
  }, [isOffline, onlineRecovery, integrationError, isWorking, transientState, customRestState])

  const activePopup = useMemo(() => {
    if (isOffline) {
      return {
        key: 'offline',
        state: 'problem' as UwuState,
        titleEn: 'You Are Currently Offline',
        titleAr: 'أنت غير متصل بالإنترنت',
        descEn: 'Changes will automatically sync as soon as your connection returns.',
        descAr: 'ستتم مزامنة التغييرات تلقائيًا فور عودة الاتصال.',
      }
    }
    if (onlineRecovery) {
      return {
        key: 'online',
        state: 'success' as UwuState,
        titleEn: 'Connection Restored',
        titleAr: 'عاد الاتصال بالإنترنت',
        descEn: 'All broker channels and live telemetry are back online.',
        descAr: 'عادت جميع قنوات السمسار والمزامنة اللحظية للعمل.',
      }
    }
    if (isWorking) {
      return {
        key: 'working',
        state: 'working' as UwuState,
        titleEn: undefined,
        titleAr: undefined,
        descEn: workingMessage,
        descAr: workingMessage,
      }
    }
    if (popupEvent) {
      return {
        key: String(popupEvent.id),
        state: popupEvent.state,
        titleEn: popupEvent.title,
        titleAr: popupEvent.title,
        descEn: popupEvent.message,
        descAr: popupEvent.message,
      }
    }
    return null
  }, [isOffline, onlineRecovery, isWorking, workingMessage, popupEvent])

  const value = useMemo<MascotContextValue>(
    () => ({
      state: resolvedState,
      flash,
      dismissPopup,
      trackAsync,
      setIntegrationError,
      setRestState: setCustomRestState,
      startWorking,
      stopWorking,
      isOffline,
    }),
    [
      resolvedState,
      flash,
      dismissPopup,
      trackAsync,
      setIntegrationError,
      startWorking,
      stopWorking,
      isOffline,
    ],
  )

  return (
    <MascotContext.Provider value={value}>
      {children}
      <MascotEventPopup active={activePopup} onDismiss={dismissPopup} />
    </MascotContext.Provider>
  )
}

/**
 * Floating Air-Mascot Event Popup.
 *
 * The `<Uwu />` mascot stands completely in the air (`واقفة على الهواء`) with ZERO
 * container box, border, or background around it — hovering directly above a sleek
 * obsidian glass status pill when any event occurs.
 */
function MascotEventPopup({
  active,
  onDismiss,
}: {
  active: {
    key: string
    state: UwuState
    titleEn?: string
    titleAr?: string
    descEn?: string
    descAr?: string
  } | null
  onDismiss: () => void
}) {
  const { locale } = usePrefs()
  const isAr = locale === 'ar'

  const copy = active ? EVENT_COPY[active.state] ?? EVENT_COPY.welcome : null
  const title = active && copy ? (isAr ? active.titleAr ?? copy.titleAr : active.titleEn ?? copy.titleEn) : ''
  const desc = active && copy ? (isAr ? active.descAr ?? copy.descAr : active.descEn ?? copy.descEn) : ''

  const toneDot =
    copy?.tone === 'ok'
      ? 'bg-success-lift'
      : copy?.tone === 'bad'
        ? 'bg-critical-lift'
        : copy?.tone === 'warn'
          ? 'bg-warning-lift'
          : copy?.tone === 'info'
            ? 'bg-info-lift'
            : 'bg-brand-lift'

  const auraGradient =
    copy?.tone === 'ok'
      ? 'radial-gradient(circle, rgba(62, 207, 142, 0.28) 0%, transparent 70%)'
      : copy?.tone === 'bad'
        ? 'radial-gradient(circle, rgba(255, 107, 90, 0.28) 0%, transparent 70%)'
        : copy?.tone === 'warn'
          ? 'radial-gradient(circle, rgba(229, 168, 59, 0.28) 0%, transparent 70%)'
          : 'radial-gradient(circle, rgba(255, 138, 92, 0.30) 0%, transparent 70%)'

  return (
    <AnimatePresence>
      {active && copy ? (
        <motion.div
          key={active.key}
          role={copy.tone === 'bad' ? 'alert' : 'status'}
          aria-live="polite"
          initial={{ opacity: 0, y: 28, scale: 0.88 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 18, scale: 0.92 }}
          transition={{ duration: 0.32, ease: EASE }}
          className="no-print pointer-events-none fixed bottom-5 end-5 z-[95] flex flex-col items-center sm:bottom-7 sm:end-7"
        >
          {/* Containerless Mascot Floating on Air (على الهواء بدون أي حاوية) */}
          <motion.div
            animate={{ y: [0, -6, 0] }}
            transition={{ duration: 3.2, repeat: Infinity, ease: 'easeInOut' }}
            className="pointer-events-auto relative flex items-center justify-center"
          >
            <span
              aria-hidden
              className="pointer-events-none absolute h-[148px] w-[148px] rounded-full"
              style={{ background: auraGradient }}
            />
            <Uwu state={active.state} size={168} label={title} />
          </motion.div>

          {/* Sleek Floating Event Pill Underneath */}
          <div
            className="pointer-events-auto relative -mt-3 flex w-[308px] max-w-[calc(100vw-32px)] items-start gap-3 rounded-card border border-ink-800 bg-ink-900 px-3.5 py-3 text-white shadow-pop"
            style={{
              backgroundColor: '#111014',
              backgroundImage: 'linear-gradient(155deg, #16151A 0%, #0E0D10 100%)',
            }}
          >
            <span className="relative mt-1 grid h-3.5 w-3.5 shrink-0 place-items-center">
              <span className={cn('h-2 w-2 rounded-full', toneDot)} />
              <span
                aria-hidden
                className={cn('absolute inset-0 animate-pulse-ring rounded-full border border-white/30')}
              />
            </span>

            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <span className="ltr-num font-mono text-mono-xs font-semibold uppercase tracking-caps text-brand-lift">
                  {copy.badge}
                </span>
                <button
                  type="button"
                  onClick={onDismiss}
                  aria-label={isAr ? 'إغلاق' : 'Dismiss'}
                  className="rounded-xs px-1 font-mono text-xs text-white/45 transition-colors hover:bg-white/10 hover:text-white"
                >
                  ×
                </button>
              </div>
              <p className="mt-0.5 text-body font-semibold leading-snug text-white">{title}</p>
              {desc ? (
                <p className="mt-0.5 text-xs leading-relaxed text-white/70">{desc}</p>
              ) : null}
            </div>
          </div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  )
}

/**
 * `useMascot` — Priority state controller hook.
 * Can be used inside `<MascotProvider>` or standalone within a component.
 */
export function useMascot(defaultRestState: UwuState = 'welcome'): MascotContextValue {
  const ctx = useContext(MascotContext)

  const [localRest, setLocalRest] = useState<UwuState>(defaultRestState)
  const [localTransient, setLocalTransient] = useState<UwuState | null>(null)
  const [localWorking, setLocalWorking] = useState(false)
  const [localError, setLocalError] = useState<IntegrationEngine | null>(null)
  const [localOffline, setLocalOffline] = useState(false)
  const timerRef = useRef<number | null>(null)

  useEffect(() => {
    if (ctx || typeof window === 'undefined') return
    const onOff = () => setLocalOffline(true)
    const onOn = () => setLocalOffline(false)
    window.addEventListener('offline', onOff)
    window.addEventListener('online', onOn)
    return () => {
      window.removeEventListener('offline', onOff)
      window.removeEventListener('online', onOn)
    }
  }, [ctx])

  const localFlash = useCallback(
    (nextState: UwuState, durationMs = 4200, meta?: MascotEventMeta) => {
      if (timerRef.current) window.clearTimeout(timerRef.current)
      setLocalTransient(nextState)
      emitMascotEvent({
        state: nextState,
        durationMs,
        title: meta?.title,
        message: meta?.message,
      })
      if (durationMs > 0 && typeof window !== 'undefined') {
        timerRef.current = window.setTimeout(() => {
          setLocalTransient(null)
          timerRef.current = null
        }, durationMs)
      }
    },
    [],
  )

  const localDismiss = useCallback(() => {
    if (timerRef.current) window.clearTimeout(timerRef.current)
    setLocalTransient(null)
  }, [])

  const localTrackAsync = useCallback(
    async <T,>(
      promise: Promise<T>,
      options?: {
        workingState?: UwuState
        successState?: UwuState
        errorState?: UwuState
        successDurationMs?: number
        errorDurationMs?: number
        successMessage?: string
        errorMessage?: string
      },
    ): Promise<T> => {
      setLocalWorking(true)
      try {
        const res = await promise
        setLocalWorking(false)
        localFlash(options?.successState ?? 'success', options?.successDurationMs ?? 3800, {
          message: options?.successMessage,
        })
        return res
      } catch (e) {
        setLocalWorking(false)
        localFlash(options?.errorState ?? 'problem', options?.errorDurationMs ?? 4500, {
          message: options?.errorMessage,
        })
        throw e
      }
    },
    [localFlash],
  )

  if (ctx) return ctx

  const state: UwuState = localOffline
    ? 'problem'
    : localError === 'n8n'
      ? 'n8n_problem'
      : localError === 'zapier'
        ? 'zapier_problem'
        : localError === 'albato'
          ? 'albato_problem'
          : localError === 'factory'
            ? 'factory_problem'
            : localWorking
              ? 'working'
              : (localTransient ?? localRest)

  return {
    state,
    flash: localFlash,
    dismissPopup: localDismiss,
    trackAsync: localTrackAsync,
    setIntegrationError: setLocalError,
    setRestState: setLocalRest,
    startWorking: () => setLocalWorking(true),
    stopWorking: () => setLocalWorking(false),
    isOffline: localOffline,
  }
}
