import { describe, expect, it } from 'vitest';

import { fold, neverWord, usesUnsaid } from './lexicon';

describe('fold', () => {
  it('compares a word whatever its marks and letter shapes', () => {
    expect(fold('خَانَكَ')).toBe('خانك');
    expect(fold('إيه')).toBe('ايه');
    expect(fold('مدرسة')).toBe('مدرسه');
    expect(fold('  Hello,   WORLD!! ')).toBe('hello world');
  });
});

describe('words never published', () => {
  it('finds one with a particle attached, and one inside a phrase', () => {
    expect(neverWord('ده واحد من الشرموطة')).not.toBeNull();
    expect(neverWord('يا ابن الكلب')).not.toBeNull();
    expect(neverWord('This is BULLSHIT!')).not.toBeNull();
  });

  it('leaves a word that is also an ordinary one to the reader of the sentence', () => {
    // a clip about a dog, a low voice, a curse of the pharaohs, a man called Dick
    expect(neverWord('كلب صغير بيلعب في الجنينة')).toBeNull();
    expect(neverWord('صوته واطي جدًا')).toBeNull();
    expect(neverWord('لعنة الفراعنة')).toBeNull();
    expect(neverWord('Dick Van Dyke')).toBeNull();
  });

  it('matches a whole word only, never letters inside another', () => {
    expect(neverWord('a class in Scunthorpe')).toBeNull();
    expect(neverWord('نيكولاس كيدج')).toBeNull();
  });

  it('finds nothing in nothing', () => {
    expect(neverWord('')).toBeNull();
    expect(neverWord('   ')).toBeNull();
  });
});

describe('charged words, only when the clip says them', () => {
  it('lets a betrayal through when the clip speaks of one, in any of its forms', () => {
    expect(usesUnsaid('لما خانك أقرب الناس', 'اللي خانك مايستاهلش دمعة')).toBe(false);
    expect(usesUnsaid('الخيانة بتيجي من أقرب حد', 'أنا اتخنت.. هو خاني')).toBe(false);
    expect(usesUnsaid('She betrayed you', 'he was cheating on me the whole time')).toBe(false);
  });

  it('refuses one the clip never speaks of', () => {
    expect(usesUnsaid('لما خانك أقرب الناس', 'النهارده هنتكلم عن الفلوس والشغل')).toBe(true);
    expect(usesUnsaid('باعك بالرخيص', 'الجو حلو النهارده')).toBe(true);
    expect(usesUnsaid('He lied to you', 'today we talk about work')).toBe(true);
  });

  it('keeps each meaning apart: a lie said in the clip does not make a betrayal said', () => {
    expect(usesUnsaid('خانك', 'هو كذب عليك')).toBe(true);
    expect(usesUnsaid('كذب عليك', 'هو كذب عليك')).toBe(false);
  });

  it('holds nothing charged in a clip where nothing is said', () => {
    expect(usesUnsaid('Betrayed!', '')).toBe(true);
    expect(usesUnsaid('كلام من القلب', '')).toBe(false);
  });
});
