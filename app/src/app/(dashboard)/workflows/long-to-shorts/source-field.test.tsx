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
import { Holds } from './source-field-faces';
import type { FieldState } from './source-field-model';

type Locale = 'en' | 'ar';
const LOCALES = ['en', 'ar'] as const;
const EN = MESSAGES.en;

const none = (): void => {};
const PROPS: SourceFieldProps = {
  inside: false,
  noChannel: false,
  sample: null,
  find: async () => fail('clips.err.engine'),
  made: { format: 'clips', count: 5 },
  failure: null,
  busy: false,
  onReady: none,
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

/** The opening tag of the Process button. */
const processButton = (html: string, locale: Locale = 'en'): string => {
  const at = html.lastIndexOf(MESSAGES[locale]['lts.manual.go']);
  return html.slice(html.lastIndexOf('<button', at)).split('>')[0] ?? '';
};
const rowOf = (html: string, id: DoorId): string => html.match(new RegExp(`<li[^>]*data-way="${id}".*?</li>`))?.[0] ?? '';

const STATES: readonly { readonly name: string; readonly props: Partial<SourceFieldProps> }[] = [
  { name: 'idle', props: {} },
  { name: 'looking', props: { initial: LOOKING } },
  { name: 'found', props: { initial: FOUND } },
  { name: 'refused', props: { initial: REFUSED } },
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
    const picked: FieldState = { kind: 'picked', video: { rowId: 'row-1', videoId: 'abc123def45', accountId: 'account-1', title: 'A day by the sea', picture: null, seconds: 2776 } };
    for (const locale of LOCALES) {
      const html = render(<SourceField {...PROPS} inside initial={picked} />, locale);
      for (const words of ['A day by the sea', '46:16', MESSAGES[locale]['lts.field.picked'], MESSAGES[locale]['lts.field.removePicked']]) expect(html).toContain(words);
      expect(html).not.toContain(MESSAGES[locale]['lts.field.found']);
      expect(html).toContain('data-way-face="automatic"');
    }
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

  it('has no text or link input in any state', () => {
    for (const { name, props } of STATES) {
      for (const locale of LOCALES) {
        const html = markup({ inside: true, ...props }, locale);
        const inputs = html.match(/<input[^>]*>/g) ?? [];

        expect(inputs, name).toHaveLength(1);
        expect(inputs[0], name).toContain('type="file"');
        expect(html, name).not.toContain('<textarea');
      }
    }
  });
});

describe('what a chosen way holds', () => {
  const holds = (way: DoorId, noChannel = false, locale: Locale = 'en'): string =>
    render(<Holds holds={way} shown={way} view={{ kind: 'idle' }} sample={null} noChannel={noChannel} onShow={none} onFile={none} onArchive={none} onChannel={none} onRemove={none} />, locale);
  const locked = (html: string): number => (html.match(/<button[^>]*aria-disabled="true"/g) ?? []).length;

  it('offers a file for the upload, unless there is no channel to find it on', () => {
    expect(holds('upload')).toContain(EN['lts.field.file']);
    expect(locked(holds('upload'))).toBe(0);
    expect(locked(holds('upload', true))).toBe(1);
  });

  it('shows an unbuilt way locked and badged', () => {
    for (const locale of LOCALES) {
      const channel = holds('automatic', false, locale);
      const archive = holds('takeout', false, locale);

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
  const opened = (holds: DoorId, locale: Locale = 'en'): string =>
    render(
      <OpenDoors trial={['takeout']}>
        <Holds holds={holds} shown={holds} view={{ kind: 'idle' }} sample={null} noChannel={false} onShow={none} onFile={none} onArchive={none} onChannel={none} onRemove={none} />
      </OpenDoors>,
      locale,
    );

  it.each(LOCALES)('takes an archive by the field’s own button (%s)', (locale) => {
    const html = opened('takeout', locale);

    expect(html).toContain(MESSAGES[locale]['lts.field.archive']);
    expect(html).not.toContain('aria-disabled="true"');
  });

  it.each(LOCALES)('names the file on a phone, where nothing can be dropped (%s)', (locale) => {
    expect(opened('takeout', locale)).toContain(MESSAGES[locale]['lts.field.archivePhone']);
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
