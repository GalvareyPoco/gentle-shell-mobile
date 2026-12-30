import { useEffect, useMemo, useSyncExternalStore } from 'react';

import { useT, type Translate } from '../i18n';
import type { MachineView } from '../machines/fleet';
import { useFinishedIn, type Center } from './context';
import { messageColor } from './live/names';
import { countGroups, GROUPS, type Group } from './map/groups';
import { centerSessions, needsYou, type CenterSession, type CenterSessionState } from './rules';
import { countWords, groupColor, joined } from './words';

export { FLASH } from './live/flashes';

const NUMBER_MOST = 99;
const GROUP_STATES = { failed: 'failed', working: 'working', review: 'finished', paused: 'idle' } as const satisfies Record<Exclude<Group, 'needs'>, CenterSessionState>;

export interface Tells {
  group: Group | null;
  count: number;
  moves: 'beats' | 'breathes' | null;
}

export interface Face {
  label: string;
  number: string | null;
  edges: readonly { group: Group; color: string; on: boolean }[];
}

export type Flashing = Pick<Center['letters'], 'flashes'>;

export function beaconOf(sessions: readonly CenterSession[]): Tells {
  const counts = countGroups(sessions);
  const group = GROUPS.find((one) => counts[one] > 0) ?? null;
  return {
    group,
    count: group ? counts[group] : 0,
    moves: counts.needs ? 'beats' : counts.working ? 'breathes' : null,
  };
}

export function useTells(center: Center, machines: readonly MachineView[]): Tells {
  const finished = useFinishedIn(center.attention);
  const { group, count, moves } = useMemo(() => beaconOf(centerSessions(machines, finished)), [machines, finished]);
  return useMemo(() => ({ group, count, moves }), [group, count, moves]);
}

export function faceOf(t: Translate, { group, count }: Tells): Face {
  return {
    label: words(t, group, count),
    number: group !== 'needs' ? null : count > NUMBER_MOST ? `${NUMBER_MOST}+` : String(count),
    edges: GROUPS.map((one) => ({ group: one, color: groupColor(one), on: one === group })),
  };
}

export function useFlash({ flashes }: Flashing, on: boolean): { id: number; color: string; wait: number } | null {
  useEffect(() => {
    flashes.watch(on);
    return () => flashes.watch(false);
  }, [flashes, on]);
  const flash = useSyncExternalStore(flashes.subscribe, flashes.snapshot);
  return on && flash ? { id: flash.id, color: messageColor(flash.message), wait: flashes.arrivesIn(flash) } : null;
}

export function useCenterLabel(machines: readonly MachineView[]): { count: number; label: string } {
  const t = useT();
  const count = useMemo(() => needsYou(machines), [machines]);
  return { count, label: words(t, count ? 'needs' : null, count) };
}

function words(t: Translate, group: Group | null, count: number): string {
  const name = t('command_center.name');
  if (!group) return name;
  if (group !== 'needs') return joined(name, countWords(t, GROUP_STATES[group], count));
  return joined(name, count === 1 ? t('command_center.needs_you.one') : t('command_center.needs_you.many', count));
}
