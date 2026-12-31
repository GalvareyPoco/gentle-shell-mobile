import type { ReactNode } from 'react';
import { View } from 'react-native';

import { useT } from '../i18n';
import { useMachine } from '../machines/useMachine';
import type { Capability } from '../relay/capabilities';
import type { RelayClient } from '../relay/client';
import { AboveBar } from './AboveBar';
import { EmptyState, styles as common } from './common';
import type { IconName } from './Icon';
import { useTheme } from '../theme/store';

export interface MachineGateProps {
  machineId: string;
  needs: Capability;
  unavailable: string;
  icon: IconName;
  ownEdge?: boolean;
  children: (client: RelayClient, machineName: string) => ReactNode;
}

export function MachineGate({ machineId, needs, unavailable, icon, ownEdge = false, children }: MachineGateProps) {
  useTheme();
  const t = useT();
  const { view, client, name, connected, capabilities } = useMachine(machineId);
  let blocked: ReactNode = null;
  if (!view || !client) {
    blocked = <EmptyState icon="server" title={t('native.shell.machine_gone_title')} body={t('native.shell.machine_removed')} />;
  } else if (!connected) {
    blocked = (
      <EmptyState
        icon="off"
        title={view.state === 'connecting' ? t('native.machines.connecting_to', { name }) : t('native.machines.not_reachable', { name })}
        body={view.reason ?? t('native.machines.shows_when_back')}
      />
    );
  } else if (!capabilities[needs]) {
    blocked = <EmptyState icon={icon} title={unavailable} body={t('native.machines.server_lacks', { name })} />;
  }
  if (blocked) return <View style={common.screen}>{blocked}</View>;
  const screen = children(client!, name);
  return ownEdge ? <>{screen}</> : <AboveBar>{screen}</AboveBar>;
}
