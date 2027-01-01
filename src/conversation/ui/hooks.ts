import { NavigationContext } from '@react-navigation/native';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';

import type { ConnectionState } from '../../relay/client';
import type { SessionEntry } from '../../relay/protocol';
import type { ChatWork, ChatWorks } from '../chatWork';
import { whileInFront } from '../../state/inFront';
import type { ConversationRelay } from '../relayPort';
import { retainConversation, sharedConversation } from '../follow';
import { PromptQueue, type PutBack, type QueueState } from '../queue';
import { pickedAgain, type PickedImage } from './images';
import type { ConversationSession, ConversationView } from '../session';
import type { AssistantItem, Item } from '../types';

export function usePromptQueue(session: ConversationSession, work: ChatWork<PickedImage>, ready: boolean): Omit<QueueState, 'putBack'> & Pick<PromptQueue, 'edit' | 'sendNow' | 'stop' | 'dismissGone'> {
  const queue = useMemo(() => new PromptQueue(session), [session]);
  const giveBack = useCallback((back: PutBack) => work.giveBack({ ...back, images: back.images.map(pickedAgain) }), [work]);
  useEffect(() => {
    queue.enter();
    return () => {
      queue.leave(giveBack);
      queue.dispose();
    };
  }, [queue, giveBack]);
  const { putBack, ...state } = useSyncExternalStore(queue.subscribe, queue.getState);
  useEffect(() => {
    const back = ready && putBack ? queue.take() : null;
    if (back) giveBack(back);
  }, [queue, giveBack, putBack, ready]);
  return { ...state, edit: queue.edit, sendNow: queue.sendNow, stop: queue.stop, dismissGone: queue.dismissGone };
}

export function useConversation(relay: ConversationRelay, sessionId: string): { session: ConversationSession; view: ConversationView } {
  const session = useMemo(() => sharedConversation(relay, sessionId), [relay, sessionId]);
  useEffect(() => {
    const release = retainConversation(relay, session);
    relay.reconnectNow?.();
    const watch = AppState.addEventListener?.('change', (state) => {
      if (state === 'background') session.suspend();
      else if (state === 'active') {
        relay.reconnectNow?.();
        session.resume();
      }
    });
    return () => {
      watch?.remove();
      release();
    };
  }, [relay, session]);
  const view = useSyncExternalStore(
    (onChange) => {
      const off = session.subscribe(onChange);
      return () => void off();
    },
    () => session.view,
  );
  return { session, view };
}

export function useRelayState(relay: ConversationRelay): ConnectionState {
  return useSyncExternalStore(
    (onChange) => {
      const off = relay.onState(onChange);
      return () => void off();
    },
    () => relay.state,
  );
}

export function useLiveSession(relay: ConversationRelay, sessionId: string): SessionEntry | null {
  const subscribe = useMemo(
    () =>
      whileInFront((onChange) => {
        const off = relay.subscribe((message) => {
          if (message.type === 'sessions') onChange();
        });
        return () => void off();
      }),
    [relay],
  );
  return useSyncExternalStore(
    subscribe,
    () => relay.sessions?.find((s) => s.id === sessionId) ?? null,
  );
}

export function useDraftsLoaded(store: ChatWorks<PickedImage>): boolean {
  const [loaded, setLoaded] = useState(store.loaded);
  useEffect(() => {
    let live = true;
    store.load().then(() => {
      if (live) setLoaded(true);
    });
    return () => {
      live = false;
    };
  }, [store]);
  return loaded || store.loaded;
}

export const HidesChatContext = createContext<() => () => void>(() => () => undefined);

export function useHidesChat(): void {
  const hide = useContext(HidesChatContext);
  useEffect(() => hide(), [hide]);
}

export function useScreenFocused(): boolean {
  const navigation = useContext(NavigationContext);
  const subscribe = useCallback(
    (onChange: () => void) => {
      const offs = navigation ? [navigation.addListener('focus', onChange), navigation.addListener('blur', onChange)] : [];
      return () => offs.forEach((off) => off());
    },
    [navigation],
  );
  return useSyncExternalStore(subscribe, () => navigation?.isFocused() ?? true);
}

export function useNow(ms: number, active = true): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(timer);
  }, [ms, active]);
  return active ? now : 0;
}

export class Expanded {
  private readonly open = new Set<string>();
  private readonly listeners = new Set<() => void>();
  version = 0;

  has = (key: string): boolean => this.open.has(key);

  toggle = (key: string): void => {
    if (!this.open.delete(key)) this.open.add(key);
    this.version++;
    for (const listener of [...this.listeners]) listener();
  };

  setAll = (keys: readonly string[], open: boolean): void => {
    for (const key of keys) {
      if (open) this.open.add(key);
      else this.open.delete(key);
    }
    this.version++;
    for (const listener of [...this.listeners]) listener();
  };

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };
}

export const ExpandedContext = createContext<Expanded>(new Expanded());

export function useExpanded(key: string): [boolean, () => void] {
  const store = useContext(ExpandedContext);
  const open = useSyncExternalStore(store.subscribe, () => store.has(key));
  return [open, () => store.toggle(key)];
}

export function useExpandedStore(): Expanded {
  const store = useContext(ExpandedContext);
  const [, setVersion] = useState(0);
  useEffect(() => store.subscribe(() => setVersion((v) => v + 1)), [store]);
  return store;
}

export class ThoughtClock {
  private readonly spans = new Map<string, { start: number; end: number | null }>();
  private readonly listeners = new Set<() => void>();

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  span = (id: string): { start: number; end: number | null } | undefined => this.spans.get(id);

  mark(id: string, live: boolean, now: number): void {
    const span = this.spans.get(id);
    if (!span && live) this.spans.set(id, { start: now, end: null });
    else if (span && !live && span.end == null) this.spans.set(id, { ...span, end: now });
    else return;
    for (const listener of [...this.listeners]) listener();
  }
}

export const ThoughtClockContext = createContext<ThoughtClock>(new ThoughtClock());

export const thoughtId = (item: AssistantItem, block: number) => `${item.key}/thinking-${block}`;

export function liveBlock(item: AssistantItem): number {
  if (!item.streaming) return -1;
  let at = item.blocks.length - 1;
  while (at >= 0 && item.blocks[at].type === 'pending') at--;
  return at;
}

export function useThoughtTimes(items: readonly Item[]): void {
  const clock = useContext(ThoughtClockContext);
  useEffect(() => {
    const now = Date.now();
    for (let i = items.length - 1; i >= 0 && items[i].kind !== 'user'; i--) {
      const item = items[i];
      if (item.kind !== 'assistant') continue;
      const live = liveBlock(item);
      item.blocks.forEach((block, b) => {
        if (block.type === 'thinking' && block.text.trim()) clock.mark(thoughtId(item, b), b === live, now);
      });
    }
  }, [clock, items]);
}

export const TurnContext = createContext<{ startedAt: number | null; waits: boolean }>({ startedAt: null, waits: false });

export const ThinkingContext = createContext(true);

export function bornClock(windowMs = 300): (key: string) => boolean {
  const born = new Map<string, number>();
  return (key: string) => {
    const now = Date.now();
    let at = born.get(key);
    if (at === undefined) {
      at = now;
      born.set(key, at);
    }
    return now - at < windowMs;
  };
}

