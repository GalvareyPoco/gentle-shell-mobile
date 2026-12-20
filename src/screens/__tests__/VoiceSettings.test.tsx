import { act, fireEvent, render, screen } from '@testing-library/react-native';

import { Fleet } from '../../machines/fleet';
import { MachineStore, MemoryStorage } from '../../machines/store';
import { FakeTransport } from '../../relay/fakeTransport';
import { FleetProvider } from '../../state/FleetContext';
import { setAppVoiceSettings, VoiceSettings, VOICE_SETTINGS_KEY } from '../../voice/settings';
import { SettingsPageScreen } from '../SettingsScreen';

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: { getItem: async () => null, setItem: async () => undefined },
}));

const mockRecognizer = { present: true, available: true, onDevice: true };
jest.mock('../../voice/native', () => ({
  loadRecognizer: () =>
    mockRecognizer.present
      ? { isRecognitionAvailable: () => mockRecognizer.available, supportsOnDeviceRecognition: () => mockRecognizer.onDevice }
      : null,
}));

const SWITCH = 'Use the network recognizer when on-device isn’t available';

let storage: MemoryStorage;
beforeEach(() => {
  Object.assign(mockRecognizer, { present: true, available: true, onDevice: true });
  storage = new MemoryStorage();
  setAppVoiceSettings(new VoiceSettings(storage));
});
afterEach(() => setAppVoiceSettings(null));

async function general() {
  const store = await MachineStore.load(new MemoryStorage());
  await render(
    <FleetProvider fleet={new Fleet({ store, transport: new FakeTransport() })}>
      <SettingsPageScreen page="general" demo={false} />
    </FleetProvider>,
  );
}

describe('Settings › General › Voice', () => {
  it('has the network fallback switch, off by default, and saves a change', async () => {
    await general();
    expect(screen.getByText('Voice')).toBeTruthy();
    const toggle = screen.getByLabelText(SWITCH);
    expect(toggle.props.accessibilityState).toMatchObject({ checked: false });
    await act(async () => {
      fireEvent.press(toggle);
    });
    expect(screen.getByLabelText(SWITCH).props.accessibilityState).toMatchObject({ checked: true });
    expect(JSON.parse((await storage.getItem(VOICE_SETTINGS_KEY))!)).toEqual({ networkFallback: true });
  });

  it('says on-device recognition is available when it is', async () => {
    await general();
    expect(screen.getByText('On-device recognition is available on this phone: your voice stays on it.')).toBeTruthy();
  });

  it('explains when on-device recognition isn’t available on this phone', async () => {
    mockRecognizer.onDevice = false;
    await general();
    expect(screen.getByText('On-device recognition isn’t available on this phone. Dictation works only if you allow the network recognizer.')).toBeTruthy();
  });

  it('says when the phone has no speech recognizer', async () => {
    mockRecognizer.present = false;
    await general();
    expect(screen.getByText('This phone has no speech recognizer, so the composer shows no mic.')).toBeTruthy();
  });
});

describe('VoiceSettings', () => {
  it('reads a saved choice back, and anything broken as off', async () => {
    const saved = new MemoryStorage();
    await saved.setItem(VOICE_SETTINGS_KEY, JSON.stringify({ networkFallback: true }));
    const settings = new VoiceSettings(saved);
    await settings.load();
    expect(settings.get().networkFallback).toBe(true);
    await saved.setItem(VOICE_SETTINGS_KEY, '{nope');
    const broken = new VoiceSettings(saved);
    await broken.load();
    expect(broken.get().networkFallback).toBe(false);
  });
});
