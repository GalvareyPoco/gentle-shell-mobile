import { View } from 'react-native';

import { useT } from '../i18n';
import { ConversationView } from '../conversation/ui/ConversationView';
import { titleOf } from '../inbox/grouping';
import { useFleet, useFleetSnapshot } from '../state/FleetContext';
import { failureReason } from '../shell/sidebar';
import { tabKey } from '../state/tabs';
import { EmptyState } from '../ui/common';
import { surface } from './sessionSurface';
import { useTheme } from '../theme/store';

export interface SessionScreenProps {
  machineId: string;
  sessionId: string;
  title: string;
  onBack: () => void;
  onCloseTab?: () => void;
  covered?: boolean;
  obscured?: boolean;
}

export function SessionScreen({ machineId, sessionId, title, onBack, onCloseTab, covered, obscured }: SessionScreenProps) {
  useTheme();
  const t = useT();
  const fleet = useFleet();
  const { machines } = useFleetSnapshot();
  const view = machines.find((m) => m.machine.id === machineId);
  const client = fleet.client(machineId);
  if (!view || !client) {
    return (
      <View style={surface.session}>
        <EmptyState icon="server" title={t('native.shell.machine_gone_title')} body={t('native.shell.machine_removed')} />
      </View>
    );
  }
  const session = view.sessions.find((s) => s.id === sessionId);
  const why = session && failureReason(session);
  return (
    <ConversationView
      key={`${machineId}/${sessionId}`}
      relay={client}
      machineId={machineId}
      sessionId={sessionId}
      onCloseTab={onCloseTab}
      covered={covered}
      obscured={obscured}
      title={session ? titleOf(session) : title}
      machineName={view.machine.name}
      cwd={session?.cwd}
      sessionError={why === undefined ? undefined : why || t('native.session.stopped_error')}
      onBack={onBack}
      underTabStrip
      tabKey={tabKey(machineId, sessionId)}
    />
  );
}
