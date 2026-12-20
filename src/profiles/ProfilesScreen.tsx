import { useCallback, useRef } from 'react';
import { View } from 'react-native';

import { MachineDesktop } from '../settings/MachineDesktop';
import { space } from '../theme';
import { styles as common } from '../ui/common';
import { ProfilesEditor, type LeaveGuard } from './ProfilesEditor';
import { useTheme } from '../theme/store';

export function ProfilesScreen({ machineId, sessionId }: { machineId?: string; sessionId?: string }) {
  useTheme();
  const guard = useRef<LeaveGuard | null>(null);
  const unsaved = useRef<(() => number) | null>(null);
  const register = useCallback((g: LeaveGuard | null, count?: () => number) => {
    guard.current = g;
    unsaved.current = g ? (count ?? null) : null;
  }, []);
  const beforeSwitch = useCallback((go: () => void) => {
    if (!guard.current?.(go)) go();
  }, []);
  // A machine that drops with unsaved edits stays shown, its draft kept.
  const holding = useCallback(() => (unsaved.current?.() ?? 0) > 0, []);
  return (
    <View style={[common.screen, { paddingTop: space.gap }]}>
      <MachineDesktop machineId={machineId} sessionId={sessionId} fill beforeSwitch={beforeSwitch} holding={holding}>
        {(link, machine, offline) => {
          const own = !!sessionId && machine.machine.id === machineId && link.session === sessionId;
          const folder = own ? (machine.sessions.find((s) => s.id === sessionId)?.cwd ?? null) : null;
          return <ProfilesEditor link={link} machine={machine.machine.name} session={own} folder={folder} onLeaveGuard={register} offline={offline} />;
        }}
      </MachineDesktop>
    </View>
  );
}
