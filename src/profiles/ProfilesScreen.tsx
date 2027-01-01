import { useCallback, useContext, useRef } from 'react';
import { View } from 'react-native';

import { MachineDesktop } from '../settings/MachineDesktop';
import { SignInContext } from '../shell/SignInContext';
import { space } from '../theme';
import { styles as common } from '../ui/common';
import { ProfilesEditor, type LeaveGuard } from './ProfilesEditor';
import { useTheme } from '../theme/store';

export function ProfilesScreen({ machineId, sessionId }: { machineId?: string; sessionId?: string }) {
  useTheme();
  const openSignIn = useContext(SignInContext);
  const guard = useRef<LeaveGuard | null>(null);
  const unsaved = useRef<(() => number) | null>(null);
  const register = useCallback((g: LeaveGuard | null, count?: () => number) => {
    guard.current = g;
    unsaved.current = g ? (count ?? null) : null;
  }, []);
  const beforeSwitch = useCallback((go: () => void) => {
    if (!guard.current?.(go)) go();
  }, []);
  const holding = useCallback(() => (unsaved.current?.() ?? 0) > 0, []);
  return (
    <View style={[common.screen, { paddingTop: space.gap }]}>
      <MachineDesktop machineId={machineId} sessionId={sessionId} fill beforeSwitch={beforeSwitch} holding={holding}>
        {(link, machine, offline) => {
          const own = !!sessionId && machine.machine.id === machineId && link.session === sessionId;
          const folder = own ? (machine.sessions.find((s) => s.id === sessionId)?.cwd ?? null) : null;
          const signIn = openSignIn && machine.capabilities.login ? (provider: string) => openSignIn(machine.machine.id, provider) : undefined;
          return <ProfilesEditor link={link} machine={machine.machine.name} session={own} folder={folder} onLeaveGuard={register} offline={offline} onSignIn={signIn} />;
        }}
      </MachineDesktop>
    </View>
  );
}
