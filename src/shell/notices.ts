import { t } from '../i18n';
import type { MachineView } from '../machines/fleet';
import type { SessionEntry } from '../relay/protocol';
import { tabKey } from '../state/tabs';

export interface NoticeItem {
  key: string;
  machineId: string;
  machineName: string;
  session: SessionEntry;
  kind: 'needs' | 'failed';
  /** "waiting for you", "stopped: <why>". */
  detail: string;
}

const since = (s: SessionEntry) => (typeof s.since === 'number' && Number.isFinite(s.since) ? s.since : 0);

/** "stopped: <error>", the error's first line. */
export function failureText(error: string | undefined): string {
  const first = (error ?? '').split('\n')[0].trim();
  return t('native.status.stopped_why', { why: first || t('native.status.agent_ended') });
}

export function sessionNotices(machines: readonly MachineView[]): NoticeItem[] {
  const needs: NoticeItem[] = [];
  const failed: NoticeItem[] = [];
  for (const view of machines) {
    if (view.state !== 'connected') continue;
    for (const session of view.sessions) {
      const base = { key: tabKey(view.machine.id, session.id), machineId: view.machine.id, machineName: view.machine.name, session };
      if (session.state === 'waiting') needs.push({ ...base, kind: 'needs', detail: t('native.status.waiting') });
      else if (session.state === 'error') failed.push({ ...base, kind: 'failed', detail: failureText(session.error) });
    }
  }
  const newest = (a: NoticeItem, b: NoticeItem) => since(b.session) - since(a.session);
  return [...needs.sort(newest), ...failed.sort(newest)];
}
