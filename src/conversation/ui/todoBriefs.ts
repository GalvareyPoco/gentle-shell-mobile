import { useSyncExternalStore } from 'react';

export interface Brief {
  done: number;
  total: number;
  blocked: number;
}

let briefs: ReadonlyMap<string, Brief> = new Map();
const listeners = new Set<() => void>();

export function setBrief(key: string, brief: Brief | null): void {
  const was = briefs.get(key);
  if (brief && was && was.done === brief.done && was.total === brief.total && was.blocked === brief.blocked) return;
  if (!brief && !was) return;
  const next = new Map(briefs);
  if (brief) next.set(key, brief);
  else next.delete(key);
  briefs = next;
  for (const listener of [...listeners]) listener();
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
const snapshot = () => briefs;

export const briefsNow = snapshot;

export const subscribeBriefs = subscribe;

export function useBriefs(): ReadonlyMap<string, Brief> {
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}
