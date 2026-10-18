'use client';

import { AnimatePresence, motion } from 'framer-motion';
import Image from 'next/image';
import Link from 'next/link';
import { useEffect, useState } from 'react';

import { getSiteContent, type PlatformMark, type Rotator as RotatorItem } from './content';
import { FramePreview } from './FramePreview';
import { GlassSlider } from './GlassSlider';
import { FloatingBrandIcon, HeroCluster } from './PlatformMarks';
import { cn } from '@/lib/cn';
import { EASE } from '@/lib/motion';
import { usePrefs } from '@/lib/prefs';
import { RevealBlock } from '@/components/motion/Reveal';
import { useReduce } from '@/components/motion/reduce';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { emitMascotEvent } from '@/components/uwu/useMascot';

interface ScenarioPreset {
  id: string;
  badgeEn: string;
  badgeAr: string;
  intentEn: string;
  intentAr: string;
  engine: string;
  latency: string;
  color: string;
}

const SCENARIO_PRESETS: ScenarioPreset[] = [
  {
    id: 'viral-factory',
    badgeEn: 'Viral 9:16 Media Factory',
    badgeAr: 'مصنع المقاطع الفيروسية 9:16',
    intentEn: 'Ingest 1h stream → extract 5 viral 9:16 cuts → auto-caption & schedule across 5 networks',
    intentAr: 'سحب فيديو طويل ← استخراج 5 مقاطع 9:16 ← كتابة وصف ذكي وجدولة عبر 5 منصات',
    engine: 'n8n DAG + AI Vision + R2 Vault',
    latency: '18ms route',
    color: '#E04F26',
  },
  {
    id: 'webhook-sync',
    badgeEn: 'Multi-Engine Webhook Sync',
    badgeAr: 'مزامنة محركات الأتمتة',
    intentEn: 'Listen to Stripe/CRM webhook → enrich via AI agent → fan out to n8n, Zapier & Albato',
    intentAr: 'استقبال Webhook فوري ← إثراء البيانات بالذكاء الاصطناعي ← توزيع متوازٍ عبر n8n و Zapier و Albato',
    engine: 'Samsar Broker + Zapier + Albato',
    latency: '12ms fanout',
    color: '#38BDF8',
  },
  {
    id: 'ai-guard',
    badgeEn: 'Autonomous AI Guardrail',
    badgeAr: 'حوكمة الوكيل الذكي',
    intentEn: 'Audit outbound social & API payloads → verify brand policy → hold write-lane for 1-click sign-off',
    intentAr: 'فحص المخرجات تلقائيًا ← التحقق من سياسات الأمان ← فتح مسار الاعتماد بضغطة واحدة',
    engine: 'Cognitive Cortex + Write-Gate',
    latency: '99.4% accuracy',
    color: '#A855F7',
  },
  {
    id: 'cloud-mesh',
    badgeEn: 'Cloud Vault & Asset Sync',
    badgeAr: 'خزنة السحابة المشفرة',
    intentEn: 'Stream raw masters from AWS S3 / Cloudflare R2 → transcode edge variants → sign OAuth tokens',
    intentAr: 'مزامنة الملفات من AWS S3 و Cloudflare R2 ← معالجة سحابية مشفرة ← توقيع مفاتيح OAuth2',
    engine: 'AWS S3 · Cloudflare R2 · AES-256',
    latency: '0-egress',
    color: '#2DD4BF',
  },
];

const PLATFORM_SCENARIOS: Record<
  PlatformMark['key'],
  { specEn: string; specAr: string; intentEn: string; intentAr: string }
> = {
  youtube: {
    specEn: 'YouTube Shorts · 9:16 Auto-Cut · Shelf-Safe Title · OAuth v3 Ready',
    specAr: 'YouTube Shorts · قص رأسي 9:16 · عنوان متوافق مع التوصيات · ربط OAuth v3',
    intentEn: 'Auto-cut long YouTube video into 5 vertical 9:16 Shorts with high-CTR titles',
    intentAr: 'تحويل فيديو يوتيوب طويل إلى 5 مقاطع Shorts رأسية بعناوين عالية الجذب',
  },
  facebook: {
    specEn: 'Facebook Reels · First-Line Hook Optimizer · Meta Graph API v19',
    specAr: 'Facebook Reels · تحسين خُطّاف السطر الأول · ربط Meta Graph API',
    intentEn: 'Publish native Facebook Reels with pre-fold hooks and cross-page analytics sync',
    intentAr: 'نشر مقاطع Facebook Reels مع صياغة ذكية للسطر الأول ومزامنة التحليلات',
  },
  instagram: {
    specEn: 'Instagram Reels · AI Frame Cover Picker · Contextual Hashtag Weaving',
    specAr: 'Instagram Reels · اختيار ذكي لغلاف المقطع · توزيع سياقي للوسوم',
    intentEn: 'Generate Instagram Reels with AI-selected cover frames and peak-hour scheduling',
    intentAr: 'إنتاج مقاطع Instagram Reels مع اختيار أفضل لقطة غلاف وجدولة في ذروة التفاعل',
  },
  tiktok: {
    specEn: 'TikTok Direct Post · Lower-Third UI Safe Zone · Creator Info API',
    specAr: 'TikTok Direct Post · مراعاة الهوامش الآمنة للواجهة · ربط مباشر للحساب',
    intentEn: 'Frame 9:16 TikTok cuts with UI-safe captions and auto-publish at peak velocity',
    intentAr: 'ضبط مقاطع TikTok ضمن المساحة الآمنة للواجهة والنشر التلقائي في ذروة المشاهدات',
  },
  snapchat: {
    specEn: 'Snapchat Spotlight · Zero-Dead-Air First Second · Edge-Clean Framing',
    specAr: 'Snapchat Spotlight · انطلاق صوتي من الثانية الأولى · كادر نقي بلا حواف',
    intentEn: 'Dispatch fast-paced Snapchat Spotlight cuts with instant audio hooks',
    intentAr: 'إطلاق مقاطع Snapchat Spotlight سريعة الإيقاع مع بداية صوتية خاطفة',
  },
};

export function SiteHero() {
  const { locale } = usePrefs();
  const isAr = locale === 'ar';
  const { PLATFORM_MARKS } = getSiteContent(locale);

  const [activePlatform, setActivePlatform] = useState<PlatformMark['key'] | null>(null);
  const [activePreset, setActivePreset] = useState<string>(SCENARIO_PRESETS[0]!.id);
  const [intentValue, setIntentValue] = useState<string>('');
  const [simStep, setSimStep] = useState<number>(0);

  // Run a 4-step pipeline simulation whenever a scenario or platform is triggered
  const triggerSimulation = (text: string, label?: string) => {
    setIntentValue(text);
    setSimStep(1);
    window.setTimeout(() => setSimStep(2), 380);
    window.setTimeout(() => setSimStep(3), 780);
    window.setTimeout(() => setSimStep(4), 1180);
    if (label) {
      emitMascotEvent({
        state: 'working',
        title: isAr ? `تجهيز مسار: ${label}` : `Simulating: ${label}`,
        message: isAr
          ? 'يقوم سمسار بتفكيك الهدف وتوجيه العُقد عبر n8n والذكاء الاصطناعي'
          : 'Samsar Broker is compiling intent AST and routing DAG nodes',
        durationMs: 3600,
      });
    }
  };

  const handleSelectPlatform = (mark: PlatformMark) => {
    setActivePlatform(mark.key);
    const p = PLATFORM_SCENARIOS[mark.key];
    triggerSimulation(isAr ? p.intentAr : p.intentEn, mark.label);
  };

  const handleSelectPreset = (preset: ScenarioPreset) => {
    setActivePlatform(null);
    setActivePreset(preset.id);
    triggerSimulation(
      isAr ? preset.intentAr : preset.intentEn,
      isAr ? preset.badgeAr : preset.badgeEn,
    );
  };

  const selectedMark = activePlatform
    ? PLATFORM_MARKS.find((m) => m.key === activePlatform)
    : undefined;

  return (
    <section id="top" className="relative isolate overflow-hidden">
      <Backdrop />

      <div className="relative mx-auto max-w-shell px-4 lg:px-6">
        <CropMarks />
        <RevealBlock className="pt-[clamp(14px,2.5vw,32px)] text-center">
          <HeroCluster activeKey={activePlatform} onSelectPlatform={handleSelectPlatform}>
            <HeroWordmark
              onPulse={() => {
                const nextPreset =
                  SCENARIO_PRESETS[
                    (SCENARIO_PRESETS.findIndex((p) => p.id === activePreset) + 1) %
                      SCENARIO_PRESETS.length
                  ] ?? SCENARIO_PRESETS[0]!;
                handleSelectPreset(nextPreset);
              }}
            />
          </HeroCluster>

          {/* Interactive Platform Telemetry Pill when any 3D floating icon is clicked */}
          <AnimatePresence mode="wait">
            {selectedMark ? (
              <motion.div
                key={selectedMark.key}
                initial={{ opacity: 0, y: -6, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -6, scale: 0.96 }}
                transition={{ duration: 0.22, ease: EASE }}
                className="mx-auto mb-2 inline-flex flex-wrap items-center justify-center gap-2 rounded-full border border-ink-200 bg-white px-3.5 py-1 shadow-card"
              >
                <FloatingBrandIcon mark={selectedMark} size={18} />
                <span className="font-mono text-mono-xs font-semibold text-ink-900">
                  {isAr
                    ? PLATFORM_SCENARIOS[selectedMark.key].specAr
                    : PLATFORM_SCENARIOS[selectedMark.key].specEn}
                </span>
                <button
                  type="button"
                  onClick={() => setActivePlatform(null)}
                  className="ms-1 text-mono-xs text-ink-400 hover:text-ink-900"
                  aria-label={isAr ? 'إغلاق' : 'Clear'}
                >
                  ✕
                </button>
              </motion.div>
            ) : null}
          </AnimatePresence>

          <Promise />
          <Capsule
            value={intentValue}
            onChange={setIntentValue}
            activePreset={activePreset}
            onSelectPreset={handleSelectPreset}
            simStep={simStep}
            onSimulate={() =>
              triggerSimulation(
                intentValue ||
                  (isAr ? SCENARIO_PRESETS[0]!.intentAr : SCENARIO_PRESETS[0]!.intentEn),
                isAr ? 'مسار سمسار الذاتي' : 'Samsar Live Pipeline',
              )
            }
          />
        </RevealBlock>

        <RevealBlock delay={0.1} className="mt-[clamp(18px,2.2vw,28px)] text-center">
          <div className="mx-auto w-full max-w-[1060px]">
            <GlassSlider />
          </div>
        </RevealBlock>

        <RevealBlock delay={0.18} className="mt-[clamp(18px,2.2vw,28px)] pb-[clamp(24px,3vw,44px)]">
          <div className="mx-auto w-full max-w-[1080px]">
            <FramePreview />
          </div>
        </RevealBlock>
      </div>
    </section>
  );
}

function HeroWordmark({ onPulse }: { onPulse: () => void }) {
  const reduce = useReduce();
  const { locale } = usePrefs();
  const isAr = locale === 'ar';
  const [burst, setBurst] = useState(0);

  return (
    <div className="relative flex items-center justify-center p-2">
      {/* Subtle counter-rotating geometric ring around the central logo */}
      <motion.span
        aria-hidden
        animate={reduce ? undefined : { rotate: 360 }}
        transition={{ duration: 36, repeat: Infinity, ease: 'linear' }}
        className="pointer-events-none absolute h-[172px] w-[172px] rounded-full border border-dashed border-brand-500/25"
      />

      {burst > 0 ? (
        <motion.span
          key={burst}
          aria-hidden
          initial={{ scale: 0.8, opacity: 0.75 }}
          animate={{ scale: 1.65, opacity: 0 }}
          transition={{ duration: 0.7, ease: EASE }}
          className="pointer-events-none absolute h-[156px] w-[156px] rounded-full border-2 border-brand-500"
        />
      ) : null}

      {/* Floating 4-point starlight accent */}
      <motion.svg
        viewBox="0 0 24 24"
        width={18}
        height={18}
        aria-hidden
        animate={
          reduce
            ? undefined
            : {
                y: [0, -6, 0],
                scale: [0.85, 1.2, 0.85],
                opacity: [0.55, 1, 0.55],
              }
        }
        transition={{ duration: 3.4, repeat: Infinity, ease: 'easeInOut' }}
        className="pointer-events-none absolute -end-2 top-2 text-brand-500"
      >
        <path
          fill="currentColor"
          d="M12 1.5C13.1 7.6 16.4 10.9 22.5 12C16.4 13.1 13.1 16.4 12 22.5C10.9 16.4 7.6 13.1 1.5 12C7.6 10.9 10.9 7.6 12 1.5Z"
        />
      </motion.svg>

      <motion.button
        type="button"
        onClick={() => {
          setBurst((n) => n + 1);
          onPulse();
        }}
        whileHover={{ scale: 1.07 }}
        whileTap={{ scale: 0.94 }}
        aria-label={
          isAr
            ? 'نواة UwUMat9 — اضغط لتشغيل سيناريو أتمتة تفاعلي'
            : 'UwUMat9 Core — Click to cycle interactive automation scenario'
        }
        animate={
          reduce
            ? undefined
            : {
                y: [0, -8, 0],
                rotateZ: [0, 1.5, -1.5, 0],
              }
        }
        transition={{
          y: { duration: 5.4, repeat: Infinity, ease: 'easeInOut' },
          rotateZ: { duration: 7.2, repeat: Infinity, ease: 'easeInOut' },
        }}
        className="group/logo relative flex cursor-pointer items-center justify-center rounded-full outline-offset-4"
      >
        <Image
          src="/brand/logo.png"
          alt="UwUMat9"
          width={136}
          height={136}
          priority
          draggable={false}
          className="select-none object-contain"
          style={{
            filter:
              'drop-shadow(0 16px 28px rgba(224, 79, 38, 0.26)) drop-shadow(0 4px 10px rgba(18, 17, 21, 0.12))',
          }}
        />
      </motion.button>
    </div>
  );
}

function Promise() {
  const { locale } = usePrefs();
  const isAr = locale === 'ar';
  const { HERO, HEADLINE_ROTATE } = getSiteContent(locale);

  return (
    <div className="mx-auto mt-1 max-w-[60ch]">
      <div className="mb-3 inline-flex items-center gap-2 rounded-full border border-ink-200 bg-white/90 px-3 py-1 shadow-hair backdrop-blur-md">
        <span className="h-1.5 w-1.5 rounded-full bg-brand-500 animate-pulse" />
        <span className="eyebrow-latin font-mono text-mono-xs font-semibold text-ink-700">
          {isAr
            ? 'محرك سمسار للأتمتة المستقلة · الإصدار 2.4 · تفاعلي بالكامل'
            : 'SAMSAR AUTONOMOUS BROKER · v2.4 LIVE INTERACTIVE ENGINE'}
        </span>
      </div>

      <h1 className="flex flex-col items-center justify-center gap-1.5 text-balance text-site-title font-bold text-ink-900">
        <span className="bidi-isolate">{HERO.title}</span>
        <Rotator />
        <span className="sr-only">{HEADLINE_ROTATE.map((r) => r.label).join(', ')}</span>
      </h1>

      <p className="mx-auto mt-3.5 max-w-[54ch] text-balance text-site-lede leading-relaxed text-ink-600">
        {HERO.description}
      </p>
    </div>
  );
}

function resolveGradient(item: RotatorItem): string {
  if ('gradient' in item) return item.gradient;
  if ('color' in item) return `linear-gradient(90deg, ${item.color} 0%, #D9542B 100%)`;
  return 'linear-gradient(90deg, #D9542B 0%, #FF8A5C 50%, #833AB4 100%)';
}

function Rotator() {
  const reduce = useReduce();
  const { locale } = usePrefs();
  const isAr = locale === 'ar';
  const { HEADLINE_ROTATE } = getSiteContent(locale);
  const [i, setI] = useState(0);

  useEffect(() => {
    if (reduce) return;
    const id = window.setInterval(() => setI((n) => (n + 1) % HEADLINE_ROTATE.length), 2800);
    return () => window.clearInterval(id);
  }, [reduce, HEADLINE_ROTATE.length]);

  const item = HEADLINE_ROTATE[i % HEADLINE_ROTATE.length];
  if (!item) return null;

  const grad = resolveGradient(item);

  return (
    <button
      type="button"
      onClick={() => setI((n) => (n + 1) % HEADLINE_ROTATE.length)}
      title={isAr ? 'اضغط لتبديل محور الأتمتة' : 'Click to cycle automation domain'}
      className="relative inline-grid cursor-pointer place-items-center outline-offset-4"
    >
      {/* Invisible sizer so layout width/height stays rock-solid with zero CLS */}
      {HEADLINE_ROTATE.map((r) => (
        <span
          key={r.label}
          className="invisible col-start-1 row-start-1 whitespace-nowrap px-5 py-1"
        >
          {r.label}
        </span>
      ))}

      <AnimatePresence mode="wait" initial={false}>
        <motion.span
          key={item.label}
          initial={
            reduce
              ? { opacity: 0 }
              : { opacity: 0, y: 20, scale: 0.94, filter: 'blur(8px)' }
          }
          animate={
            reduce
              ? { opacity: 1 }
              : { opacity: 1, y: 0, scale: 1, filter: 'blur(0px)' }
          }
          exit={
            reduce
              ? { opacity: 0 }
              : { opacity: 0, y: -18, scale: 0.95, filter: 'blur(8px)' }
          }
          transition={{ duration: 0.48, ease: [0.22, 1, 0.36, 1] }}
          className="relative col-start-1 row-start-1 inline-flex items-center gap-2.5 whitespace-nowrap rounded-full border border-ink-200/80 bg-white/85 px-5 py-1 shadow-card backdrop-blur-md transition-transform hover:scale-[1.02]"
        >
          <span
            aria-hidden
            className="pointer-events-none absolute inset-0 -z-10 rounded-full opacity-25 blur-md"
            style={{ background: grad }}
          />

          <motion.svg
            viewBox="0 0 24 24"
            width={18}
            height={18}
            aria-hidden
            animate={reduce ? undefined : { rotate: [0, 90, 180], scale: [0.9, 1.15, 0.9] }}
            transition={{ duration: 2.8, repeat: Infinity, ease: 'easeInOut' }}
            className="shrink-0 text-brand-500"
          >
            <path
              fill="currentColor"
              d="M12 1.5C13.1 7.6 16.4 10.9 22.5 12C16.4 13.1 13.1 16.4 12 22.5C10.9 16.4 7.6 13.1 1.5 12C7.6 10.9 10.9 7.6 12 1.5Z"
            />
          </motion.svg>

          <span
            style={{
              backgroundImage: grad,
              WebkitBackgroundClip: 'text',
              backgroundClip: 'text',
              color: 'transparent',
            }}
            className="pb-[0.04em]"
          >
            {item.label}
          </span>
        </motion.span>
      </AnimatePresence>
    </button>
  );
}

function Backdrop() {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 -z-10">
      <span className="site-dots mask-fade-b absolute inset-0" />

      <span className="site-aurora-cool absolute start-0 top-0 h-[66%] w-[72%]" />
      <span className="site-aurora-warm absolute bottom-0 end-0 h-[56%] w-[70%]" />

      <span className="hero-pool absolute inset-0" />
      <span className="hero-vignette absolute inset-0" />

      <span className="sec-grain absolute inset-0" />

      <span className="site-horizon absolute inset-x-0 bottom-0 h-[54%]" />
    </div>
  );
}

function CropMarks() {
  const CORNERS = [
    'top-0 start-0 border-l-2 border-t-2 rtl:border-l-0 rtl:border-r-2',
    'top-0 end-0 border-r-2 border-t-2 rtl:border-l-2 rtl:border-r-0',
    'bottom-0 start-0 border-b-2 border-l-2 rtl:border-l-0 rtl:border-r-2',
    'bottom-0 end-0 border-b-2 border-r-2 rtl:border-l-2 rtl:border-r-0',
  ];
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 hidden lg:block">
      {CORNERS.map((where) => (
        <span key={where} className={cn('hero-mark absolute h-[14px] w-[14px]', where)} />
      ))}
    </div>
  );
}

function Capsule({
  value,
  onChange,
  activePreset,
  onSelectPreset,
  simStep,
  onSimulate,
}: {
  value: string;
  onChange: (v: string) => void;
  activePreset: string;
  onSelectPreset: (preset: ScenarioPreset) => void;
  simStep: number;
  onSimulate: () => void;
}) {
  const reduce = useReduce();
  const { locale, dir } = usePrefs();
  const isAr = locale === 'ar';
  const { HERO } = getSiteContent(locale);
  const sweep = dir === 'rtl' ? ['110%', '-220%'] : ['-110%', '220%'];

  const currentPreset =
    SCENARIO_PRESETS.find((p) => p.id === activePreset) ?? SCENARIO_PRESETS[0]!;

  return (
    <div className="mx-auto mt-5 w-full max-w-[840px]">
      <form
        action="https://dashboard.uwumat9.com/signup"
        method="get"
        onSubmit={(e) => {
          if (simStep === 0) {
            e.preventDefault();
            onSimulate();
          }
        }}
      >
        <div className="relative flex h-[50px] items-center gap-3 overflow-hidden rounded-card border border-ink-200 bg-white pe-2 ps-4 shadow-card transition-[border-color,box-shadow] duration-150 ease-brand hover:border-ink-300 focus-within:border-brand-500 focus-within:ring-2 focus-within:ring-brand-500/20 sm:h-[54px] sm:ps-5">
          {reduce ? null : (
            <motion.span
              aria-hidden
              className="pointer-events-none absolute inset-y-0 start-0 w-1/2"
              style={{
                background:
                  'linear-gradient(100deg, transparent 0%, rgba(224,79,38,0.09) 46%, rgba(255,132,84,0.07) 58%, transparent 100%)',
              }}
              animate={{ x: sweep }}
              transition={{ duration: 5.2, ease: EASE, repeat: Infinity, repeatDelay: 2.4 }}
            />
          )}

          <Icon name="sparkles" size={16} className="relative shrink-0 text-brand-500" />

          <input
            name="intent"
            type="text"
            value={value}
            onChange={(e) => onChange(e.target.value)}
            placeholder={HERO.placeholder}
            aria-label={HERO.placeholder}
            className="relative min-w-0 flex-1 border-0 bg-transparent text-start text-xs font-medium text-ink-900 outline-none placeholder:text-ink-500 sm:text-body"
          />

          <button
            type="button"
            onClick={onSimulate}
            className="relative hidden h-[36px] shrink-0 items-center gap-1.5 rounded-in border border-ink-200 bg-ink-50 px-3 font-mono text-mono-xs font-semibold text-ink-800 transition-colors hover:border-brand-500/40 hover:bg-brand-50 hover:text-brand-600 sm:inline-flex"
          >
            <Icon name="bolt" size={12} className="text-brand-600" />
            <span>{isAr ? 'محاكاة المسار' : 'Simulate DAG'}</span>
          </button>

          <Button
            type="submit"
            variant="solid"
            className="relative shrink-0 !h-[36px] !rounded-in px-4 sm:!h-[38px] sm:px-5"
          >
            {HERO.cta}
          </Button>
        </div>
      </form>

      {/* Interactive Quick-Scenario Preset Chips */}
      <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
        <span className="font-mono text-mono-xs font-semibold uppercase tracking-wider text-ink-400">
          {isAr ? 'سيناريوهات حية:' : 'LIVE SCENARIOS:'}
        </span>
        {SCENARIO_PRESETS.map((preset) => {
          const on = activePreset === preset.id;
          return (
            <button
              key={preset.id}
              type="button"
              onClick={() => onSelectPreset(preset)}
              className={cn(
                'inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold transition-all duration-150',
                on
                  ? 'border-ink-900 bg-ink-900 text-white shadow-hair'
                  : 'border-ink-200 bg-white/90 text-ink-700 hover:border-ink-300 hover:bg-white',
              )}
            >
              <span
                aria-hidden
                className="h-1.5 w-1.5 rounded-full"
                style={{ backgroundColor: preset.color }}
              />
              <span>{isAr ? preset.badgeAr : preset.badgeEn}</span>
            </button>
          );
        })}
      </div>

      {/* Interactive Live Broker Compilation Drawer (appears when a scenario or platform is simulated) */}
      <AnimatePresence>
        {simStep > 0 ? (
          <motion.div
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.24, ease: EASE }}
            className="on-ink mt-3 flex flex-wrap items-center justify-between gap-3 rounded-card border border-ink-900 bg-ink-900 px-4 py-2.5 text-start text-white shadow-card"
          >
            <div className="flex flex-wrap items-center gap-3">
              {[
                { step: 1, en: '01 · Intent AST', ar: '01 · تحليل الهدف' },
                { step: 2, en: '02 · DAG Route', ar: '02 · توجيه المحركات' },
                { step: 3, en: '03 · AI Guardrail', ar: '03 · فحص الأمان' },
                { step: 4, en: '04 · Ready to Dispatch', ar: '04 · جاهز للإطلاق' },
              ].map((s) => {
                const done = simStep >= s.step;
                return (
                  <span
                    key={s.step}
                    className={cn(
                      'inline-flex items-center gap-1.5 font-mono text-mono-xs font-semibold transition-opacity',
                      done ? 'text-white opacity-100' : 'text-white/40 opacity-60',
                    )}
                  >
                    <span
                      className="h-1.5 w-1.5 rounded-full"
                      style={{
                        backgroundColor: done ? currentPreset.color : 'rgba(255,255,255,0.25)',
                      }}
                    />
                    {isAr ? s.ar : s.en}
                  </span>
                );
              })}
            </div>

            <div className="flex items-center gap-2.5">
              <span className="ltr-num font-mono text-mono-xs text-brand-lift">
                {currentPreset.engine} · {currentPreset.latency}
              </span>
              <Link
                href="https://dashboard.uwumat9.com/signup"
                className="rounded-full bg-brand-500 px-3 py-0.5 font-mono text-mono-xs font-semibold text-white transition-colors hover:bg-brand-600"
              >
                {isAr ? 'تنفيذ الآن ←' : 'Execute Live →'}
              </Link>
            </div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
