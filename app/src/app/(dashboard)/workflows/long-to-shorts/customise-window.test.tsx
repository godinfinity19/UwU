import type { ReactElement, ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { MESSAGES, type MessageKey } from '@/lib/messages';
import { PrefsProvider } from '@/lib/prefs';
import type { RunFormat } from '@/lib/templates/content-repost/stories';
import type * as ModalModule from '@/components/ui/Modal';

import { CustomiseWindow } from './customise-window';
import { EMPTY_DRAFT, openedAs } from './setup-model';

type Locale = 'en' | 'ar';
type Shell = { title: string; width?: number; tall?: boolean; children: ReactNode; footer?: ReactNode };

/** what the window hands its dialog */
const dialog = vi.hoisted(() => ({ props: null as unknown }));

// the dialog is portalled, which a server render leaves out: its shell is drawn in place
vi.mock('@/components/ui/Modal', async (original) => ({
  ...(await original<typeof ModalModule>()),
  Modal: (props: Shell) => {
    dialog.props = props;
    return (
      <>
        <h2>{props.title}</h2>
        {props.children}
        <footer>{props.footer}</footer>
      </>
    );
  },
}));

const onClose = vi.fn();

function markup(format: RunFormat, locale: Locale = 'en'): string {
  return renderToStaticMarkup(
    <PrefsProvider initialLocale={locale}>
      <CustomiseWindow format={format} draft={openedAs(format, EMPTY_DRAFT)} onChange={() => {}} accounts={{ state: 'reading' }} onClose={onClose} />
    </PrefsProvider>,
  );
}

const words = (key: MessageKey, locale: Locale = 'en'): string => MESSAGES[locale][key].replaceAll("'", '&#x27;');

beforeEach(() => {
  onClose.mockClear();
});

describe('the Customise window', () => {
  it('holds how the clips are made and where they are meant to go', () => {
    for (const locale of ['en', 'ar'] as const) {
      const html = markup('clips', locale);

      expect(html).toContain(words('lts.customise.title', locale));
      expect(html).toContain(words('runsetup.proc.title', locale));
      expect(html).toContain(words('clips.quality.label', locale));
      expect(html).toContain(words('runsetup.proc.length', locale));
      expect(html).toContain(words('runsetup.pub.title', locale));
      expect(html).toContain(words('runsetup.pub.approval.title', locale));
    }
  });

  it('says a clip is framed on its scene when nobody is there to follow (ADR-212)', () => {
    expect(markup('clips')).toContain('Follows the person speaking, or frames the scene when there is none');
    expect(markup('clips', 'ar')).toContain('يتبع المتحدّث، ويضبط الكادر على المشهد إن لم يوجد');
  });

  it('holds a stories run’s own choices for StoryX', () => {
    const html = markup('stories');

    expect(html).toContain(words('runsetup.proc.title.storyx'));
    expect(html).toContain(words('runsetup.story.style'));
    expect(html).toContain(words('runsetup.pub.title.storyx'));
  });

  it('has no steps', () => {
    const html = markup('clips');

    expect(html).not.toContain('<nav');
    expect(html).not.toContain('aria-current="step"');
  });

  it('closes from its one footer button, Done', () => {
    const html = markup('clips');
    const footer = html.slice(html.indexOf('<footer>'));
    expect(footer.match(/<button/g)).toHaveLength(1);
    expect(footer).toContain(words('lts.customise.done'));

    const shell = dialog.props as Shell;
    expect([shell.width, shell.tall]).toEqual([720, true]);
    (shell.footer as ReactElement<{ onClick: () => void }>).props.onClick();

    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
