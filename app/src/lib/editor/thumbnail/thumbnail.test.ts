import { describe, expect, it } from 'vitest';

import { THUMBNAIL_IDEA_CRAFT, THUMBNAIL_PICTURE_CRAFT } from '../briefs/thumbnail-craft';
import type { EditorAsk, EditorError, EditorModel, EditorResult, PaintAsk, Painted } from '../port';
import { conceiveThumbnail, THUMBNAIL_WORDS, type ThumbnailConcept } from './concept';
import { paintThumbnailScene, THUMBNAIL_RULES_VERSION } from './paint';
import { isThumbnailStyle, THUMBNAIL_STYLES } from './styles';

/**
 * The creative thumbnail's two asks of the seat (ADR-161), against a seat that answers from a script: the idea, made
 * fit by the room and read by a second model, and the scene, painted from the frame and compared with it. What each
 * model is handed and told, and what the room keeps for itself: the words, which no painter ever draws.
 */

const CLIP = new Uint8Array([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70]);
const FRAME = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1]);
const SCENE_A = new Uint8Array([0xff, 0xd8, 0xff, 0xdb, 2]);
const SCENE_B = new Uint8Array([0xff, 0xd8, 0xff, 0xdb, 3]);

type Seat = { readonly model: EditorModel; readonly asks: EditorAsk[]; readonly paints: PaintAsk[] };

const isError = (value: unknown): value is EditorError => typeof value === 'object' && value !== null && 'kind' in value && 'detail' in value;

/** A seat that answers its asks and paints from two scripts, in order, and keeps what it was handed. */
function seat(answers: unknown[], pictures: (Uint8Array | EditorError)[] = [], hears = true): Seat {
  const asks: EditorAsk[] = [];
  const paints: PaintAsk[] = [];
  const model: EditorModel = {
    provider: 'gemini',
    hears,
    ask: async (ask) => {
      asks.push(ask);
      const next = answers.shift();
      if (next === undefined) throw new Error('the seat was asked more often than the script allows');
      return isError(next) ? { ok: false, error: next } : { ok: true, value: { json: next, model: `${ask.role}-model`, usage: { input: 10, output: 2 } } };
    },
    paint: async (ask: PaintAsk): Promise<EditorResult<Painted>> => {
      paints.push(ask);
      const next = pictures.shift();
      if (next === undefined) throw new Error('the painter was asked more often than the script allows');
      return isError(next) ? { ok: false, error: next } : { ok: true, value: { bytes: next, type: 'image/jpeg', model: 'painter-model' } };
    },
  };
  return { model, asks, paints };
}

const HEARD_AR = { language: 'ar-EG', said: 'هو هيرجع؟ الكروت بتقول إنه بيفكر فيكي وهياخد خطوة قريب', about: 'A reading about whether he will make a move.' };
const IDEA = {
  idea: 'The reader holds a sealed letter while a man waits in a lit doorway behind her.',
  scene: 'A dim hallway at night, a lit doorway at the top of a staircase.',
  prop: 'a wax-sealed envelope',
  palette: 'amber',
  band: 'top',
};
const draft = (words: string, heard = HEARD_AR) => ({ heard, ...IDEA, words });
const passed = { faithful: true, oneIdea: true, glance: true, safe: true, why: 'ok' };
const likenessPassed = { same: true, distorted: false, words: false, why: 'ok' };

describe('the styles a creative thumbnail is painted in', () => {
  it('names each style by id alone, with a look, a lettering, a band and palettes of its own', () => {
    for (const [id, style] of Object.entries(THUMBNAIL_STYLES)) {
      expect(isThumbnailStyle(id)).toBe(true);
      expect(style.look.length).toBeGreaterThan(40);
      expect(['gold', 'brush', 'cream']).toContain(style.lettering);
      expect(['top', 'lower']).toContain(style.band);
      expect(style.palettes.length).toBeGreaterThan(0);
    }
    // a name the object inherits is not a style: the id comes from a page
    expect(isThumbnailStyle('toString')).toBe(false);
    expect(isThumbnailStyle('constructor')).toBe(false);
  });
});

describe('conceiving the idea of a clip\'s thumbnail', () => {
  it('hears the clip told the look, and hands back one idea whose words the room made fit and a second model read', async () => {
    const s = seat([draft('هياخد خطوة؟'), passed]);
    const result = await conceiveThumbnail(s.model, { clip: { bytes: CLIP }, style: 'story' });
    if (!result.ok || !result.value.ok) throw new Error('expected an idea');
    const concept: ThumbnailConcept = result.value.concept;
    expect(concept).toEqual({ ...IDEA, words: 'هياخد خطوة؟', language: 'ar' });
    expect(result.value.by).toEqual({ provider: 'gemini', writer: 'write-model', reviewer: 'review-model', rules: expect.any(String) });
    expect(s.asks.map((ask) => ask.role)).toEqual(['write', 'review']);
    expect(s.asks[0]?.parts).toEqual([{ kind: 'clip', bytes: CLIP }]);
    expect(s.asks[0]?.instructions).toContain(THUMBNAIL_STYLES.story.look);
    // the clip is heard once: the reader is handed what was said, never the clip a second time
    expect(s.asks[1]?.parts.some((part) => part.kind === 'clip')).toBe(false);
    expect(JSON.stringify(s.asks[1]?.parts)).toContain('هياخد خطوة؟');
  });

  it('tells the writer the workflow\'s own notes before the room\'s rules, and never tells the second reader (ADR-167)', async () => {
    const s = seat([draft('هياخد خطوة؟'), passed]);
    await conceiveThumbnail(s.model, { clip: { bytes: CLIP }, style: 'story', craft: THUMBNAIL_IDEA_CRAFT });
    const told = s.asks[0]?.instructions ?? '';
    expect(told).toContain(THUMBNAIL_IDEA_CRAFT);
    expect(told.indexOf(THUMBNAIL_IDEA_CRAFT)).toBeLessThan(told.indexOf('THE RULES OF A THUMBNAIL'));
    expect(s.asks[1]?.instructions).not.toContain('FIND THE PICTURE IN THE CLIP');
    // the bands the words are set in stay inside the middle square a feed crops to (BUG-55)
    expect(told).toContain('inside the middle square');
  });

  it('sends words past four back once with why, without asking the reader first, and takes a rewrite that fits', async () => {
    const s = seat([draft('هو هيرجع لو بيحبك فعلا'), { ...IDEA, words: 'هياخد خطوة؟' }, passed]);
    const result = await conceiveThumbnail(s.model, { clip: { bytes: CLIP }, style: 'story' });
    expect(result.ok && result.value.ok ? result.value.concept.words : null).toBe('هياخد خطوة؟');
    expect(s.asks.map((ask) => ask.role)).toEqual(['write', 'write', 'review']);
    expect(JSON.stringify(s.asks[1]?.parts)).toContain(`at most ${THUMBNAIL_WORDS.words}`);
    expect(s.asks[1]?.parts.some((part) => part.kind === 'clip')).toBe(false);
  });

  it('holds an idea the second reader sends back twice, with the reader\'s last why', async () => {
    const s = seat([draft('هياخد خطوة؟'), { ...passed, safe: false, why: 'it promises he will come back' }, { ...IDEA, words: 'هيرجع أكيد' }, { ...passed, faithful: false, why: 'the clip does not say it' }]);
    const result = await conceiveThumbnail(s.model, { clip: { bytes: CLIP }, style: 'story' });
    expect(result).toEqual({ ok: true, value: { ok: false, held: 'unfaithful', why: 'the clip does not say it', usage: { input: 40, output: 8 } } });
  });

  it('holds an idea that is not one clear picture as unclear', async () => {
    const s = seat([draft('هياخد خطوة؟'), { ...passed, oneIdea: false, why: 'three scenes at once' }, { ...IDEA, words: 'هياخد خطوة؟' }, { ...passed, glance: false, why: 'too busy to read small' }]);
    const result = await conceiveThumbnail(s.model, { clip: { bytes: CLIP }, style: 'story' });
    expect(result.ok && !result.value.ok ? result.value.held : null).toBe('unclear');
  });

  it('holds a word the product never publishes at once: no rewrite cures a word list, and no reader is asked', async () => {
    const s = seat([draft('this is bullshit', { language: 'en-US', said: 'this is bullshit', about: 'a rant' })]);
    const result = await conceiveThumbnail(s.model, { clip: { bytes: CLIP }, style: 'mystic' });
    expect(result.ok && !result.value.ok ? result.value.held : null).toBe('banned');
    expect(s.asks).toHaveLength(1);
  });

  it('never tells the painter a scene with a word the product never publishes', async () => {
    const s = seat([{ ...draft('هياخد خطوة؟'), scene: 'a wall that says bullshit' }]);
    const result = await conceiveThumbnail(s.model, { clip: { bytes: CLIP }, style: 'story' });
    expect(result.ok && !result.value.ok ? result.value.held : null).toBe('banned');
  });

  it('asks nothing for a style no page offers, or with nothing to hear', async () => {
    const s = seat([]);
    expect((await conceiveThumbnail(s.model, { clip: { bytes: CLIP }, style: 'toString' as never })).ok).toBe(false);
    expect((await conceiveThumbnail(s.model, { clip: {}, style: 'story' })).ok).toBe(false);
    expect(s.asks).toEqual([]);
  });

  it('allows the four words the owner\'s thumbnails use, and no fifth', () => {
    expect(THUMBNAIL_WORDS.words).toBe(4);
  });
});

describe('painting the scene of a clip\'s thumbnail', () => {
  const concept: ThumbnailConcept = { ...IDEA, palette: 'amber', band: 'top', words: 'هياخد خطوة؟', language: 'ar' };

  it('tells the painter the faces first, then the idea, then the look, and to leave the words\' band calm without a letter', async () => {
    const s = seat([likenessPassed], [SCENE_A]);
    const result = await paintThumbnailScene(s.model, { frame: FRAME, type: 'image/jpeg', concept, style: 'story' });
    expect(result).toEqual({ ok: true, value: { ok: true, bytes: SCENE_A, type: 'image/jpeg', painter: 'painter-model', reviewer: 'review-model', rules: THUMBNAIL_RULES_VERSION, paintings: 1 } });
    const brief = s.paints[0]?.instructions ?? '';
    const faces = brief.indexOf('KEEP EVERY FACE');
    expect(faces).toBeGreaterThanOrEqual(0);
    expect(faces).toBeLessThan(brief.indexOf('THE IDEA'));
    expect(brief.indexOf('THE IDEA')).toBeLessThan(brief.indexOf('THE LOOK'));
    expect(brief).toContain(IDEA.idea);
    expect(brief).toContain(IDEA.scene);
    expect(brief).toContain(IDEA.prop);
    expect(brief).toContain(THUMBNAIL_STYLES.story.look);
    expect(brief).toContain('from about a quarter to about two fifths');
    expect(brief).toContain('between about half and two thirds');
    expect(brief).toContain('top fifth and the bottom fifth');
    expect(brief).toContain('Never add any letter');
    // the words are ours to set: the painter is never told them
    expect(brief).not.toContain('هياخد');
    expect(s.paints[0]?.parts).toEqual([{ kind: 'picture', bytes: FRAME, type: 'image/jpeg' }]);
    expect(s.paints[0]?.aspect).toBe('9:16');
    // the reader is told the one figure the look may add, and still that any face it can see is a person
    expect(s.asks[0]?.instructions).toContain('faceless silhouette');
    expect(s.asks[0]?.instructions).toContain('A person added or removed is not the same');
  });

  it('lets no hand move when the idea names nothing to hold, and keeps the lower band calm for words set low', async () => {
    const s = seat([likenessPassed], [SCENE_A]);
    await paintThumbnailScene(s.model, { frame: FRAME, type: 'image/jpeg', concept: { ...concept, prop: null, band: 'lower' }, style: 'series' });
    const brief = s.paints[0]?.instructions ?? '';
    expect(brief).toContain("Keep each person's pose");
    expect(brief).toContain('from about three fifths to about three quarters');
    expect(brief).toContain('between about a quarter and two fifths');
  });

  it('tells the painter the workflow\'s own notes after the idea and before the look, and never tells the reader (ADR-167)', async () => {
    const s = seat([likenessPassed], [SCENE_A]);
    await paintThumbnailScene(s.model, { frame: FRAME, type: 'image/jpeg', concept, style: 'story', craft: THUMBNAIL_PICTURE_CRAFT });
    const brief = s.paints[0]?.instructions ?? '';
    expect(brief.indexOf(IDEA.idea)).toBeLessThan(brief.indexOf(THUMBNAIL_PICTURE_CRAFT));
    expect(brief.indexOf(THUMBNAIL_PICTURE_CRAFT)).toBeLessThan(brief.indexOf('THE LOOK'));
    expect(brief.indexOf('KEEP EVERY FACE')).toBeLessThan(brief.indexOf(THUMBNAIL_PICTURE_CRAFT));
    expect(s.asks[0]?.instructions).not.toContain('THE SUBJECT');
  });

  it('paints once more told why, and holds a scene sent back twice: the cinematic cover\'s own comparison', async () => {
    const s = seat([{ ...likenessPassed, same: false, why: 'the nose changed' }, { ...likenessPassed, distorted: true, why: 'six fingers' }], [SCENE_A, SCENE_B]);
    const result = await paintThumbnailScene(s.model, { frame: FRAME, type: 'image/jpeg', concept, style: 'story' });
    expect(result).toEqual({ ok: true, value: { ok: false, held: 'likeness', why: 'six fingers', paintings: 2 } });
    expect(s.paints[1]?.instructions).toContain('the nose changed');
  });
});
