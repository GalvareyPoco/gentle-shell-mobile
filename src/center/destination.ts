import { useEffect, useSyncExternalStore } from 'react';

import type { MachineView } from '../machines/fleet';
import type { DestinationStore } from '../state/destination';
import { heldPlace, placeFor, type Place } from './rules';

export function useDestination(store: DestinationStore, known: readonly Place[], machines: readonly MachineView[]): Place | null | undefined {
  const { loaded, chosen, offered } = useSyncExternalStore(store.subscribe, store.snapshot, store.snapshot);
  const place = loaded ? placeFor(chosen, offered, known, machines) : undefined;
  const isDefault = !!place && !heldPlace(chosen, known, machines);
  useEffect(() => {
    if (place && isDefault) store.offer(place);
  }, [store, place, isDefault]);
  return place;
}
