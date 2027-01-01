import { t } from '../i18n';
import type { MachineView } from '../machines/fleet';
import type { SessionEntry } from '../relay/protocol';
import { tabKey } from '../state/tabs';
import { failedWhy, workWord } from '../ui/states';
import { failureReason } from './sidebar';

export interface NoticeItem {
  key: string;
  machineId: string;
  machineName: string;
  session: SessionEntry;
  kind: 'needs' | 'failed';
  detail: string;
}

const since = (s: SessionEntry) => (typeof s.since === 'number' && Number.isFinite(s.since) ? s.since : 0);

export function failureText(error: string | undefined): string {
  const first = (error ?? '').split('\n')[0].trim();
  return failedWhy(first || t('native.status.agent_ended'));
}

export function sessionNotices(machines: readonly MachineView[]): NoticeItem[] {
  const needs: NoticeItem[] = [];
  const failed: NoticeItem[] = [];
  for (const view of machines) {
    if (view.state !== 'connected') continue;
    for (const session of view.sessions) {
      const base = { key: tabKey(view.machine.id, session.id), machineId: view.machine.id, machineName: view.machine.name, session };
      if (session.state === 'waiting') needs.push({ ...base, kind: 'needs', detail: workWord(t, 'needs') });
      else {
        const why = failureReason(session);
        if (why !== undefined) failed.push({ ...base, kind: 'failed', detail: failureText(why) });
      }
    }
  }
  const newest = (a: NoticeItem, b: NoticeItem) => since(b.session) - since(a.session);
  return [...needs.sort(newest), ...failed.sort(newest)];
}
