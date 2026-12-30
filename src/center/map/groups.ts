import type { MapItem } from '../mapShape';
import type { CenterSession, CenterSessionState } from '../rules';

export const GROUPS = ['needs', 'failed', 'working', 'review', 'paused'] as const;

export type Group = (typeof GROUPS)[number];

const GROUP_OF: Record<CenterSessionState, Group | null> = { needs: 'needs', failed: 'failed', working: 'working', finished: 'review', idle: 'paused', asleep: 'paused', away: null };

export function countGroups(sessions: readonly CenterSession[]): Record<Group, number> {
  const counts = { needs: 0, failed: 0, working: 0, review: 0, paused: 0 };
  for (const { state } of sessions) {
    const group = GROUP_OF[state];
    if (group) counts[group]++;
  }
  return counts;
}

export const lights = (group: Group | null, { sessions }: Pick<MapItem, 'sessions'>): boolean => group === null || sessions.some(({ state }) => GROUP_OF[state] === group);

export const firstLit = (group: Group, items: readonly MapItem[]): MapItem | null => items.find((item) => lights(group, item)) ?? null;
