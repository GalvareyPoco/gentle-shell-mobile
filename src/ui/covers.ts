import { useSyncExternalStore } from 'react';

let open = 0;
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of [...listeners]) listener();
}

export function cover(): () => void {
  open += 1;
  emit();
  let ended = false;
  return () => {
    if (ended) return;
    ended = true;
    open -= 1;
    emit();
  };
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

const covered = () => open > 0;

export function useCovered(): boolean {
  return useSyncExternalStore(subscribe, covered);
}
