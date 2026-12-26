'use client';

import { useRouter } from 'next/navigation';

import type { ActionResult } from '@/lib/action-result';
import { useT } from '@/lib/prefs';
import { useWork } from '@/lib/use-work';
import { useWorkspace } from '@/lib/workspace/provider';

import { startMetaConnect, startPlatformConnect } from './actions';
import type { ConnectApp } from './platform-kinds';

/** ── What the Publishing page and its manage window both do: say an action's answer, and open an app's sign-in ── */

/** Each app's way into its dialog: a server action that checks the role again and answers the dialog's address. */
const connectThrough = (app: ConnectApp): Promise<ActionResult<{ url: string }>> => (app === 'meta' ? startMetaConnect() : startPlatformConnect(app));

/** An action's answer as a toast, and the page read again from the server. */
export function useAnswer(): (res: ActionResult) => void {
  const t = useT();
  const router = useRouter();
  const { toast } = useWorkspace();
  return (res) => {
    toast(res.ok ? 'ok' : 'bad', t(res.key, res.params));
    router.refresh();
  };
}

/** An app's sign-in: how an account is connected, and again when its platform stopped accepting one. */
export function useConnect(app: ConnectApp | null): { readonly connect: () => void; readonly pending: boolean } {
  const t = useT();
  const { toast } = useWorkspace();
  const [pending, start] = useWork();
  const connect = () => {
    if (!app) return;
    start(async () => {
      const res = await connectThrough(app);
      if (res.ok) window.location.assign(res.value.url);
      else toast('bad', t(res.key, res.params));
    });
  };
  return { connect, pending };
}
