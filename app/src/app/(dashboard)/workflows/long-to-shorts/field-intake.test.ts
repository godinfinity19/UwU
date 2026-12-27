import { describe, expect, it } from 'vitest';

import { dropOf, isGivenWhole, linkAlone, mayTake } from './field-intake';

const LINK = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';
const FILE = new File(['bytes'], 'holiday.mp4', { type: 'video/mp4' });

/** What a drag hands over: its texts by their kind, and its files. */
const carried = (texts: Readonly<Record<string, string>>, files: readonly File[] = []) => ({ getData: (kind: string): string => texts[kind] ?? '', files });

describe('a link pasted on the field', () => {
  it('is read when the text is one video’s link and nothing else, without the spaces round it', () => {
    expect(linkAlone(`  ${LINK}\n`)).toBe(LINK);
    expect(linkAlone('youtu.be/dQw4w9WgXcQ')).toBe('youtu.be/dQw4w9WgXcQ');
  });

  it.each(['', 'hello', 'https://example.com/watch?v=dQw4w9WgXcQ', `look: ${LINK}`])('is none in %j', (text) => {
    expect(linkAlone(text)).toBeNull();
  });
});

describe('text that arrives in the field at once', () => {
  it('is judged when it was pasted or dropped there, whatever it says', () => {
    expect(isGivenWhole('', 'hello', 'insertFromPaste')).toBe(true);
    expect(isGivenWhole('', 'hello', 'insertFromDrop')).toBe(true);
  });

  it('is judged when a keyboard puts a whole link in as if it were typed', () => {
    expect(isGivenWhole('', LINK, 'insertText')).toBe(true);
  });

  it('is left alone while it is typed, even as the last letter makes it a link', () => {
    expect(isGivenWhole(LINK.slice(0, -1), LINK, 'insertText')).toBe(false);
    expect(isGivenWhole('he', 'hello', 'insertText')).toBe(false);
    expect(isGivenWhole(LINK, '', 'deleteContentBackward')).toBe(false);
  });
});

describe('what is dropped on the field', () => {
  it('takes files, addresses and text, and nothing else', () => {
    for (const kind of ['Files', 'text/uri-list', 'text/plain']) expect(mayTake(['text/html', kind])).toBe(true);
    expect(mayTake(['text/html'])).toBe(false);
  });

  it('is the video’s link when it carries one, before a picture that came with it', () => {
    expect(dropOf(carried({ 'text/uri-list': LINK }, [FILE]))).toEqual({ kind: 'link', link: LINK });
    expect(dropOf(carried({ 'text/plain': ` ${LINK} ` }))).toEqual({ kind: 'link', link: LINK });
  });

  it('reads past the notes of a list of addresses', () => {
    expect(dropOf(carried({ 'text/uri-list': `# a note\r\nhttps://example.com/\r\n${LINK}` }))).toEqual({ kind: 'link', link: LINK });
  });

  it('is its files when no link of a video came with them', () => {
    expect(dropOf(carried({ 'text/uri-list': 'https://example.com/a.png' }, [FILE]))).toEqual({ kind: 'files', files: [FILE] });
  });

  it('is the text it carries when that is all, so the field can say it is no link', () => {
    expect(dropOf(carried({ 'text/plain': 'hello' }))).toEqual({ kind: 'link', link: 'hello' });
    expect(dropOf(carried({}))).toBeNull();
  });
});
