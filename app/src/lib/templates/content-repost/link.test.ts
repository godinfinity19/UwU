import { describe, expect, it } from 'vitest';

import { MAX_LINK_LENGTH, youtubeVideoId } from './link';

/**
 * The links a clips run takes. Every expectation below is what the media service's own check answered for
 * the same text (`addons/media/uwu_media/clips/youtube.py` `video_id`, run on Python 3.11 on 2026-11-13): a
 * link the page takes and the service refuses would fail at the run's first stage, after the engine took it,
 * and one the page refuses and the service takes would turn the owner away for nothing.
 */

const ID = 'dQw4w9WgXcQ';
const BYTE_ORDER_MARK = String.fromCharCode(0xfeff);
const FULLWIDTH_SHORT_HOST = `${String.fromCharCode(0xff59, 0xff4f, 0xff55, 0xff54, 0xff55)}.${String.fromCharCode(0xff42, 0xff45)}`;

const TAKEN: readonly string[] = [
  `https://www.youtube.com/watch?v=${ID}`,
  `youtube.com/watch?v=${ID}`,
  `http://m.youtube.com/watch?v=${ID}&t=42s`,
  `https://www.youtube.com/watch?feature=share&v=${ID}&list=PL0123456789`,
  `https://youtu.be/${ID}?si=Ab_Cd-12`,
  `www.youtu.be/${ID}`,
  `https://www.youtube.com/shorts/${ID}`,
  `https://youtube.com/live/${ID}/?feature=share`,
  `  https://youtu.be/${ID} \n`,
  `HTTPS://WWW.YouTube.COM/watch?v=${ID}`,
  `https://youtu.be/${ID}#t=10`,
  // a blank value is no value, as parse_qs reads it
  `https://www.youtube.com/watch?v=${ID}&v=`,
  // the value is read decoded
  'https://www.youtube.com/watch?v=dQw4w9WgXc%51',
  // urlsplit removes a tab from anywhere before it reads the link
  'https://youtu.be/dQw4w9\tWgXcQ',
];

const REFUSED: readonly string[] = [
  '',
  '   ',
  ID,
  'https://www.youtube.com/watch?v=dQw4w9WgXc',
  `https://www.youtube.com/watch?v=${ID}Q`,
  'https://www.youtube.com/watch?v=dQw4w9WgXc!',
  'https://www.youtube.com/watch?v=dQw4w9WgX+Q',
  'https://www.youtube.com/watch?v=aaaaaaaaaaa&v=bbbbbbbbbbb',
  'https://www.youtube.com/watch',
  `https://www.youtube.com/watch/?v=${ID}`,
  `https://www.youtube.com/Watch?v=${ID}`,
  `https://www.youtube.com/embed/${ID}`,
  `https://music.youtube.com/watch?v=${ID}`,
  `https://youtube.com.evil.example/watch?v=${ID}`,
  `https://evil.example/?u=https://youtu.be/${ID}`,
  `https://user@youtu.be/${ID}`,
  `https://youtu.be:443/${ID}`,
  `ftp://youtu.be/${ID}`,
  `javascript:alert(1)//youtu.be/${ID}`,
  `https://youtu.be/${ID}/extra`,
  `https:youtu.be/${ID}`,
  'https://youtu.be/%64Qw4w9WgXcQ',
  `https://youtu.be/./${ID}`,
  `https://youtu.be\\${ID}`,
  `${BYTE_ORDER_MARK}https://youtu.be/${ID}`,
  `https://${FULLWIDTH_SHORT_HOST}/${ID}`,
];

describe('youtubeVideoId', () => {
  it.each(TAKEN)('takes %j', (link) => {
    expect(youtubeVideoId(link)).toBe(ID);
  });

  it.each(REFUSED)('refuses %j', (link) => {
    expect(youtubeVideoId(link)).toBeNull();
  });

  it('takes a link of the longest length a run takes, and refuses one character more', () => {
    const head = `https://youtu.be/${ID}?x=`;
    expect(youtubeVideoId(head + 'a'.repeat(MAX_LINK_LENGTH - head.length))).toBe(ID);
    expect(youtubeVideoId(head + 'a'.repeat(MAX_LINK_LENGTH - head.length + 1))).toBeNull();
  });

  it('counts a link in characters, as Python does, not in UTF-16 units', () => {
    const head = `https://youtu.be/${ID}?x=`;
    const wide = String.fromCodePoint(0x1f3ac);
    expect(youtubeVideoId(head + wide.repeat(MAX_LINK_LENGTH - head.length))).toBe(ID);
    expect(youtubeVideoId(head + wide.repeat(MAX_LINK_LENGTH - head.length + 1))).toBeNull();
  });

  it('refuses what is not text at all, as a request from a browser may send', () => {
    expect(youtubeVideoId(42 as unknown as string)).toBeNull();
    expect(youtubeVideoId(null as unknown as string)).toBeNull();
  });
});
