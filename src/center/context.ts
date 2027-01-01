import { createContext, useContext, useLayoutEffect, useMemo, useState, useSyncExternalStore } from 'react';

import { appChats } from '../conversation/ui/appChats';
import { MemoryStorage, type KeyValueStorage } from '../machines/store';
import { DestinationStore } from '../state/destination';
import { AttentionStore } from './attention';
import { Letters } from './live/letters';
import type { Scene } from './live/traffic';
import type { Attention } from './rules';
import { laidOut, Talk, type Screen, type TalkState } from './talk';

export interface Center {
  attention: AttentionStore;
  talk: Talk;
  letters: Letters;
  destination: DestinationStore;
}

export function createCenter(storage: KeyValueStorage): Center {
  const attention = new AttentionStore(storage);
  void attention.load();
  const destination = new DestinationStore(storage);
  void destination.load();
  const letters = new Letters();
  return { attention, destination, letters, talk: new Talk({ chats: appChats(), onSent: (to, text, sent) => letters.wrote(to, text, sent) }) };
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

export function useLetters(): { letters: Letters; scene: Scene } {
  const { letters } = useCenter();
  return { letters, scene: useSyncExternalStore(letters.subscribe, letters.snapshot, letters.snapshot) };
}

export function useTalk(wide: boolean): { talk: Talk; screen: Screen; state: TalkState } {
  const { talk } = useCenter();
  const [id] = useState(() => ({}));
  const screen = useMemo(() => ({ id, wide }), [id, wide]);
  const kept = useSyncExternalStore(talk.subscribe, talk.snapshot, talk.snapshot);
  useLayoutEffect(() => talk.drawnOn(screen), [talk, screen]);
  return { talk, screen, state: useMemo(() => laidOut(kept, screen), [kept, screen]) };
}
