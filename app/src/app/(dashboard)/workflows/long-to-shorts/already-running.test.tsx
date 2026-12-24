import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { MESSAGES } from '@/lib/messages';
import { PrefsProvider } from '@/lib/prefs';
import { isolate } from '@/lib/text';
import type * as ButtonModule from '@/components/ui/Button';
import type * as ModalModule from '@/components/ui/Modal';

import { AlreadyRunning } from './already-running';

type Shell = { open: boolean; title: string; onClose: () => void; children: ReactNode; footer?: ReactNode };

/** what the window hands its dialog, and each button's handler by its words */
const drawn = vi.hoisted(() => ({ shell: null as unknown, presses: new Map<string, () => void>() }));

// the dialog is portalled, which a server render leaves out: its shell is drawn in place
vi.mock('@/components/ui/Modal', async (original) => ({
  ...(await original<typeof ModalModule>()),
  Modal: (props: Shell) => {
    drawn.shell = props;
    return props.open ? (
      <>
        <h2>{props.title}</h2>
        {props.children}
        {props.footer}
      </>
    ) : null;
  },
}));
vi.mock('@/components/ui/Button', async (original) => ({
  ...(await original<typeof ButtonModule>()),
  Button: ({ children, onClick }: { children?: ReactNode; onClick?: () => void }) => {
    if (typeof children === 'string' && onClick) drawn.presses.set(children, onClick);
    return <button type="button">{children}</button>;
  },
}));

const onStart = vi.fn(async () => {});
const onClose = vi.fn();

const markup = (video: string | null, locale: 'en' | 'ar' = 'en'): string =>
  renderToStaticMarkup(
    <PrefsProvider initialLocale={locale}>
      <AlreadyRunning video={video} onStart={onStart} onClose={onClose} />
    </PrefsProvider>,
  );

beforeEach(() => {
  drawn.presses.clear();
  onStart.mockClear();
  onClose.mockClear();
});

describe('the window of a video that already has a run', () => {
  it('names the video, says a new run waits its turn, and offers to start it or to cancel, in both languages', () => {
    const turn = { en: 'wait its turn', ar: 'سينتظر دوره' };
    for (const locale of ['en', 'ar'] as const) {
      const html = markup('A talk', locale);
      expect(html).toContain(isolate('A talk'));
      expect(html).toContain(turn[locale]);
      expect(html.match(/<button/g)).toHaveLength(2);
      expect(html).toContain(MESSAGES[locale]['lts.already.start']);
      expect(html).toContain(MESSAGES[locale]['action.cancel']);
    }
  });

  it('says nothing that is untrue of a clips run or a StoryX one, waiting or at work', () => {
    const said = (locale: 'en' | 'ar'): string => `${MESSAGES[locale]['lts.already.title']} ${MESSAGES[locale]['lts.already.body']}`;
    expect(said('en')).not.toMatch(/clip|stor(y|ies)/i);
    expect(said('ar')).not.toMatch(/مقطع|مقاطع|قصة|قصص/);
    // neither state is said alone
    expect(said('en')).toMatch(/waiting or/);
    expect(said('ar')).toMatch(/ينتظر أو/);
  });

  it('starts only from its own button: Cancel and the dialog’s own way out only close it', () => {
    markup('A talk');
    drawn.presses.get(MESSAGES.en['action.cancel'])?.();
    (drawn.shell as Shell).onClose();
    expect(onClose).toHaveBeenCalledTimes(2);
    expect(onStart).not.toHaveBeenCalled();

    drawn.presses.get(MESSAGES.en['lts.already.start'])?.();
    expect(onStart).toHaveBeenCalledOnce();
  });

  it('is shut while there is nothing to ask', () => {
    expect(markup(null)).toBe('');
  });
});
