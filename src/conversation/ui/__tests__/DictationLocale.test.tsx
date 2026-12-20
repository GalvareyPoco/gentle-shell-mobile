import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Alert, Platform } from 'react-native';

import { resetLanguageForTest, setLanguageForTest } from '../../../i18n/store';
import { MemoryStorage } from '../../../machines/store';
import { setAppVoiceSettings, VoiceSettings } from '../../../voice/settings';
import { Composer } from '../Composer';

jest.mock('expo-image-picker', () => ({ launchImageLibraryAsync: jest.fn() }));
jest.mock('expo-file-system', () => ({ File: class {} }));
jest.mock('expo-image-manipulator', () => ({ SaveFormat: {}, ImageManipulator: {} }));

type Listener = (event: unknown) => void;
const GRANTED = { granted: true, canAskAgain: true, status: 'granted', expires: 'never' };
interface Locales {
  locales: string[];
  installedLocales: string[];
}

const mockRecognizer = {
  onDevice: true,
  /** Locales by service: '' is the on-device one, a package name the network one. null: the API is missing. */
  locales: null as Record<string, Locales> | null,
  localeAsks: [] as Record<string, unknown>[],
  defaultService: 'com.google.android.tts',
  /** Android only: the model download. */
  canDownload: true,
  downloads: [] as string[],
  downloadStatus: 'download_scheduled',
  starts: [] as Record<string, unknown>[],
  stops: 0,
  aborts: 0,
  listeners: new Map<string, Set<Listener>>(),
  reset() {
    Object.assign(this, { onDevice: true, locales: null, localeAsks: [], defaultService: 'com.google.android.tts', canDownload: true, downloads: [], downloadStatus: 'download_scheduled', starts: [], stops: 0, aborts: 0 });
    this.listeners.clear();
  },
  module() {
    const self = this;
    const module: Record<string, unknown> = {
      isRecognitionAvailable: () => true,
      supportsOnDeviceRecognition: () => self.onDevice,
      getPermissionsAsync: async () => GRANTED,
      getMicrophonePermissionsAsync: async () => GRANTED,
      requestPermissionsAsync: async () => GRANTED,
      requestMicrophonePermissionsAsync: async () => GRANTED,
      start: (options: Record<string, unknown>) => void self.starts.push(options),
      stop: () => void self.stops++,
      abort: () => void self.aborts++,
      addListener(name: string, listener: Listener) {
        const set = self.listeners.get(name) ?? new Set<Listener>();
        set.add(listener);
        self.listeners.set(name, set);
        return { remove: () => void set.delete(listener) };
      },
      getDefaultRecognitionService: () => ({ packageName: self.defaultService }),
    };
    if (self.locales) {
      module.getSupportedLocales = async (options: { androidRecognitionServicePackage?: string }) => {
        self.localeAsks.push(options);
        const found = self.locales?.[options.androidRecognitionServicePackage ?? ''];
        if (!found) throw new Error('package_not_found');
        return found;
      };
    }
    if (self.canDownload) {
      module.androidTriggerOfflineModelDownload = async ({ locale }: { locale: string }) => {
        self.downloads.push(locale);
        return { status: self.downloadStatus, message: '' };
      };
    }
    return module;
  },
};
jest.mock('../../../voice/native', () => ({ loadRecognizer: () => mockRecognizer.module() }));

const emit = (name: string, payload: unknown = null) =>
  act(async () => {
    for (const l of [...(mockRecognizer.listeners.get(name) ?? [])]) l(payload);
  });

let settings: VoiceSettings;
/** Settings › General › Voice › Dictation language for the next mount (Spanish unless a test says otherwise). */
let dictating = 'es';
let intl: jest.SpyInstance;
/** The phone's locale as Intl reports it. */
function phone(locale: string) {
  intl?.mockRestore();
  intl = jest.spyOn(Intl, 'DateTimeFormat').mockImplementation(() => ({ resolvedOptions: () => ({ locale }) }) as unknown as Intl.DateTimeFormat);
}
const OS = Platform.OS;
function os(name: typeof Platform.OS) {
  Platform.OS = name;
}
beforeEach(() => {
  mockRecognizer.reset();
  dictating = 'es';
  settings = new VoiceSettings(new MemoryStorage());
  setAppVoiceSettings(settings);
  // The interface in English, dictation in Spanish, on a phone in Paraguay.
  setLanguageForTest('en');
  phone('es-PY');
});
afterEach(() => {
  Platform.OS = OS;
  intl?.mockRestore();
  setAppVoiceSettings(null);
  resetLanguageForTest();
});

const MIC = 'Voice dictation';
async function mount() {
  await settings.setLanguage(dictating);
  await render(<Composer disabled={false} working={false} waits={false} onSend={async () => undefined} onStop={async () => undefined} />);
}
async function tapMic() {
  await act(async () => {
    fireEvent.press(screen.getByLabelText(MIC));
  });
}

describe('the locale the recognizer takes', () => {
  it('es-PY with es-US installed: starts on-device in es-US, asking the system once per session', async () => {
    mockRecognizer.locales = { '': { locales: ['en-US', 'es-ES', 'es-US'], installedLocales: ['en-US', 'es-US'] } };
    await mount();
    await tapMic();
    expect(mockRecognizer.starts).toEqual([expect.objectContaining({ lang: 'es-US', requiresOnDeviceRecognition: true })]);
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Cancel dictation'));
    });
    await tapMic();
    expect(mockRecognizer.starts).toHaveLength(2);
    expect(mockRecognizer.starts[1]).toMatchObject({ lang: 'es-US' });
    expect(mockRecognizer.localeAsks).toEqual([{}]);
  });

  it('the API missing: starts in the app’s tag, as before', async () => {
    await mount();
    await tapMic();
    expect(mockRecognizer.starts).toEqual([expect.objectContaining({ lang: 'es-PY', requiresOnDeviceRecognition: true })]);
  });

  it('the API failing: starts in the app’s tag, as before', async () => {
    mockRecognizer.locales = {};
    await mount();
    await tapMic();
    expect(mockRecognizer.starts).toEqual([expect.objectContaining({ lang: 'es-PY' })]);
  });

  it('the network recognizer: the best locale of the system’s default service (Android)', async () => {
    os('android');
    mockRecognizer.onDevice = false;
    mockRecognizer.locales = { 'com.google.android.tts': { locales: ['es-ES', 'es-US', 'en-US'], installedLocales: [] } };
    await settings.setNetworkFallback(true);
    await mount();
    await tapMic();
    expect(mockRecognizer.localeAsks).toEqual([{ androidRecognitionServicePackage: 'com.google.android.tts' }]);
    expect(mockRecognizer.starts).toEqual([expect.objectContaining({ lang: 'es-US', requiresOnDeviceRecognition: false })]);
  });
});

describe('a Spanish model the phone can download (Android)', () => {
  const MISSING = 'The es-US voice model isn’t on this phone yet. Download it to dictate without the network: the phone’s speech service fetches it (it may wait for Wi-Fi).';

  it('says so and offers the download; nothing downloads before the tap', async () => {
    mockRecognizer.locales = { '': { locales: ['es-ES', 'es-US'], installedLocales: [] } };
    await mount();
    await tapMic();
    expect(mockRecognizer.starts).toEqual([]);
    expect(screen.getByText(MISSING)).toBeTruthy();
    expect(mockRecognizer.downloads).toEqual([]);
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Download es-US'));
    });
    expect(mockRecognizer.downloads).toEqual(['es-US']);
    expect(screen.getByText('The es-US voice model will download soon (it may wait for Wi-Fi). Tap the mic once it’s done.')).toBeTruthy();
  });

  it('asks the system again after a download, so the next tap uses the new model', async () => {
    mockRecognizer.locales = { '': { locales: ['es-ES', 'es-US'], installedLocales: [] } };
    mockRecognizer.downloadStatus = 'download_success';
    await mount();
    await tapMic();
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Download es-US'));
    });
    expect(screen.getByText('The es-US voice model is ready. Tap the mic to dictate.')).toBeTruthy();
    mockRecognizer.locales = { '': { locales: ['es-ES', 'es-US'], installedLocales: ['es-US'] } };
    await tapMic();
    expect(mockRecognizer.starts).toEqual([expect.objectContaining({ lang: 'es-US', requiresOnDeviceRecognition: true })]);
  });

  it('with the network allowed, dictates on the network recognizer instead of stopping', async () => {
    mockRecognizer.locales = { '': { locales: ['es-US'], installedLocales: [] }, 'com.google.android.tts': { locales: ['es-US'], installedLocales: [] } };
    await settings.setNetworkFallback(true);
    await mount();
    await tapMic();
    expect(mockRecognizer.starts).toEqual([expect.objectContaining({ lang: 'es-US', requiresOnDeviceRecognition: false })]);
  });
});

/** The library's start refusing on-device recognition for its locale: an error, then its end. */
const refuseOnDevice = () =>
  act(async () => {
    for (const l of [...(mockRecognizer.listeners.get('error') ?? [])]) l({ error: 'not-allowed', message: 'On-device recognition is unavailable for this locale' });
    for (const l of [...(mockRecognizer.listeners.get('end') ?? [])]) l(null);
  });

describe('no on-device Spanish at all (iPad)', () => {
  const DOWNLOAD = 'On-device dictation in es-PY isn’t available on this device yet. Download that dictation language in Settings › General › Keyboard, then tap the mic again.';
  const NO_SPEECH = 'No speech was heard in the recording.';
  // iOS reports every supported locale as installed.
  const IOS_SPANISH = { locales: ['en-US', 'es-ES', 'es-MX'], installedLocales: ['en-US', 'es-ES', 'es-MX'] };

  it('tries each Spanish region on-device, then says to download the dictation language, offering the network recognizer only after a confirm', async () => {
    os('ios');
    mockRecognizer.canDownload = false;
    mockRecognizer.locales = { '': IOS_SPANISH };
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    try {
      await mount();
      await tapMic();
      expect(mockRecognizer.starts).toEqual([expect.objectContaining({ lang: 'es-ES', requiresOnDeviceRecognition: true })]);
      await refuseOnDevice();
      expect(mockRecognizer.starts).toHaveLength(2);
      expect(mockRecognizer.starts[1]).toMatchObject({ lang: 'es-MX', requiresOnDeviceRecognition: true });
      await refuseOnDevice();
      expect(mockRecognizer.starts).toHaveLength(2);
      expect(screen.getByText(DOWNLOAD)).toBeTruthy();
      expect(screen.queryByText(NO_SPEECH)).toBeNull();
      await act(async () => {
        fireEvent.press(screen.getByLabelText('Use the network recognizer'));
      });
      expect(alert).toHaveBeenCalledTimes(1);
      expect(settings.get().networkFallback).toBe(false);
      const buttons = alert.mock.calls[0]![2]!;
      await act(async () => {
        buttons.find((b) => b.style !== 'cancel')!.onPress!();
      });
      expect(settings.get().networkFallback).toBe(true);
      expect(screen.queryByText(DOWNLOAD)).toBeNull();
    } finally {
      alert.mockRestore();
    }
  });

  it('the device’s own locale without on-device recognition still tries the dictation language on-device, and never the network', async () => {
    os('ios');
    mockRecognizer.canDownload = false;
    // iOS answers supportsOnDeviceRecognition() for the device's default locale, not for the dictation language.
    mockRecognizer.onDevice = false;
    mockRecognizer.locales = { '': IOS_SPANISH };
    await mount();
    await tapMic();
    expect(mockRecognizer.starts).toEqual([expect.objectContaining({ lang: 'es-ES', requiresOnDeviceRecognition: true })]);
    await refuseOnDevice();
    await refuseOnDevice();
    expect(mockRecognizer.starts.every((s) => s.requiresOnDeviceRecognition === true)).toBe(true);
    expect(screen.getByText(DOWNLOAD)).toBeTruthy();
    expect(screen.queryByText(NO_SPEECH)).toBeNull();
    expect(screen.queryByText('On-device recognition isn’t available on this phone. To dictate anyway, allow the network recognizer in Settings › General › Voice.')).toBeNull();
  });

  it('Android, as before: the same refusals end in the language notice', async () => {
    os('android');
    mockRecognizer.canDownload = false;
    mockRecognizer.locales = { '': IOS_SPANISH };
    await mount();
    await tapMic();
    await refuseOnDevice();
    await refuseOnDevice();
    expect(mockRecognizer.starts).toEqual([expect.objectContaining({ lang: 'es-ES', requiresOnDeviceRecognition: true }), expect.objectContaining({ lang: 'es-MX', requiresOnDeviceRecognition: true })]);
    expect(screen.getByText('On-device recognition isn’t available for es-PY on this phone. To dictate anyway, allow the network recognizer (Settings › General › Voice).')).toBeTruthy();
    expect(screen.queryByText(DOWNLOAD)).toBeNull();
  });
});

describe('speech heard but no words back (Android’s empty final result)', () => {
  it('names the language instead of saying nothing was heard', async () => {
    mockRecognizer.locales = { '': { locales: ['es-US'], installedLocales: ['es-US'] } };
    await mount();
    await tapMic();
    await emit('speechstart');
    await emit('speechend');
    await emit('nomatch');
    await emit('end');
    expect(screen.queryByText('No speech was heard in the recording.')).toBeNull();
    expect(screen.getByText('The recognizer heard you but returned no words in es-US. Try again, or choose another dictation language in Settings › General › Voice.')).toBeTruthy();
  });

  it('offers the model download when the phone could not say it is installed', async () => {
    mockRecognizer.locales = {};
    await mount();
    await tapMic();
    await emit('speechstart');
    await emit('nomatch');
    await emit('end');
    expect(screen.getByText('The recognizer heard you but returned no words in es-PY. Its es-PY voice model may be missing: download it, or choose another dictation language in Settings › General › Voice.')).toBeTruthy();
    expect(mockRecognizer.downloads).toEqual([]);
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Download es-PY'));
    });
    expect(mockRecognizer.downloads).toEqual(['es-PY']);
  });

  it('without speech it is still "no speech"', async () => {
    await mount();
    await tapMic();
    await emit('nomatch');
    await emit('end');
    expect(screen.getByText('No speech was heard in the recording.')).toBeTruthy();
  });
});

describe('the dictation language (Settings › General › Voice)', () => {
  it('English while the app stays in Spanish: an English locale', async () => {
    mockRecognizer.locales = { '': { locales: ['en-GB', 'en-US', 'es-US'], installedLocales: ['en-GB', 'en-US', 'es-US'] } };
    setLanguageForTest('es');
    dictating = 'en';
    await mount();
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Dictado por voz'));
    });
    expect(mockRecognizer.starts).toEqual([expect.objectContaining({ lang: 'en-US' })]);
    expect(screen.getByLabelText('Detener y transcribir')).toBeTruthy();
    expect(screen.queryByLabelText('Stop and transcribe')).toBeNull();
  });

  it('by default it follows the app’s language', async () => {
    expect(settings.get().language).toBe('app');
    setLanguageForTest('es');
    dictating = 'app';
    mockRecognizer.locales = { '': { locales: ['en-US', 'es-US'], installedLocales: ['en-US', 'es-US'] } };
    await mount();
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Dictado por voz'));
    });
    expect(mockRecognizer.starts).toEqual([expect.objectContaining({ lang: 'es-US' })]);
  });
});
