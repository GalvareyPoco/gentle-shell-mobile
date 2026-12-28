import { createContext, useContext, useSyncExternalStore } from 'react';

import { appDrafts } from '../conversation/ui/appDrafts';
import { MemoryStorage, type KeyValueStorage } from '../machines/store';
import { AttentionStore } from './attention';
import type { Attention } from './rules';
import { Talk, type TalkState } from './talk';

export interface Center {
  attention: AttentionStore;
  talk: Talk;
}

export function createCenter(storage: KeyValueStorage): Center {
  const attention = new AttentionStore(storage);
  void attention.load();
  return { attention, talk: new Talk({ drafts: appDrafts() }) };
}

let app: Center | null = null;

export function appCenter(): Center {
  if (app) return app;
  let storage: KeyValueStorage;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    storage = (require('../machines/asyncStorage') as typeof import('../machines/asyncStorage')).appStorage;
  } catch {
    storage = new MemoryStorage();
  }
  app = createCenter(storage);
  return app;
}

export const CenterContext = createContext<Center | null>(null);

export function useCenter(): Center {
  return useContext(CenterContext) ?? appCenter();
}

export function useAttention(): Attention {
  const { attention } = useCenter();
  return useSyncExternalStore(attention.subscribe, attention.snapshot, attention.snapshot);
}

export function useFinished(): readonly string[] {
  return useFinishedIn(useCenter().attention);
}

export function useFinishedIn(attention: AttentionStore): readonly string[] {
  const finished = () => attention.snapshot().finished;
  return useSyncExternalStore(attention.subscribe, finished, finished);
}

export function useTalk(): { talk: Talk; state: TalkState } {
  const { talk } = useCenter();
  return { talk, state: useSyncExternalStore(talk.subscribe, talk.snapshot, talk.snapshot) };
}
