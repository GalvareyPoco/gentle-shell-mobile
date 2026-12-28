import { createContext, useContext, useSyncExternalStore, type ReactNode } from 'react';

import type { TabStore, TabsState } from './tabs';

const TabsContext = createContext<TabStore | null>(null);

export function TabsProvider({ store, children }: { store: TabStore; children: ReactNode }) {
  return <TabsContext.Provider value={store}>{children}</TabsContext.Provider>;
}

export function useTabs(): TabStore {
  const store = useContext(TabsContext);
  if (!store) throw new Error('useTabs outside TabsProvider');
  return store;
}

export function useTabsSnapshot(): TabsState {
  const store = useTabs();
  return useSyncExternalStore(store.subscribe, store.snapshot, store.snapshot);
}

export const DemoContext = createContext(false);
