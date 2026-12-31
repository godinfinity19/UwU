import { describe, expect, it } from 'vitest';

import { correctedLines, soundsNear } from './spelling-fit';
import type { ClipLine } from './clip-lines';

const linesOf = (...texts: string[]): ClipLine[] => texts.map((text, at) => ({ i: at + 1, from: at * 2, to: at * 2 + 2, text }));
/** Enough right words around a mend that one of them is a small share of the clip. */
const AROUND = ['يعني زي ما بنقول كده دايما', 'الجواز سهل والارتباط سهل قوي', 'بس الاصعب ان انا افضل معاك'];
const one = (text: string, heard: string, right: string): string => {
  const { lines } = correctedLines(linesOf(text, ...AROUND), [{ line: 1, heard, right }]);
  return lines[0]?.text ?? text;
};

describe('a caption\'s misspelt words, put right in code', () => {
  it('puts right what an Egyptian video was really heard as, one word for one', () => {
    // each pair is a word of a real run's captions beside the word its speaker said
    const pairs: [string, string][] = [
      ['بالكراءة', 'بالقراءة'],
      ['اتباعك', 'طباعك'],
      ['علاق', 'علاقة'],
      ['بتعد', 'بتقعد'],
      ['الشريكك', 'الشريك'],
      ['بنتكا', 'بنتاكلز'],
      ['تقدرهم', 'تقديرهم'],
      ['انفوزي', 'نفوذي'],
      ['كن', 'اكون'],
      ['عبانة', 'تعبانة'],
      ['يدويني', 'يداويني'],
      ['بيحبه', 'بتحبه'],
      ['بسزاجة', 'بسذاجة'],
      ['اروت', 'عروض'],
      ['اهضار', 'اهدار'],
    ];
    for (const [heard, right] of pairs) expect(one(`هو ${heard} شوية`, heard, right), heard).toBe(`هو ${right} شوية`);
  });

  it('joins and splits words that were cut in the wrong place', () => {
    expect(one('بقى من ملوى البنون خلينا', 'من ملوى البنون', 'المال والبنون')).toBe('بقى المال والبنون خلينا');
    expect(one('كان ضغطنفسي عليا', 'ضغطنفسي', 'ضغط نفسي')).toBe('كان ضغط نفسي عليا');
  });

  it('puts right every place of the line that holds the word, and keeps the marks beside it', () => {
    expect(one('الجلب، ثم الجلب.', 'الجلب', 'القلب')).toBe('القلب، ثم القلب.');
  });

  it('leaves a word whose correction does not sound like it', () => {
    for (const [heard, right] of [['الجواز', 'السعادة'], ['مرحلية', 'مراتي'], ['كلبي', 'حياتي'], ['فلوس', 'مشاعر'], ['لو', 'عن']]) {
      expect(one(`هو ${heard} شوية`, heard!, right!), right).toBe(`هو ${heard} شوية`);
      expect(soundsNear(heard!, right!)).toBe(false);
    }
  });

  it('puts a word of two letters right only when it sounds the same: one letter is half of it', () => {
    expect(one('هو دا كويس', 'دا', 'دي')).toBe('هو دا كويس');
    expect(one('هو زا كويس', 'زا', 'دا')).toBe('هو دا كويس');
  });

  it('puts right three words together at most, however alike they sound', () => {
    expect(one('هو بيقول كلب كبير قوي', 'بيقول كلب كبير', 'بيقول قلب كبير')).toBe('هو بيقول قلب كبير قوي');
    expect(one('هو بيقول كلب كبير قوي', 'بيقول كلب كبير قوي', 'بيقول قلب كبير قوي')).toBe('هو بيقول كلب كبير قوي');
  });

  it('never corrects its own correction', () => {
    const lines = linesOf('هو الجلب ده', ...AROUND);
    const said = [{ line: 1, heard: 'الجلب', right: 'القلب' }, { line: 1, heard: 'القلب', right: 'الكلب' }];
    expect(correctedLines(lines, said)).toEqual({ lines: [{ i: 1, text: 'هو القلب ده' }], corrected: 1, refused: 1 });
  });

  it('never adds a negation or takes one away: the sentence would say the opposite', () => {
    expect(one('هو لو ينفع', 'لو ينفع', 'لا ينفع')).toBe('هو لو ينفع');
    expect(one('انا مش عارف', 'مش عارف', 'عارف')).toBe('انا مش عارف');
    expect(one('i can go now please', 'can go', 'can not go')).toBe('i can go now please');
  });

  it('changes no digit, no script and no mark the picture cannot draw', () => {
    expect(one('عندي 15 سنة', '15', '50')).toBe('عندي 15 سنة');
    expect(one('عندي خمستاشر سنة', 'خمستاشر', '15')).toBe('عندي خمستاشر سنة');
    expect(one('ده فرش ستارت', 'ستارت', 'start')).toBe('ده فرش ستارت');
    // one letter of another script inside a word that sounds the same
    expect(one('هو بالكراءة ده', 'بالكراءة', 'بالقراءةa')).toBe('هو بالكراءة ده');
    expect(one('هو الجلب ده', 'الجلب', 'القلب😀')).toBe('هو الجلب ده');
    expect(one('هو الجلب ده', 'الجلب', '{القلب}')).toBe('هو الجلب ده');
  });

  it('leaves the vowel marks as they were heard, and still puts a letter right beside one', () => {
    expect(one('هو صدق ده', 'صدق', 'صدّق')).toBe('هو صدق ده');
    expect(one('يا أهلاً بيك', 'أهلاً', 'أهلا')).toBe('يا أهلاً بيك');
    expect(one('الشدّه دي', 'الشدّه', 'الشدّة')).toBe('الشدّة دي');
  });

  it('never writes a word the product does not publish where none was heard', () => {
    expect(one('ده عرض كويس', 'عرض', 'عرص')).toBe('ده عرض كويس');
  });

  it('refuses a correction of a line the clip does not have, of words the line does not hold, and one that is no correction', () => {
    const lines = linesOf('هو الجلب ده', ...AROUND);
    for (const said of [
      { line: 9, heard: 'الجلب', right: 'القلب' },
      { line: 2, heard: 'الجلب', right: 'القلب' },
      { line: 1, heard: 'جلب', right: 'قلب' },
      { line: 1, heard: 'الجلب', right: 'الجلب' },
      { line: 1, heard: '', right: 'القلب' },
      { line: 1, heard: 'الجلب', right: ' ' },
      { line: 1, heard: 'الجلب' },
      'الجلب',
      null,
    ]) {
      expect(correctedLines(lines, [said])).toMatchObject({ lines: [], corrected: 0 });
    }
    expect(correctedLines(lines, 'none').lines).toEqual([]);
  });

  it('distrusts a whole answer that would rewrite much of what was heard', () => {
    const lines = linesOf('الكلب والكلم والكمر', 'هو الكلب ده');
    const said = [{ line: 1, heard: 'الكلب', right: 'القلب' }, { line: 1, heard: 'والكلم', right: 'والقلم' }, { line: 1, heard: 'والكمر', right: 'والقمر' }];
    expect(correctedLines(lines, said)).toEqual({ lines: [], corrected: 0, refused: 3 });
  });

  it('answers the changed lines alone, in their order, and says how many corrections it made and refused', () => {
    const lines = linesOf('هو الجلب ده', ...AROUND, 'اتباعك صفاتك');
    const said = [{ line: 5, heard: 'اتباعك', right: 'طباعك' }, { line: 1, heard: 'الجلب', right: 'القلب' }, { line: 2, heard: 'دايما', right: 'السعادة' }];
    expect(correctedLines(lines, said)).toEqual({ lines: [{ i: 1, text: 'هو القلب ده' }, { i: 5, text: 'طباعك صفاتك' }], corrected: 2, refused: 1 });
  });

  it('puts an English caption right by the same rules', () => {
    const lines = linesOf('the Knight of penticles, again', 'you never know what it takes', 'to build a thing like that');
    expect(correctedLines(lines, [{ line: 1, heard: 'penticles', right: 'Pentacles' }]).lines).toEqual([{ i: 1, text: 'the Knight of Pentacles, again' }]);
  });
});
