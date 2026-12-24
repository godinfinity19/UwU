import type { ComponentProps } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { MESSAGES } from '@/lib/messages';
import { PrefsProvider } from '@/lib/prefs';
import { automationStanding } from '@/lib/templates/content-repost/automatic';
import type * as Doors from '@/lib/templates/content-repost/doors';
import { OpenDoors } from '@/lib/templates/content-repost/open-doors';

import { AutomationHead } from './automation-head';

const door = vi.hoisted(() => ({ open: false }));

vi.mock('@/lib/templates/content-repost/doors', async (original) => {
  const real = await original<typeof Doors>();
  return { ...real, doorState: (id: Doors.DoorId) => (id === 'automatic' && door.open ? 'built' : real.doorState(id)) };
});

const en = MESSAGES.en;
const channel = { id: 'channel', name: 'Nile Kitchen', handle: '@nilekitchen', picture: null, link: null };

function markup(props: Partial<ComponentProps<typeof AutomationHead>>, trial: readonly Doors.DoorId[] = []): string {
  return renderToStaticMarkup(
    <PrefsProvider>
      <OpenDoors trial={trial}>
        <AutomationHead
          label="Turn it on"
          standing="locked"
          busy={false}
          sources={1}
          channel={channel}
          problem={null}
          onToggle={() => {}}
          onOpen={() => {}}
          onChannelVideos={() => {}}
          {...props}
        />
      </OpenDoors>
    </PrefsProvider>,
  );
}

/** the switch's own tag, and the source row's when it is locked or a button */
const toggle = (html: string): string => html.match(/<input[^>]*role="switch"[^>]*>/)?.[0] ?? '';
const lockedRow = (html: string): string => html.match(/<div role="group"[^>]*>/)?.[0] ?? '';
const sourceButton = (html: string): string => html.match(/<button[^>]*data-automation-source[^>]*>/)?.[0] ?? '';

beforeEach(() => {
  door.open = false;
});

describe('an automation while the automatic way is shut', () => {
  it('keeps its Soon in a workspace that tries the way: a video is picked there by hand, none comes in by itself', () => {
    expect(markup({ standing: automationStanding(false) }, ['automatic'])).toContain(en['cap.soon']);
    expect(markup({ standing: automationStanding(true) }, ['automatic'])).toContain(en['cap.soon']);
  });

  it('is locked when it is off: nothing to switch, the source marked Soon and not a button', () => {
    const html = markup({ standing: automationStanding(false) });

    expect(toggle(html)).toContain(' disabled=""');
    expect(toggle(html)).not.toContain(' checked=""');
    expect(html).toContain(en['cap.soon']);
    expect(lockedRow(html)).toContain('aria-disabled="true"');
    // a locked row is never faded: that would take its contrast with it
    expect(lockedRow(html)).not.toContain('opacity');
    expect(html).toContain(channel.name);
    expect(html).not.toContain('data-automation-source');
    // the channel's videos stay reachable
    expect(html).toContain(en['auto.fsx.channelVideos']);
  });

  it('names YouTube on the locked row when no channel was ever chosen', () => {
    expect(markup({ channel: null })).toContain('>YouTube</span>');
  });

  it('is paused when it was on: it can be turned off, and it says why nothing runs', () => {
    const html = markup({ standing: automationStanding(true) });

    expect(toggle(html)).toContain(' checked=""');
    expect(toggle(html)).not.toContain(' disabled=""');
    expect(html).toContain(`${en['auto.paused']}</span>`);
    expect(html).toContain(en['auto.why.ownerFile']);
    expect(html).not.toContain('Watching');
    expect(sourceButton(html)).not.toBe('');
    expect(html).toContain(en['cap.soon']);
  });

  it('cannot be switched on from off with no channel connected', () => {
    const html = markup({ standing: 'off', sources: 0, channel: null });

    expect(toggle(html)).toContain(' disabled=""');
    expect(sourceButton(html)).toContain(' disabled=""');
  });
});

describe('an automation once the registry says the automatic way is built', () => {
  beforeEach(() => {
    door.open = true;
  });

  it('runs when it is on, watching its channel, with nothing marked Soon', () => {
    const html = markup({ standing: automationStanding(true) });

    expect(toggle(html)).toContain(' checked=""');
    expect(html).toContain('Watching');
    expect(html).not.toContain(en['cap.soon']);
    expect(html).not.toContain(en['auto.why.ownerFile']);
  });

  it('can be switched on when it is off and a channel is connected', () => {
    const html = markup({ standing: automationStanding(false) });

    expect(toggle(html)).not.toContain(' disabled=""');
    expect(toggle(html)).not.toContain(' checked=""');
    expect(sourceButton(html)).not.toContain(' disabled=""');
    expect(html).not.toContain(en['cap.soon']);
  });
});
