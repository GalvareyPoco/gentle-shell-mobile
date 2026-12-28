import type { TextKey } from '../i18n';
import type { MachineView } from '../machines/fleet';

export type HomeSidebar = 'drawer' | 'rail' | 'open';

const PICK: Record<HomeSidebar, TextKey> = {
  drawer: 'native.home.terminal_pick',
  rail: 'native.home.terminal_pick_rail',
  open: 'native.home.terminal_pick_docked',
};

export function homeTerminal(machines: readonly MachineView[], sidebar: HomeSidebar): { machineId: string } | { why: TextKey } {
  const connected = machines.filter((m) => m.state === 'connected');
  if (connected.length === 0) return { why: 'native.home.terminal_offline' };
  if (connected.length > 1) return { why: PICK[sidebar] };
  const [only] = connected;
  if (!only.capabilities.terminalSessions) return { why: 'workspace.machines.terminal_unavailable' };
  return { machineId: only.machine.id };
}
