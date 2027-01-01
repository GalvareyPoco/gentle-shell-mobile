import { createContext, useContext, useMemo, useSyncExternalStore, type ReactNode } from 'react';

import type { Fleet, FleetSnapshot } from '../machines/fleet';
import { whileInFront } from './inFront';

const FleetContext = createContext<Fleet | null>(null);

export function FleetProvider({ fleet, children }: { fleet: Fleet; children: ReactNode }) {
  return <FleetContext.Provider value={fleet}>{children}</FleetContext.Provider>;
}

export function useFleet(): Fleet {
  const fleet = useContext(FleetContext);
  if (!fleet) throw new Error('useFleet outside FleetProvider');
  return fleet;
}

export function useFleetSnapshot(): FleetSnapshot {
  const fleet = useFleet();
  const subscribe = useMemo(() => whileInFront(fleet.subscribe), [fleet]);
  return useSyncExternalStore(subscribe, fleet.snapshot, fleet.snapshot);
}
