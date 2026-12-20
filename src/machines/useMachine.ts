import { t } from '../i18n';
import { NO_CAPABILITIES } from '../relay/capabilities';
import { useFleet, useFleetSnapshot } from '../state/FleetContext';

export function useMachine(machineId: string) {
  const fleet = useFleet();
  const { machines } = useFleetSnapshot();
  const view = machines.find((m) => m.machine.id === machineId);
  const client = fleet.client(machineId);
  return {
    view,
    client,
    name: view?.machine.name ?? t('settings.remote.this_machine'),
    connected: view?.state === 'connected',
    capabilities: view?.capabilities ?? NO_CAPABILITIES,
  };
}
