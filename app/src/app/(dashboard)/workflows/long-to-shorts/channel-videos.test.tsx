import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import type { SourceVideo } from '@/lib/automation/sources';
import { MESSAGES } from '@/lib/messages';
import { PrefsProvider } from '@/lib/prefs';

import { VideoTile } from './channel-videos';

/**
 * One video of the channel's list, as it is drawn: one that can be made carries the button that takes it to the field,
 * for whoever may start it; one that cannot says why in the button's place, and no video is drawn as 0:00 long.
 */

const LOCALES = ['en', 'ar'] as const;
type Locale = (typeof LOCALES)[number];

const VIDEO: SourceVideo = {
  id: 'row-1',
  videoId: 'aaaaaaaaaa1',
  title: 'The tower card',
  publishedAt: '2026-11-24T10:00:00.000Z',
  seconds: 1985,
  eligibility: 'eligible',
  state: 'listed',
  runId: null,
  workedAt: null,
};

const none = (): void => {};

function tile(video: Partial<SourceVideo>, { locale = 'en', onPick = none }: { locale?: Locale; onPick?: (() => void) | null } = {}): string {
  return renderToStaticMarkup(
    <PrefsProvider initialLocale={locale}>
      <ul>
        <VideoTile domId="tile" video={{ ...VIDEO, ...video }} isNew={false} onOpen={none} onPick={onPick} />
      </ul>
    </PrefsProvider>,
  );
}

describe('a video that can be made', () => {
  it('carries the button that takes it to the field, named with the video', () => {
    for (const locale of LOCALES) {
      const html = tile({}, { locale });
      const button = html.slice(html.indexOf('<button'), html.indexOf('</button>'));
      expect(button).toContain(MESSAGES[locale]['lts.channel.use']);
      expect(button).toContain('The tower card');
      expect(html).toContain('33:05');
    }
  });

  it('carries no button for someone who may not start it', () => {
    expect(tile({}, { onPick: null })).not.toContain('<button');
  });
});

describe('a video that cannot be made', () => {
  it.each([
    ['not public', { eligibility: 'not-public' }, 'lts.channel.why.notPublic'],
    ['live', { eligibility: 'live', seconds: 0 }, 'lts.channel.why.live'],
    ['without a length', { seconds: 0 }, 'lts.channel.why.noLength'],
    ['not described yet', { seconds: null, eligibility: null }, 'lts.channel.why.noLength'],
    ['gone', { state: 'removed' }, 'lts.channel.why.gone'],
  ] as const)('%s: says so in the button’s place', (_name, video, key) => {
    for (const locale of LOCALES) {
      const html = tile(video, { locale });
      expect(html).toContain(MESSAGES[locale][key]);
      expect(html).not.toContain('<button');
    }
  });

  it('is never drawn as 0:00 long', () => {
    expect(tile({ seconds: 0 })).not.toContain('0:00');
  });
});
