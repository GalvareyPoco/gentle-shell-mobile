import { useCallback, useState } from 'react';

import { chatKey } from '../conversation/chatWork';
import { appChats } from '../conversation/ui/appChats';
import { useT } from '../i18n';
import type { RelayClient } from '../relay/client';
import type { DestinationStore } from '../state/destination';
import { keyOf, type TabStore } from '../state/tabs';
import type { Overlays } from './overlays';
import { folderName, type WorkspaceData } from './sidebar';

export interface SessionHosts {
  client(machineId: string): Pick<RelayClient, 'host' | 'port' | 'open' | 'send'> | undefined;
}

export interface SessionOpeningInput {
  source: SessionHosts;
  tabs: TabStore;
  destination: Pick<DestinationStore, 'choose'>;
  shown: boolean;
  overlays: Pick<Overlays, 'leave' | 'close' | 'replace'>;
  closeDrawer(): void;
}

export interface SessionOpening {
  form: { key: string } | null;
  error: string;
  info: string;
  open(machineId: string, sessionId: string, title: string, cwd?: string): void;
  compose(machineId?: string, cwd?: string): void;
  leaveForm(): void;
  center(): void;
  started(machineId: string, sessionId: string, cwd: string, draft: string): void;
  startIn(machineId: string, cwd: string): Promise<void>;
  switchTo(workspace: WorkspaceData): void;
  end(key: string): void;
  say(info: string): void;
}

const HOME = '~';

const reason = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function useSessionOpening({ source, tabs, destination, shown, overlays, closeDrawer }: SessionOpeningInput): SessionOpening {
  const t = useT();
  const { leave, close, replace } = overlays;
  const [asked, setAsked] = useState<{ machineId?: string; times: number }>({ times: 0 });
  const [composing, setComposing] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  if (shown && composing) setComposing(false);

  const open = useCallback(
    (machineId: string, sessionId: string, title: string, cwd?: string) =>
      leave(() => {
        setError('');
        setInfo('');
        tabs.open({ machineId, sessionId, title, cwd });
        closeDrawer();
        replace(null);
      }),
    [tabs, leave, replace, closeDrawer],
  );

  const compose = (machineId?: string, cwd?: string) =>
    leave(() => {
      if (machineId) destination.choose({ machineId, root: cwd ?? HOME, name: cwd ? folderName(cwd) : HOME });
      const keepsForm = !machineId && composing && !shown;
      if (!keepsForm) setAsked((last) => ({ machineId, times: machineId ? last.times + 1 : last.times }));
      setComposing(true);
      tabs.activate(null);
      closeDrawer();
      replace(null);
    });

  return {
    form: composing && !shown ? { key: asked.machineId ? `${asked.machineId}:${asked.times}` : 'new' } : null,
    error,
    info,
    open,
    compose,
    leaveForm: () => setComposing(false),
    center: () =>
      leave(() => {
        setError('');
        setInfo('');
        setComposing(false);
        tabs.activate(null);
        closeDrawer();
        replace(null);
      }),
    started: (machineId, sessionId, cwd, draft) => {
      destination.choose({ machineId, root: cwd, name: folderName(cwd) });
      const client = source.client(machineId);
      if (draft && client) appChats().chat(chatKey(client, sessionId)).write(draft);
      open(machineId, sessionId, folderName(cwd), cwd);
    },
    startIn: async (machineId, cwd) => {
      close();
      const client = source.client(machineId);
      if (!client) return;
      try {
        const sessionId = await client.open(cwd);
        if (!sessionId) throw new Error(t('native.shell.open_no_session'));
        open(machineId, sessionId, folderName(cwd), cwd);
      } catch (e) {
        setError(t('native.shell.start_failed', { error: reason(e) }));
      }
    },
    switchTo: (w) => {
      const row = w.rows.find((r) => r.active) ?? w.rows.find((r) => r.tab) ?? w.rows[0];
      if (row) open(row.machineId, row.session.id, row.session.title, row.session.cwd);
      else compose(w.machineId, w.root);
    },
    end: (key) => {
      const tab = tabs.snapshot().tabs.find((x) => keyOf(x) === key);
      if (!tab) return replace(null);
      try {
        const client = source.client(tab.machineId);
        if (!client) throw new Error(t('native.shell.machine_gone'));
        client.send({ type: 'close', session: tab.sessionId });
      } catch (e) {
        return replace({ kind: 'end', key, error: reason(e) });
      }
      tabs.close(key);
      replace(null);
    },
    say: setInfo,
  };
}
