import { useEffect, useState } from 'react';

import { useFleet } from '../state/FleetContext';

const TRYING_MS = 1500;

export function useReconnect(machineId: string): { trying: boolean; reconnect(): void } {
  const fleet = useFleet();
  const [trying, setTrying] = useState(false);
  useEffect(() => {
    if (!trying) return;
    const timer = setTimeout(() => setTrying(false), TRYING_MS);
    return () => clearTimeout(timer);
  }, [trying]);
  return {
    trying,
    reconnect: () => {
      setTrying(true);
      fleet.client(machineId)?.reconnectNow();
    },
  };
}
