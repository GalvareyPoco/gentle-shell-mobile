type Listener = () => void;

export interface Handoff<V> {
  set(key: string, value: V, at?: number): void;
  peek(key: string, at?: number): V | null;
  take(key: string, at?: number, accept?: (value: V) => boolean): V | null;
  clear(key: string): void;
  snapshot(): ReadonlyMap<string, V>;
  subscribe(listener: Listener): () => void;
}

export interface HandoffOptions<V> {
  ttlMs?: number;
  now?: () => number;
  same?: (kept: V, next: V) => boolean;
}

export interface Flag {
  raise(): void;
  lower(): void;
  isRaised(): boolean;
  subscribe(listener: Listener): () => void;
}

const stores = new Set<{ reset(): void }>();

const systemNow = () => Date.now();

export function createHandoff<V>(options: HandoffOptions<V> = {}): Handoff<V> {
  const { ttlMs, now = systemNow, same } = options;
  const entries = new Map<string, { value: V; at: number }>();
  const listeners = new Set<Listener>();
  let view: ReadonlyMap<string, V> | null = null;

  const changed = () => {
    view = null;
    for (const listener of [...listeners]) listener();
  };
  const fresh = (at: number, when: number) => ttlMs === undefined || when - at <= ttlMs;

  const store: Handoff<V> = {
    set(key, value, at = now()) {
      const kept = entries.get(key);
      if (kept && same?.(kept.value, value)) return;
      entries.set(key, { value, at });
      changed();
    },
    peek(key, at = now()) {
      const kept = entries.get(key);
      return kept && fresh(kept.at, at) ? kept.value : null;
    },
    take(key, at = now(), accept) {
      const kept = entries.get(key);
      if (!kept || (accept && !accept(kept.value))) return null;
      entries.delete(key);
      changed();
      return fresh(kept.at, at) ? kept.value : null;
    },
    clear(key) {
      if (entries.delete(key)) changed();
    },
    snapshot() {
      view ??= new Map([...entries].map(([key, kept]) => [key, kept.value]));
      return view;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
  stores.add({
    reset() {
      if (!entries.size) return;
      entries.clear();
      changed();
    },
  });
  return store;
}

const RAISED = 'raised';

export function createFlag(): Flag {
  const store = createHandoff<true>({ same: () => true });
  return {
    raise: () => store.set(RAISED, true),
    lower: () => store.clear(RAISED),
    isRaised: () => store.peek(RAISED) !== null,
    subscribe: (listener) => store.subscribe(listener),
  };
}

export function resetForTests(): void {
  for (const store of stores) store.reset();
}
