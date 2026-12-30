import { act, fireEvent, render, screen } from '@testing-library/react-native';

import type { SessionControls } from '../../controls/controls';
import { ProfileSheet } from '../../controls/sheets/ProfileSheet';
import { FleetProvider } from '../../state/FleetContext';
import { MemoryStorage } from '../../machines/store';
import { TabStore } from '../../state/tabs';
import { marksFleet, mountShell } from '../../testing/shell/testShell';
import { EditProfilesContext } from '../../shell/EditProfilesContext';
import { toolsFleet } from '../../testing/toolsHost';
import { pump } from '../../testing/relayHarness';
import { ProfilesScreen } from '../ProfilesScreen';
import { ProvidersScreen } from '../../providers/ProvidersScreen';

jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }));

let stop: (() => void) | null = null;
afterEach(async () => {
  await act(async () => stop?.());
  stop = null;
});

describe('entry points', () => {
  it('the menu opens Profiles (for the shown tab) and Providers as the desktop’s overlays', async () => {
    const env = await marksFleet();
    stop = env.stop;
    const store = await TabStore.load(new MemoryStorage());
    store.open({ machineId: env.machineId, sessionId: 'i1', title: 'Quiet one', cwd: '/home/me/docs' });
    const { screens } = await mountShell(env.fleet, store);
    await pump();
    await fireEvent.press(screen.getByLabelText('Menu'));
    await fireEvent.press(screen.getByLabelText('Profiles'));
    await pump();
    expect(screen.getByLabelText('Profiles screen')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
    await pump();
    await fireEvent.press(screen.getByLabelText('Menu'));
    await fireEvent.press(screen.getByLabelText('Providers'));
    await pump();
    expect(screen.getByLabelText('Providers screen')).toBeTruthy();
    expect(screens).toEqual([]);
  });

  it('the profile sheet offers "Edit profiles…" where the shell provides it', async () => {
    const controls = { readProfiles: async () => null } as unknown as SessionControls;
    const opened: string[] = [];
    const closed: string[] = [];
    await render(
      <EditProfilesContext.Provider value={() => opened.push('profiles')}>
        <ProfileSheet controls={controls} list={{ names: ['balanced'], active: 'balanced', summary: { balanced: '' } }} current="balanced" onClose={() => closed.push('x')} />
      </EditProfilesContext.Provider>,
    );
    await act(async () => fireEvent.press(screen.getByRole('button', { name: 'Edit profiles…' })));
    expect(opened).toEqual(['profiles']);
    expect(closed).toEqual(['x']);
  });

  it('the Profiles screen reads the chosen machine’s profiles through a session there', async () => {
    const env = await toolsFleet();
    stop = env.stop;
    await render(
      <FleetProvider fleet={env.fleet}>
        <ProfilesScreen machineId={env.machineId} />
      </FleetProvider>,
    );
    await pump();
    expect(screen.getByRole('button', { name: 'balanced, default' })).toBeTruthy();
    await act(async () => fireEvent.press(screen.getByRole('button', { name: 'balanced, default' })));
    expect(screen.getByRole('button', { name: 'Make default' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Use in this session' })).toBeNull();
  });

  it('the Providers screen signs in on the chosen machine', async () => {
    const env = await toolsFleet();
    stop = env.stop;
    await render(
      <FleetProvider fleet={env.fleet}>
        <ProvidersScreen machineId={env.machineId} />
      </FleetProvider>,
    );
    await pump();
    expect(screen.getByText('Credentials go to Workstation’s Gentle Shell auth.json, like /login there.')).toBeTruthy();
  });
});
