import type { IconName } from '@/components/ui/Icon';
import { lengthInWords } from '@/lib/format';
import type { Locale, Translator } from '@/lib/i18n';
import type { MessageKey } from '@/lib/messages';

/**
 * ── How a clip stands in its player, and what its controls say ──────────────
 *
 * The rules of `ClipVideo` that do not need a page: what the play button shows, and how the timeline's place is
 * said to a screen reader. The video's own events are the only source of the state (`clip-video.tsx`).
 */

/** Where a clip is in its playing, as its video last said. */
export type PlayState = { readonly playing: boolean; readonly ended: boolean; readonly waiting: boolean };

/** The play button's picture and its words. */
export type PlayFace = { readonly icon: IconName; readonly label: MessageKey; readonly busy: boolean };

/**
 * The play button's words always name what its picture shows (BBC GEL, "Video controls"): a voice command says what
 * is seen, so the button changes its words with its state rather than staying one button marked pressed. A clip
 * that plays but waits for its next frames turns its picture, and still offers to pause.
 */
export function playFaceOf(state: PlayState): PlayFace {
  if (state.ended) return { icon: 'refresh', label: 'clips.player.replay', busy: false };
  if (state.playing) return state.waiting ? { icon: 'spinner', label: 'clips.player.pause', busy: true } : { icon: 'pause', label: 'clips.player.pause', busy: false };
  return { icon: 'play', label: 'clips.player.play', busy: false };
}

/** A place on the timeline: where the clip is, how long it is (0 until it says), and whether the person moves it now. */
export type Place = { readonly at: number; readonly total: number; readonly moving: boolean };

/**
 * The timeline's place in words, as WAI-ARIA's media seek slider says it: "1 minute 25 seconds", never "85". The
 * length is said with it, except while the person moves through the clip, where it would repeat at every step. The
 * seconds are the whole ones the clock beside it shows, and the place never passes the end.
 */
export function positionWords(t: Translator, locale: Locale, place: Place): string {
  const known = place.total > 0;
  const at = Math.floor(known ? Math.min(place.at, place.total) : place.at);
  const here = lengthInWords(at, locale);
  return known && !place.moving ? t('clips.player.position', { at: here, total: lengthInWords(place.total, locale) }) : here;
}
