import type { TextKey } from '../i18n';
import type { MachineView } from '../machines/fleet';
import type { SessionRowData } from '../shell/sidebar';

export const RECENT = 3;

export function recentSessions(group: { rows: readonly SessionRowData[] }): SessionRowData[] {
  return group.rows
    .map((row, i) => [row, i] as const)
    .sort(([a, i], [b, j]) => (b.session.since ?? 0) - (a.session.since ?? 0) || i - j)
    .slice(0, RECENT)
    .map(([row]) => row);
}

export function homeTerminal(machines: readonly MachineView[]): { machineId: string } | { why: TextKey } {
  const connected = machines.filter((m) => m.state === 'connected');
  if (connected.length === 0) return { why: 'native.home.terminal_offline' };
  if (connected.length > 1) return { why: 'native.home.terminal_pick' };
  const [only] = connected;
  if (!only.capabilities.terminalSessions) return { why: 'workspace.machines.terminal_unavailable' };
  return { machineId: only.machine.id };
}
