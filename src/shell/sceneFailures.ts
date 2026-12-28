import { useCallback, useSyncExternalStore } from 'react';

export interface SceneFailures {
  has(scene: string): boolean;
  add(scene: string): void;
  clear(): void;
  version(): number;
  subscribe(listener: () => void): () => void;
}

export function createSceneFailures(): SceneFailures {
  const failed = new Set<string>();
  const listeners = new Set<() => void>();
  let version = 0;
  return {
    has: (scene) => failed.has(scene),
    add(scene) {
      if (failed.has(scene)) return;
      failed.add(scene);
      version++;
      listeners.forEach((l) => l());
    },
    clear: () => failed.clear(),
    version: () => version,
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}

let app: SceneFailures | null = null;

export function appSceneFailures(): SceneFailures {
  return (app ??= createSceneFailures());
}

export function useSceneFailures(store: SceneFailures = appSceneFailures()): { failed(scene: string): boolean; fail(scene: string): void } {
  useSyncExternalStore(store.subscribe, store.version);
  const fail = useCallback((scene: string) => store.add(scene), [store]);
  return { failed: store.has, fail };
}

export function forgetSceneFailures(): void {
  appSceneFailures().clear();
}
