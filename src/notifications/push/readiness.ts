import type { MachineView } from '../../machines/fleet';
import type { PushState } from './controller';

export type PushReadiness =
  | { kind: 'no-distributor' }
  | { kind: 'stopped'; distributor: string; enabled: boolean }
  | { kind: 'unregistered'; distributor: string }
  | { kind: 'machines'; machines: string[]; host: string };

export function pushReadiness(state: PushState, machines: readonly MachineView[]): PushReadiness | null {
  const { distributors, enabled, busy, error } = state;
  const distributor = distributors.find((d) => d.id === state.distributor) ?? distributors[0];
  if (!distributor) return { kind: 'no-distributor' };
  if (distributor.stopped) return { kind: 'stopped', distributor: distributor.label, enabled };
  if (busy || error) return null;
  if (!enabled) return { kind: 'unregistered', distributor: distributor.label };
  const host = machines.find((m) => m.machine.id === state.machineId)?.machine;
  if (!host) return null;
  const without = machines.filter((m) => m.state === 'connected' && m.machine.id !== host.id && m.machine.via !== host.id);
  return without.length ? { kind: 'machines', machines: without.map((m) => m.machine.name), host: host.name } : null;
}
