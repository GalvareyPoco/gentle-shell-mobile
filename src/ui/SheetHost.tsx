// React Native has no portal, so one host at the app root draws every bottom sheet, above drawers
// and overlays, in the order they opened.

import { NavigationContext, NavigationRouteContext } from '@react-navigation/native';
import { createContext, useContext, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { LeaveHostContext } from '../profiles/leaveHost';
import { EditProfilesContext } from '../shell/EditProfilesContext';
import { WorkspaceNamesContext } from '../shell/workspaceNames';

type Entry = { id: number; node: ReactNode };

class SheetStore {
  private entries: Entry[] = [];
  private listeners = new Set<() => void>();
  private next = 1;

  newId(): number {
    return this.next++;
  }

  set(id: number, node: ReactNode): void {
    const at = this.entries.findIndex((e) => e.id === id);
    if (at >= 0) this.entries = this.entries.map((e, i) => (i === at ? { id, node } : e));
    else this.entries = [...this.entries, { id, node }];
    this.emit();
  }

  remove(id: number): void {
    if (!this.entries.some((e) => e.id === id)) return;
    this.entries = this.entries.filter((e) => e.id !== id);
    this.emit();
  }

  snapshot = (): readonly Entry[] => this.entries;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private emit(): void {
    for (const listener of [...this.listeners]) listener();
  }
}

const HostContext = createContext<SheetStore | null>(null);

export function SheetHost({ children }: { children: ReactNode }) {
  const [store] = useState(() => new SheetStore());
  return (
    <HostContext.Provider value={store}>
      <View style={styles.root}>
        {children}
        <Layer store={store} />
      </View>
    </HostContext.Provider>
  );
}

function Layer({ store }: { store: SheetStore }) {
  const entries = useSyncExternalStore(store.subscribe, store.snapshot);
  if (entries.length === 0) return null;
  return (
    <View testID="sheet-host" style={styles.layer} pointerEvents="box-none">
      {entries.map((e) => (
        <View key={e.id} style={StyleSheet.absoluteFill} pointerEvents="box-none">
          {e.node}
        </View>
      ))}
    </View>
  );
}

/**
 * Draws `node` (a sheet) in the root host while the calling component is mounted; returns what to
 * draw in place.
 */
export function useHostedSheet(node: ReactNode): ReactNode {
  const store = useContext(HostContext);
  const id = useRef(0);
  const bridged = useBridge(node);
  useLayoutEffect(() => {
    if (!store) return;
    if (!id.current) id.current = store.newId();
    store.set(id.current, bridged);
  });
  useLayoutEffect(() => {
    if (!store) return;
    return () => {
      if (id.current) store.remove(id.current);
      id.current = 0;
    };
  }, [store]);
  return store ? null : node;
}

/**
 * `node` under the root's providers, with the opener's navigation and shell contexts carried over
 * so it reads them as if drawn in place.
 */
function useBridge(node: ReactNode): ReactNode {
  const navigation = useContext(NavigationContext);
  const route = useContext(NavigationRouteContext);
  const names = useContext(WorkspaceNamesContext);
  const editProfiles = useContext(EditProfilesContext);
  const leaveHost = useContext(LeaveHostContext);
  return (
    <NavigationContext.Provider value={navigation}>
      <NavigationRouteContext.Provider value={route}>
        <WorkspaceNamesContext.Provider value={names}>
          <EditProfilesContext.Provider value={editProfiles}>
            <LeaveHostContext.Provider value={leaveHost}>{node}</LeaveHostContext.Provider>
          </EditProfilesContext.Provider>
        </WorkspaceNamesContext.Provider>
      </NavigationRouteContext.Provider>
    </NavigationContext.Provider>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  layer: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, zIndex: 1000 },
});
