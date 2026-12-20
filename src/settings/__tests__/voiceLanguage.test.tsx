import { act, fireEvent, render, screen } from '@testing-library/react-native';

import { resetLanguageForTest, setLanguageForTest } from '../../i18n/store';
import { MemoryStorage } from '../../machines/store';
import { VoiceSettings, VOICE_SETTINGS_KEY } from '../../voice/settings';
import { VoiceSection } from '../VoiceSection';

const mockLocales = { value: null as { locales: string[]; installedLocales: string[] } | null };
jest.mock('../../voice/native', () => ({
  loadRecognizer: () => ({
    isRecognitionAvailable: () => true,
    supportsOnDeviceRecognition: () => true,
    ...(mockLocales.value ? { getSupportedLocales: async () => mockLocales.value } : {}),
  }),
}));

const LABEL = 'Dictation language';
let storage: MemoryStorage;
let settings: VoiceSettings;
beforeEach(() => {
  mockLocales.value = null;
  storage = new MemoryStorage();
  settings = new VoiceSettings(storage);
  setLanguageForTest('en');
});
afterEach(() => resetLanguageForTest());

async function mount() {
  await render(<VoiceSection settings={settings} />);
}

describe('the dictation language', () => {
  it('offers the app’s language (chosen by default), English and Spanish', async () => {
    await mount();
    expect(screen.getByLabelText(LABEL)).toBeTruthy();
    expect(screen.getByLabelText('Same as the app').props.accessibilityState).toMatchObject({ selected: true });
    expect(screen.getByLabelText('English').props.accessibilityState).toMatchObject({ selected: false });
    expect(screen.getByLabelText('Español')).toBeTruthy();
  });

  it('saves a choice with the voice settings', async () => {
    await mount();
    await act(async () => {
      fireEvent.press(screen.getByLabelText('English'));
    });
    expect(screen.getByLabelText('English').props.accessibilityState).toMatchObject({ selected: true });
    expect(JSON.parse((await storage.getItem(VOICE_SETTINGS_KEY))!)).toEqual({ networkFallback: false, language: 'en' });
    const again = new VoiceSettings(storage);
    await again.load();
    expect(again.get()).toEqual({ networkFallback: false, language: 'en' });
  });

  it('lists the recognizer’s installed languages, marked', async () => {
    mockLocales.value = { locales: ['en-US', 'es-US', 'fr-FR', 'de-DE'], installedLocales: ['es-US', 'fr-FR'] };
    await mount();
    expect(screen.getByLabelText('English')).toBeTruthy();
    expect(screen.getByLabelText('Español · on this phone')).toBeTruthy();
    expect(screen.getByLabelText('French · on this phone')).toBeTruthy();
    expect(screen.queryByLabelText(/German/)).toBeNull();
    await act(async () => {
      fireEvent.press(screen.getByLabelText('French · on this phone'));
    });
    expect(settings.get().language).toBe('fr');
  });

  it('a broken saved language is “Same as the app”', async () => {
    await storage.setItem(VOICE_SETTINGS_KEY, JSON.stringify({ networkFallback: true, language: 42 }));
    await settings.load();
    expect(settings.get()).toEqual({ networkFallback: true, language: 'app' });
  });
});
