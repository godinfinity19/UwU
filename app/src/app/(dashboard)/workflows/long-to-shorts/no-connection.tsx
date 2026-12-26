'use client';

import { useT } from '@/lib/prefs';
import { useWorkspace } from '@/lib/workspace/provider';
import { Empty } from '@/components/ui/States';

/** What stands where no connection can make clips: the way to connect one, or that the connections were not read. */
export function NoConnection() {
  const t = useT();
  const { connectionsUnread } = useWorkspace();
  if (connectionsUnread) return <p className="text-body text-ink-600">{t('state.incomplete.title')}</p>;
  return <Empty icon="server" headline={t('clips.err.notInstalled')} action={{ label: t('nav.engines'), href: '/engines' }} compact />;
}
