'use client'

import { motion } from 'framer-motion'
import { useState } from 'react'

import { cn } from '@/lib/cn'
import type { MessageKey } from '@/lib/messages'
import { SPRING } from '@/lib/motion'
import { useT } from '@/lib/prefs'
import { useSteadyId } from '@/lib/steady-id'
import { CLIPS_QUALITIES } from '@/lib/templates/content-repost/quality'
import { STORY_COUNTS, STORY_STYLES, type StoryStyle } from '@/lib/templates/content-repost/stories'
import { useReduce } from '@/components/motion/reduce'
import { FitHeight } from '@/components/ui/FitHeight'
import { Icon } from '@/components/ui/Icon'
import { Pills } from '@/components/ui/Pills'

import type { SetupDraft } from './setup-model'
import { CHOSEN, TILE, type Change } from './setup-parts'

/**
 * ── How a StoryX run is made (ADR-141) ──────────────────────────────────────
 *
 * The processing step of a stories run: the picture, the style its stories are chosen in, and how many. Each style
 * is a card that shows its own shape on a little timeline (three moments apart, or three parts joined), and "Tips"
 * opens what each one is for, in the owner's words: highlights for a video whose parts are varied, a passage for
 * content worth following from one story to the next.
 */

const STYLE_WORDS = {
  highlights: {
    name: 'runsetup.story.highlights',
    body: 'runsetup.story.highlights.body',
    tip: 'runsetup.story.tips.highlights',
  },
  passage: {
    name: 'runsetup.story.passage',
    body: 'runsetup.story.passage.body',
    tip: 'runsetup.story.tips.passage',
  },
} as const satisfies Record<StoryStyle, { name: MessageKey; body: MessageKey; tip: MessageKey }>

/** Where each style's three stories sit on a video of 100: highlights apart, a passage's parts touching. */
const SHAPES: Record<StoryStyle, readonly (readonly [number, number])[]> = {
  highlights: [
    [8, 22],
    [42, 56],
    [76, 90],
  ],
  passage: [
    [30, 50],
    [50, 70],
    [70, 90],
  ],
}

/**
 * A style's shape on a video's line. The chosen card's stories draw in one after another, where they sit, with the
 * spring a mark arrives with; under reduced motion they are simply there.
 */
function StyleShape({ style, chosen }: { style: StoryStyle; chosen: boolean }) {
  const reduce = useReduce()
  return (
    // a video's time runs from the start side: the line is mirrored in Arabic, and each story grows from its own start
    <svg viewBox="0 0 100 12" aria-hidden className="h-3 w-full overflow-visible rtl:-scale-x-100">
      <rect x="0" y="5" width="100" height="2" rx="1" className="fill-ink-150" />
      {SHAPES[style].map(([from, to], i) => (
        <motion.rect
          key={from}
          x={from}
          y="2"
          width={to - from - (style === 'passage' ? 0.8 : 0)}
          height="8"
          rx="2"
          className={chosen ? 'fill-brand-500' : 'fill-ink-300'}
          style={{ originX: 0 }}
          initial={false}
          animate={{ scaleX: chosen || reduce ? 1 : 0.92 }}
          transition={reduce ? { duration: 0 } : { ...SPRING.pop, delay: chosen ? i * 0.09 : 0 }}
        />
      ))}
    </svg>
  )
}

/** The two styles, as a group of radio cards: the input is the card's own, so the keyboard moves between them. */
function StylePicker({
  value,
  onChange,
}: {
  value: StoryStyle
  onChange: (style: StoryStyle) => void
}) {
  const t = useT()
  const name = useSteadyId()
  const legend = useSteadyId()
  return (
    <fieldset aria-labelledby={legend} className="flex flex-col gap-2">
      <legend id={legend} className="mb-1 text-body font-semibold text-ink-900">
        {t('runsetup.story.style')}
      </legend>
      <div className="grid gap-3 sm:grid-cols-2">
        {STORY_STYLES.map((style) => {
          const chosen = style === value
          const words = STYLE_WORDS[style]
          return (
            <label
              key={style}
              className={cn(
                TILE,
                'cursor-pointer border border-ink-150 transition-[border-color,box-shadow] duration-200 ease-brand',
                'focus-within:ring-2 focus-within:ring-brand-600 focus-within:ring-offset-2',
                chosen && CHOSEN,
              )}
            >
              <input
                type="radio"
                name={name}
                value={style}
                checked={chosen}
                onChange={() => onChange(style)}
                className="sr-only"
              />
              <span className="flex items-center justify-between gap-2">
                <span className="text-card font-semibold text-ink-900">{t(words.name)}</span>
                <span
                  aria-hidden
                  className={cn(
                    'grid h-5 w-5 shrink-0 place-items-center rounded-full ring-1 transition-colors duration-200',
                    chosen ? 'bg-brand-600 text-white ring-brand-600' : 'bg-white ring-ink-200',
                  )}
                >
                  {chosen ? <Icon name="check" size={12} /> : null}
                </span>
              </span>
              <StyleShape style={style} chosen={chosen} />
              <span className="text-xs leading-relaxed text-ink-700">{t(words.body)}</span>
            </label>
          )
        })}
      </div>
    </fieldset>
  )
}

/** "Tips": what each style is for, opened under the cards and glided to its height. */
function StyleTips() {
  const t = useT()
  const [open, setOpen] = useState(false)
  const panel = useSteadyId()
  return (
    <div className="flex flex-col gap-2">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panel}
        onClick={() => setOpen((now) => !now)}
        className="inline-flex w-fit items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold text-brand-700 ring-1 ring-ink-200 transition-transform duration-150 ease-brand hover:bg-white active:scale-[0.97]"
      >
        <Icon name="spark" size={13} />
        {t('runsetup.story.tips')}
        <Icon name={open ? 'chevron-up' : 'chevron-down'} size={12} />
      </button>
      <FitHeight>
        {open ? (
          <ul
            id={panel}
            className="flex flex-col gap-2 rounded-in bg-white/70 p-3 ring-1 ring-ink-150"
          >
            {STORY_STYLES.map((style) => (
              <li
                key={style}
                className="flex items-start gap-2 text-xs leading-relaxed text-ink-700"
              >
                <span className="mt-[3px] text-ink-900">
                  <Icon name={style === 'highlights' ? 'spark' : 'layers'} size={12} />
                </span>
                <span>
                  <span className="font-semibold text-ink-900">{t(STYLE_WORDS[style].name)}: </span>
                  {t(STYLE_WORDS[style].tip)}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <span id={panel} hidden />
        )}
      </FitHeight>
    </div>
  )
}

/** How a stories run is made: the picture, the style and its tips, and how many stories. */
export function StoryProcessing({ draft, onChange }: { draft: SetupDraft; onChange: Change }) {
  const t = useT()
  return (
    <div className="flex flex-col gap-5">
      <Pills
        legend={t('clips.quality.label')}
        value={draft.quality}
        options={CLIPS_QUALITIES.map((quality) => ({
          value: quality,
          label: t(`clips.quality.${quality}`),
        }))}
        onChange={(quality) => onChange({ quality })}
        hint={t(`clips.quality.hint.${draft.quality}`)}
      />
      <div className="flex flex-col gap-3">
        <StylePicker value={draft.style} onChange={(style) => onChange({ style })} />
        <StyleTips />
      </div>
      <Pills
        legend={t('runsetup.story.count')}
        value={draft.count}
        options={STORY_COUNTS.map((count) => ({
          value: count,
          label: (
            <>
              <span aria-hidden className="tnum">
                {count}
              </span>
              <span className="sr-only">{t('runsetup.story.count.option', { n: count })}</span>
            </>
          ),
        }))}
        onChange={(count) => onChange({ count })}
        hint={t('runsetup.story.count.hint')}
      />
    </div>
  )
}
