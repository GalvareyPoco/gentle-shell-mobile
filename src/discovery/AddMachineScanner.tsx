import { useState } from 'react';

import { formatAddress, type Address } from '../machines/address';
import { useFleet } from '../state/FleetContext';
import { ScanMachineScreen } from './ScanMachineScreen';

export function tailnetAddress(address: Address): string {
  return `tailscale://${formatAddress(address)}`;
}

export function AddMachineScanner({ onClose }: { onClose(): void }) {
  const fleet = useFleet();
  const [error, setError] = useState<string | null>(null);
  const found = async (address: Address) => {
    setError(null);
    try {
      await fleet.store.add({ name: '', address: tailnetAddress(address) });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      return;
    }
    onClose();
  };
  return (
    <ScanMachineScreen
      error={error}
      onFound={(address) => void found(address)}
      onPair={(link, deviceName, events) =>
        fleet.pair(link, deviceName, {
          ...events,
          onPaired: (machine) => {
            events.onPaired(machine);
            onClose();
          },
        })
      }
      onClose={onClose}
    />
  );
}
