import { countGroups, GROUPS, type Group } from './map/groups';
import type { CenterSession } from './rules';

export interface Tells {
  group: Group | null;
  count: number;
  moves: 'beats' | 'breathes' | null;
}

export function beaconOf(sessions: readonly CenterSession[]): Tells {
  const counts = countGroups(sessions);
  const group = GROUPS.find((one) => counts[one] > 0) ?? null;
  return {
    group,
    count: group ? counts[group] : 0,
    moves: counts.needs ? 'beats' : counts.working ? 'breathes' : null,
  };
}
