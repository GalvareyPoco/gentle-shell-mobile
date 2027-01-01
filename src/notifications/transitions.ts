import { t, type Translate } from '../i18n';
import type { MachineView } from '../machines/fleet';
import { tabKey } from '../state/tabs';
import { stateTitle, type WorkState } from '../ui/states';
import type { LocalNotification } from './notifier';

export type Change = 'needs-you' | 'failed' | 'finished';

export interface Seen {
  machineId: string;
  sessionId: string;
  state: string;
  title: string;
  machineName: string;
  cwd?: string;
}

export type States = Map<string, Seen>;

function titleOf(title: string, cwd: string | undefined): string {
  if (title.trim() !== '') return title;
  const part = (cwd ?? '')
    .split(/[/\\]/)
    .filter((p) => p !== '')
    .pop();
  return part ?? t('native.notify.session');
}

export const KINDS: readonly Change[] = ['needs-you', 'failed', 'finished'];

export function statesOf(machines: readonly MachineView[], last: States = new Map()): States {
  const out: States = new Map();
  for (const m of machines) {
    if (m.state !== 'connected' || m.listed === false) {
      for (const [key, seen] of last) if (seen.machineId === m.machine.id) out.set(key, seen);
      continue;
    }
    for (const s of m.sessions) {
      out.set(tabKey(m.machine.id, s.id), { machineId: m.machine.id, sessionId: s.id, state: s.state ?? '', title: titleOf(s.title, s.cwd), machineName: m.machine.name, cwd: s.cwd });
    }
  }
  return out;
}

export function changes(before: States, after: States): { key: string; seen: Seen; change: Change }[] {
  const out: { key: string; seen: Seen; change: Change }[] = [];
  for (const [key, seen] of after) {
    const was = before.get(key)?.state;
    if (was === undefined) continue;
    const now = seen.state;
    let change: Change;
    if (now === 'waiting' && was !== 'waiting') change = 'needs-you';
    else if (now === 'error' && was !== 'error') change = 'failed';
    else if (was === 'working' && now === 'idle') change = 'finished';
    else continue;
    out.push({ key, seen, change });
  }
  const order = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
  return out.sort((a, b) => order(a.seen.machineId, b.seen.machineId) || order(a.seen.sessionId, b.seen.sessionId));
}

const WORK: Record<Change, WorkState> = { 'needs-you': 'needs', failed: 'failed', finished: 'done' };

export const changeTitle = (translate: Translate, change: Change): string => stateTitle(translate, WORK[change]);

export function notificationOf(seen: Seen, change: Change): LocalNotification {
  const state = changeTitle(t, change);
  return {
    id: tabKey(seen.machineId, seen.sessionId),
    title: seen.title,
    body: t('native.notify.body', { state, machine: seen.machineName }),
    machineId: seen.machineId,
    sessionId: seen.sessionId,
  };
}
