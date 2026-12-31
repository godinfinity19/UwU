import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { fail } from '@/lib/action-result';
import { MESSAGES } from '@/lib/messages';
import { PrefsProvider } from '@/lib/prefs';
import { DOOR_ORDER, doorState, type DoorId } from '@/lib/templates/content-repost/doors';
import { OpenDoors } from '@/lib/templates/content-repost/open-doors';
import { PlatformTheme } from '@/components/platforms/PlatformTheme';

import { SourceField, type SourceFieldProps } from './source-field';
import { WayFace, type OwnRow } from './source-field-faces';
import { whenNamed, type FieldState } from './source-field-model';

type Locale = 'en' | 'ar';
const LOCALES = ['en', 'ar'] as const;
const EN = MESSAGES.en;

const none = (): void => {};
const PROPS: SourceFieldProps = {
  inside: false,
  noChannel: false,
  sample: null,
  find: async () => fail('clips.err.engine'),
  readLink: async () => fail('clips.err.engine'),
  checkFile: async () => fail('clips.err.engine'),
  made: { format: 'clips', count: 5 },
  failure: null,
  busy: false,
  onReady: none,
  onKept: none,
  onProcess: none,
  onCustomise: none,
  onChannel: none,
  onConnect: none,
  onSampleRemoved: none,
  onArchive: none,
};

const file = new File(['bytes'], 'holiday.mp4', { type: 'video/mp4' });
const FOUND: FieldState = {
  kind: 'found',
  file,
  facts: { name: 'holiday.mp4', sizeBytes: 388_000_000, durationMs: 2_776_000 },
  video: { videoId: 'abc123def45', accountId: 'account-1', title: 'A day by the sea', picture: null },
};
const LOOKING: FieldState = { kind: 'looking', name: 'holiday.mp4' };
const REFUSED: FieldState = { kind: 'refused', failure: fail('lts.refuse.many') };
const LINK = 'https://www.youtube.com/watch?v=abc123def45';
const VIDEO = { videoId: 'abc123def45', accountId: 'account-1', title: 'A day by the sea', picture: '/brand/sea.webp', seconds: 2776 };
const CHOSEN: FieldState = whenNamed(VIDEO);
const HANDED_OVER = { ...VIDEO, rowId: 'row-1' };
const READING: FieldState = { kind: 'reading', link: LINK };
const NOT_THEIRS: FieldState = { kind: 'refused', failure: fail('lts.link.notYours'), link: LINK };
const SAMPLE = { title: 'The sample talk', picture: null, fileName: 'sample.mp4' };

/** React escapes these in text; the words are compared as they are read. */
const read = (html: string): string => html.replaceAll('&#x27;', "'").replaceAll('&quot;', '"').replaceAll('&amp;', '&');

function render(node: ReactNode, locale: Locale): string {
  return read(
    renderToStaticMarkup(
      <PrefsProvider initialLocale={locale}>
        <PlatformTheme>{node}</PlatformTheme>
      </PrefsProvider>,
    ),
  );
}

const markup = (props: Partial<SourceFieldProps> = {}, locale: Locale = 'en'): string => render(<SourceField {...PROPS} {...props} />, locale);

/** The opening tag of the last button that says `words`. */
const buttonSaying = (html: string, words: string): string => html.slice(html.lastIndexOf('<button', html.lastIndexOf(words))).split('>')[0] ?? '';
const processButton = (html: string, locale: Locale = 'en'): string => buttonSaying(html, MESSAGES[locale]['lts.manual.go']);
const rowOf = (html: string, id: DoorId): string => html.match(new RegExp(`<li[^>]*data-way="${id}".*?</li>`))?.[0] ?? '';

const STATES: readonly { readonly name: string; readonly props: Partial<SourceFieldProps> }[] = [
  { name: 'idle', props: {} },
  { name: 'looking', props: { initial: LOOKING } },
  { name: 'found', props: { initial: FOUND } },
  { name: 'refused', props: { initial: REFUSED } },
  { name: 'reading a link', props: { initial: READING } },
  { name: 'a refused link', props: { initial: NOT_THEIRS } },
  { name: 'waiting for its file', props: { initial: CHOSEN } },
  { name: 'sample', props: { sample: SAMPLE } },
  { name: 'no channel', props: { noChannel: true } },
];

describe('the one field', () => {
  it('asks for a video while it is empty, and is not ready', () => {
    for (const locale of LOCALES) {
      const html = markup({}, locale);

      expect(html).toContain(MESSAGES[locale]['lts.add.body']);
      expect(html).toContain('data-way-face="upload"');
      expect(html).toContain('role="combobox"');
      expect(html).toContain(MESSAGES[locale]['lts.field.way.upload.face']);
      expect(html).toContain(MESSAGES[locale]['lts.field.way.phone.face']);
      expect(processButton(html, locale)).toContain('aria-disabled="true"');
    }
  });

  it('names the file it is looking for', () => {
    for (const locale of LOCALES) {
      const html = markup({ initial: LOOKING }, locale);

      expect(html).toContain('holiday.mp4');
      expect(html).toContain(MESSAGES[locale]['lts.field.looking']);
      expect(html).toContain(MESSAGES[locale]['lts.field.remove']);
      expect(processButton(html, locale)).toContain('aria-disabled="true"');
    }
  });

  it('shows the video it found, says what will be made, and is ready', () => {
    for (const locale of LOCALES) {
      const html = markup({ initial: FOUND }, locale);

      expect(html).toContain('A day by the sea');
      expect(html).toContain(MESSAGES[locale]['lts.field.found']);
      expect(html).toContain('46:16');
      expect(html).toContain(MESSAGES[locale]['lts.field.ready.clips'].replace('{n}', '5'));
      expect(html).toContain(MESSAGES[locale]['lts.customise']);
      expect(processButton(html, locale)).not.toContain('aria-disabled="');
    }
    expect(markup({ initial: FOUND })).toContain('388 MB');
  });

  it('counts what will be made in the words of each language', () => {
    expect(markup({ initial: FOUND, made: { format: 'clips', count: 1 } })).toContain('We will make 1 clip.');
    expect(markup({ initial: FOUND, made: { format: 'stories', count: 8 } })).toContain('We will make 8 stories.');
    expect(markup({ initial: FOUND, made: { format: 'clips', count: 2 } }, 'ar')).toContain(MESSAGES.ar['lts.field.ready.clips'].replace('{n} مقاطع', 'مقطعين'));
    expect(markup({ initial: FOUND, made: { format: 'stories', count: 8 } }, 'ar')).toContain('سنصنع 8 قصص.');
  });

  it('says why a file was refused, and offers the file button again', () => {
    for (const locale of LOCALES) {
      const html = markup({ initial: REFUSED }, locale);

      expect(html).toContain(MESSAGES[locale]['lts.refuse.many']);
      expect(html).toContain(MESSAGES[locale]['lts.field.file']);
      expect(html).not.toContain(MESSAGES[locale]['lts.customise']);
      expect(processButton(html, locale)).toContain('aria-disabled="true"');
    }
  });

  it('stands on the sample with its picture, title and words, ready', () => {
    for (const locale of LOCALES) {
      const html = markup({ sample: SAMPLE }, locale);

      expect(html).toContain('The sample talk');
      expect(html).toContain(MESSAGES[locale]['lts.field.sample']);
      expect(html).toContain(MESSAGES[locale]['lts.customise']);
      expect(processButton(html, locale)).not.toContain('aria-disabled="');
    }
    expect(markup({ sample: { ...SAMPLE, picture: '/brand/sample.webp' } })).toContain('src="/brand/sample.webp"');
  });

  it('holds a video picked from the channel: its title, its length, where it is from, ready', () => {
    const picked = whenNamed(HANDED_OVER);
    for (const locale of LOCALES) {
      const html = render(<SourceField {...PROPS} inside initial={picked} />, locale);
      for (const words of ['A day by the sea', '46:16', MESSAGES[locale]['lts.field.picked'], MESSAGES[locale]['lts.field.removePicked']]) expect(html).toContain(words);
      expect(html).not.toContain(MESSAGES[locale]['lts.field.found']);
      expect(html).toContain('data-way-face="automatic"');
      expect(processButton(html, locale)).not.toContain('aria-disabled="');
    }
  });

  it('offers a video Google may hand over its person’s own file too, and never asks for one', () => {
    for (const locale of LOCALES) {
      const html = markup({ inside: true, initial: whenNamed(HANDED_OVER) }, locale);
      expect(html).toContain(MESSAGES[locale]['lts.field.file']);
      expect(buttonSaying(html, MESSAGES[locale]['lts.field.file'])).not.toContain('aria-disabled="');
      expect(html).not.toContain(MESSAGES[locale]['lts.field.needsFile']);
      // the focus is not led to a button nothing waits on
      expect(html).not.toContain('data-field-button="file"');
    }
  });

  it('says why a file was not that video’s, leads to another, and can still start', () => {
    const html = markup({ inside: true, initial: whenNamed(HANDED_OVER, fail('clips.err.fileMismatch')) });
    expect(html).toContain(EN['clips.err.fileMismatch']);
    expect(html).toContain('data-field-button="file"');
    expect(processButton(html)).not.toContain('aria-disabled="');
  });

  it('waits to be pressed while a start is under way', () => {
    const button = processButton(markup({ initial: FOUND, busy: true }));

    expect(button).toContain('aria-disabled="true"');
    // marked, never taken away from the keyboard
    expect(button).not.toContain(' disabled=""');
  });

  it('asks for a channel before any file, with the way to connect one', () => {
    for (const locale of LOCALES) {
      const html = markup({ noChannel: true }, locale);

      expect(html).toContain(MESSAGES[locale]['lts.field.noChannel']);
      expect(html).toContain(MESSAGES[locale]['lts.field.connect']);
    }
  });

  it('prints a failure’s parameters, never a bare placeholder', () => {
    const failure = fail('err.saveFailed', { detail: 'the disk is full' });
    for (const props of [{ initial: { kind: 'refused', failure } as const }, { initial: FOUND, failure }]) {
      for (const locale of LOCALES) {
        const html = markup(props, locale);

        expect(html).toContain('the disk is full');
        expect(html).not.toContain('{detail}');
      }
    }
  });

  it('puts a cure where "Customise" would stand, above the field', () => {
    const html = markup({ initial: FOUND, failure: fail('err.unexpected'), cure: <a href="/publishing">Sign in again</a> });

    expect(html).toContain('Sign in again');
    expect(html).not.toContain(EN['lts.customise']);
    expect(html.indexOf('Sign in again')).toBeLessThan(html.indexOf('data-way-face'));
    // a cure can be a whole paragraph: its wrapper gives way to the sentence, never its one-line width
    const wrapper = html.match(/<div class="([^"]*)"><a href="\/publishing">/)?.[1]?.split(' ');
    expect(wrapper).toContain('min-w-0');
    expect(wrapper).not.toContain('shrink-0');
    // a refused start alone leaves "Customise" where it was
    expect(markup({ initial: FOUND, failure: fail('err.unexpected') })).toContain(EN['lts.customise']);
  });

  it('has no channel way outside the 29', () => {
    const outside = markup({ inside: false });
    const inside = markup({ inside: true });

    expect(outside).not.toContain('data-way="automatic"');
    expect(outside).not.toContain(EN['lts.field.way.automatic.name']);
    expect(rowOf(inside, 'automatic')).toContain(EN['lts.field.way.automatic.name']);
    // the channel way is not built, so the face starts on the upload for them too
    expect(inside).toContain('data-way-face="upload"');
  });

  it('badges every way that is not built, and only those', () => {
    for (const locale of LOCALES) {
      const html = markup({ inside: true }, locale);
      for (const id of DOOR_ORDER) {
        const row = rowOf(html, id);
        expect(row, id).not.toBe('');
        expect(row.includes(MESSAGES[locale]['cap.soon']), id).toBe(doorState(id) === 'soon');
      }
    }
  });

  it('has one place for a link while it waits for a video, and none once it holds one', () => {
    for (const { name, props } of STATES) {
      for (const locale of LOCALES) {
        const html = markup({ inside: true, ...props }, locale);
        const texts = (html.match(/<input[^>]*>/g) ?? []).filter((input) => !input.includes('type="file"'));

        expect(texts, name).toHaveLength(['idle', 'refused', 'reading a link', 'a refused link', 'no channel'].includes(name) ? 1 : 0);
        expect(html, name).not.toContain('<textarea');
      }
    }
  });
});

describe('the place for a link', () => {
  const textOf = (html: string): string => html.match(/<input[^>]*type="text"[^>]*>/)?.[0] ?? '';
  const idOf = (tag: string, attribute: string): string => tag.match(new RegExp(`${attribute}="([^"]*)"`))?.[1] ?? '';

  it('is named by words of its own, and says that nothing is downloaded', () => {
    for (const locale of LOCALES) {
      const html = markup({}, locale);
      const input = textOf(html);
      const said = idOf(input, 'aria-describedby').split(' ');

      expect(html).toContain(`<label for="${idOf(input, 'id')}" class="sr-only">${MESSAGES[locale]['lts.field.link']}</label>`);
      expect(html).toMatch(new RegExp(`<p id="${said.at(-1)}"[^>]*>${MESSAGES[locale]['lts.field.linkNote']}</p>`));
      expect(input).not.toContain('aria-invalid');
    }
  });

  it('offers the file button while it is empty, and the check while a link is being read', () => {
    expect(markup()).toContain(EN['lts.field.file']);
    expect(markup()).not.toContain(EN['lts.field.linkCheck']);

    const reading = markup({ initial: READING });
    expect(textOf(reading)).toContain(`value="${LINK}"`);
    expect(reading).toContain(EN['lts.field.reading']);
    expect(reading).toMatch(new RegExp(`<button[^>]*aria-busy="true"[^>]*>.*?${EN['lts.field.linkCheck']}`));
    expect(processButton(reading)).toContain('aria-disabled="true"');
  });

  it('keeps a refused link in the text, marked, with the reason above it and the file button beside it', () => {
    for (const locale of LOCALES) {
      const html = markup({ initial: NOT_THEIRS }, locale);

      expect(textOf(html)).toContain(`value="${LINK}"`);
      expect(textOf(html)).toContain('aria-invalid="true"');
      expect(html).toContain(MESSAGES[locale]['lts.link.notYours']);
      expect(html).toContain(MESSAGES[locale]['lts.field.file']);
    }
  });

  it('is shut while no channel is connected', () => {
    expect(textOf(markup({ noChannel: true }))).toContain('disabled=""');
  });
});

describe('a video named before its file', () => {
  it('stands with its picture, title and length, asks for its file, and is not ready', () => {
    for (const locale of LOCALES) {
      const html = markup({ initial: CHOSEN }, locale);

      for (const words of ['A day by the sea', 'src="/brand/sea.webp"', '46:16', MESSAGES[locale]['lts.field.needsFile'], MESSAGES[locale]['lts.field.file'], MESSAGES[locale]['lts.field.removePicked']]) {
        expect(html).toContain(words);
      }
      expect(html).toContain('data-field-button="file"');
      expect(html).toContain('data-way-face="upload"');
      expect(html).not.toContain(MESSAGES[locale]['lts.customise']);
      expect(processButton(html, locale)).toContain('aria-disabled="true"');
    }
  });

  it('keeps the button whole for a screen reader where a narrow field shows one word of it', () => {
    for (const locale of LOCALES) {
      const html = markup({ initial: CHOSEN }, locale);
      const at = html.indexOf('data-field-button="file"');
      const button = html.slice(at, html.indexOf('</button>', at));
      expect(button).toMatch(new RegExp(`<span aria-hidden="true"[^>]*>${MESSAGES[locale]['lts.field.fileShort']}</span>`));
      expect(button).toContain(MESSAGES[locale]['lts.field.file']);
      // what is seen is part of what is heard, so a spoken command finds it
      expect(MESSAGES[locale]['lts.field.file'].toLowerCase()).toContain(MESSAGES[locale]['lts.field.fileShort'].toLowerCase());
    }
  });

  it('stays on the field while a file is held to it, and when the file is another video’s', () => {
    const checking = markup({ initial: { kind: 'looking', name: 'holiday.mp4', chosen: VIDEO } });
    expect(checking).toContain('A day by the sea');
    expect(checking).toContain(EN['lts.field.checking']);
    expect(checking).not.toContain('holiday.mp4');

    const refused = markup({ initial: whenNamed(VIDEO, fail('clips.err.fileMismatch')) });
    expect(refused).toContain('A day by the sea');
    expect(refused).toContain(EN['clips.err.fileMismatch']);
    expect(refused).toContain('data-field-button="file"');
  });

  it('names a video without a title, and prints no length where none is known', () => {
    const html = markup({ initial: whenNamed({ ...VIDEO, title: '', seconds: null }) });

    expect(html).toContain(EN['lts.channel.untitled']);
    expect(html).not.toContain('0:00');
  });
});

describe('what a chosen way holds', () => {
  const holds = (way: OwnRow, locale: Locale = 'en'): string => render(<WayFace way={way} noChannel={false} onArchive={none} onChannel={none} />, locale);
  const locked = (html: string): number => (html.match(/<button[^>]*aria-disabled="true"/g) ?? []).length;

  it('offers a file for the upload, unless there is no channel to find it on', () => {
    // the start's own button is the other one that is locked while the field is empty
    expect(markup()).toContain(EN['lts.field.file']);
    expect(locked(markup())).toBe(1);
    expect(locked(markup({ noChannel: true }))).toBe(2);
  });

  it('shows an unbuilt way locked and badged', () => {
    for (const locale of LOCALES) {
      const channel = holds('automatic', locale);
      const archive = holds('takeout', locale);

      expect(channel).toContain(MESSAGES[locale]['lts.field.channel']);
      expect(archive).toContain(MESSAGES[locale]['lts.field.archive']);
      for (const html of [channel, archive]) {
        expect(html).toContain(MESSAGES[locale]['cap.soon']);
        expect(locked(html)).toBe(1);
        expect(html).not.toContain('<input');
      }
    }
  });

  it('writes the cloud services by name, with no mark of theirs', () => {
    const html = holds('cloud-folder');

    for (const service of ['OneDrive', 'Dropbox', 'Google Drive']) expect(html).toContain(`<bdi>${service}</bdi>`);
    expect(locked(html)).toBe(3);
    expect(html).toContain(EN['cap.soon']);
    expect(html).not.toContain('<img');
    // the only drawing is the lock of the "Soon" badge
    expect(html.match(/<svg/g)).toHaveLength(1);
  });
});

describe('a way one workspace tries before everyone', () => {
  const soonCount = (html: string): number => html.split(EN['cap.soon']).length - 1;

  it.each(LOCALES)('loses its lock in that workspace, and keeps it everywhere else (%s)', (locale) => {
    const said = MESSAGES[locale]['cap.soon'];
    const count = (html: string): number => html.split(said).length - 1;
    const locked = markup({}, locale);
    const tried = render(
      <OpenDoors trial={['takeout']}>
        <SourceField {...PROPS} />
      </OpenDoors>,
      locale,
    );
    expect(count(locked)).toBeGreaterThan(0);
    expect(count(tried)).toBe(count(locked) - 1);
  });

  it('opens nothing else with it', () => {
    const tried = render(
      <OpenDoors trial={['takeout']}>
        <SourceField {...PROPS} />
      </OpenDoors>,
      'en',
    );
    expect(soonCount(tried)).toBeGreaterThan(0);
  });
});

describe('the Google Takeout way, once open', () => {
  const opened = (locale: Locale): string =>
    render(
      <OpenDoors trial={['takeout']}>
        <WayFace way="takeout" noChannel={false} onArchive={none} onChannel={none} />
      </OpenDoors>,
      locale,
    );

  it.each(LOCALES)('takes an archive by the field’s own button (%s)', (locale) => {
    const html = opened(locale);

    expect(html).toContain(MESSAGES[locale]['lts.field.archive']);
    expect(html).not.toContain('aria-disabled="true"');
  });

  it.each(LOCALES)('names the file on a phone, where nothing can be dropped (%s)', (locale) => {
    expect(opened(locale)).toContain(MESSAGES[locale]['lts.field.archivePhone']);
  });

  it('has a chooser for zip files only, several at once, and only once the way is open', () => {
    const html = render(
      <OpenDoors trial={['takeout']}>
        <SourceField {...PROPS} />
      </OpenDoors>,
      'en',
    );

    expect(markup()).not.toContain('application/zip');
    expect(html).toMatch(/<input[^>]*accept=".zip,application\/zip"[^>]*multiple/);
  });
});
