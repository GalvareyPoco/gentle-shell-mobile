import { fireEvent, render, screen } from '@testing-library/react-native';

import { Fleet } from '../../machines/fleet';
import { MachineStore, MemoryStorage } from '../../machines/store';
import { FakeTransport } from '../../relay/fakeTransport';
import { FleetProvider } from '../../state/FleetContext';
import { setAppVoiceSettings, VoiceSettings } from '../../voice/settings';
import { SettingsPageScreen } from '../SettingsScreen';

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: { getItem: async () => null, setItem: async () => undefined },
}));

beforeEach(() => setAppVoiceSettings(new VoiceSettings(new MemoryStorage())));
afterEach(() => setAppVoiceSettings(null));

it('Settings › General has Voice: the dictation language and the way to Voice models, no recognizer to choose', async () => {
  const store = await MachineStore.load(new MemoryStorage());
  const onOpen = jest.fn();
  await render(
    <FleetProvider fleet={new Fleet({ store, transport: new FakeTransport() })}>
      <SettingsPageScreen page="general" demo={false} onOpen={onOpen} />
    </FleetProvider>,
  );
  expect(screen.getByText('Voice')).toBeTruthy();
  expect(screen.getByLabelText('Dictation language')).toBeTruthy();
  expect(screen.queryByRole('switch')).toBeNull();
  await fireEvent.press(screen.getByLabelText(/^Voice models/));
  expect(onOpen).toHaveBeenCalledWith({ name: 'SettingsPage', page: 'voice-models' });
});
