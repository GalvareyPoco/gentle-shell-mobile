import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { AppState, Linking, Platform } from 'react-native';

import type { NativeKeyEvent } from '../../../../modules/gentle-keys';
import { resetLanguageForTest, setLanguageForTest } from '../../../i18n/store';
import { MemoryStorage } from '../../../machines/store';
import { setAppVoiceSettings, VoiceSettings } from '../../../voice/settings';
import { requestDictationToggle } from '../../../voice/shortcut';
import { Composer } from '../Composer';
import { fakeTimeHere } from '../../../testing/fakeTimeHere';

jest.mock('expo-image-picker', () => ({ launchImageLibraryAsync: jest.fn() }));
jest.mock('expo-file-system', () => ({ File: class {} }));
jest.mock('expo-image-manipulator', () => ({ SaveFormat: {}, ImageManipulator: {} }));

type Listener = (event: unknown) => void;
interface Permission {
  granted: boolean;
  canAskAgain: boolean;
  status: string;
  expires: 'never';
}
const GRANTED: Permission = { granted: true, canAskAgain: true, status: 'granted', expires: 'never' };
const DENIED: Permission = { granted: false, canAskAgain: false, status: 'denied', expires: 'never' };

/** The native recognizer as JS sees it. */
const mockRecognizer = {
  present: true,
  available: true,
  onDevice: true,
  permission: GRANTED as Permission,
  /** What the system reports before any request (not asked yet, by default). */
  current: { granted: false, canAskAgain: true, status: 'undetermined', expires: 'never' } as Permission,
  /** A request that never answers (seen on Android when the permission is already granted). */
  hangs: false,
  starts: [] as Record<string, unknown>[],
  stops: 0,
  aborts: 0,
  asked: [] as string[],
  listeners: new Map<string, Set<Listener>>(),
  isRecognitionAvailable() {
    return this.available;
  },
  supportsOnDeviceRecognition() {
    return this.onDevice;
  },
  async getPermissionsAsync() {
    return this.current;
  },
  async getMicrophonePermissionsAsync() {
    return this.current;
  },
  requestPermissionsAsync() {
    this.asked.push('speech+microphone');
    return this.hangs ? new Promise<Permission>(() => undefined) : Promise.resolve(this.permission);
  },
  requestMicrophonePermissionsAsync() {
    this.asked.push('microphone');
    return this.hangs ? new Promise<Permission>(() => undefined) : Promise.resolve(this.permission);
  },
  start(options: Record<string, unknown>) {
    this.starts.push(options);
  },
  stop() {
    this.stops++;
  },
  abort() {
    this.aborts++;
  },
  addListener(name: string, listener: Listener) {
    const set = this.listeners.get(name) ?? new Set<Listener>();
    set.add(listener);
    this.listeners.set(name, set);
    return { remove: () => void set.delete(listener) };
  },
  reset() {
    Object.assign(this, { present: true, available: true, onDevice: true, permission: GRANTED, current: { granted: false, canAskAgain: true, status: 'undetermined', expires: 'never' }, hangs: false, starts: [], stops: 0, aborts: 0, asked: [] });
    this.listeners.clear();
  },
};
jest.mock('../../../voice/native', () => ({ loadRecognizer: () => (mockRecognizer.present ? mockRecognizer : null) }));

/** The keys module (hardware Esc). */
const mockKeys = {
  listeners: new Set<(e: NativeKeyEvent) => void>(),
  palette: [] as boolean[],
  addListener(_: 'onKey', listener: (e: NativeKeyEvent) => void) {
    this.listeners.add(listener);
    return { remove: () => void this.listeners.delete(listener) };
  },
  async setPaletteKeys(on: boolean) {
    this.palette.push(on);
  },
};
jest.mock('../../../../modules/gentle-keys', () => ({ loadKeysModule: () => mockKeys }));

/** The recognizer sends an event. */
const emit = (name: string, payload: unknown = null) =>
  act(async () => {
    for (const l of [...(mockRecognizer.listeners.get(name) ?? [])]) l(payload);
  });
const result = (transcript: string, isFinal: boolean) => emit('result', { isFinal, results: [{ transcript, confidence: 0.9, segments: [] }] });

let settings: VoiceSettings;
beforeEach(() => {
  mockRecognizer.reset();
  settings = new VoiceSettings(new MemoryStorage());
  setAppVoiceSettings(settings);
});
afterEach(() => {
  setAppVoiceSettings(null);
  resetLanguageForTest();
});

const MIC = 'Voice dictation';
const STOP = 'Stop and transcribe';
const input = () => screen.getByLabelText('Message to the agent');

async function mount(initialText = '', onSend = jest.fn(async () => undefined)) {
  await render(<Composer disabled={false} working={false} waits={false} onSend={onSend} onStop={async () => undefined} initialText={initialText} />);
  return { onSend };
}

async function placeCursor(at: number) {
  await fireEvent(input(), 'selectionChange', { nativeEvent: { selection: { start: at, end: at } } });
}

async function tapMic() {
  await act(async () => {
    fireEvent.press(screen.getByLabelText(MIC));
  });
}

describe('the mic button', () => {
  it('shows when the phone has a recognizer, and asks nothing before it is tapped', async () => {
    await mount();
    expect(screen.getByLabelText(MIC)).toBeTruthy();
    expect(mockRecognizer.asked).toEqual([]);
    expect(mockRecognizer.starts).toEqual([]);
  });

  it('is not there when the phone has no recognizer', async () => {
    mockRecognizer.available = false;
    await mount();
    expect(screen.queryByLabelText(MIC)).toBeNull();
  });

  it('is not there when this build has no recognizer module', async () => {
    mockRecognizer.present = false;
    await mount();
    expect(screen.queryByLabelText(MIC)).toBeNull();
  });
});

describe('dictating', () => {
  it('starts on a tap, on-device, in the app’s language, with live partials', async () => {
    await mount();
    await tapMic();
    expect(mockRecognizer.asked).toEqual(['microphone']);
    expect(mockRecognizer.starts).toEqual([expect.objectContaining({ lang: 'en-US', interimResults: true, requiresOnDeviceRecognition: true })]);
    expect(screen.getByLabelText(STOP)).toBeTruthy();
    expect(screen.getByText('Listening…')).toBeTruthy();
  });

  it('shows the partial in place at the cursor and puts the final text there, never sending it', async () => {
    const { onSend } = await mount('Hello world');
    await placeCursor(5);
    await tapMic();
    await result('big', false);
    expect(input().props.value).toBe('Hello big world');
    await result('big blue', false);
    expect(input().props.value).toBe('Hello big blue world');
    // Tap again: stop, and the recognizer's final text replaces the partial.
    await act(async () => {
      fireEvent.press(screen.getByLabelText(STOP));
    });
    expect(mockRecognizer.stops).toBe(1);
    await result('big blue sky', true);
    await emit('end');
    expect(input().props.value).toBe('Hello big blue sky world');
    expect(onSend).not.toHaveBeenCalled();
    expect(screen.getByLabelText(MIC)).toBeTruthy();
    expect(screen.queryByText('Listening…')).toBeNull();
  });

  it('keeps every finished phrase of a long dictation', async () => {
    await mount();
    await tapMic();
    await result('one', true);
    await result('two', false);
    expect(input().props.value).toBe('one two');
    await result('two', true);
    await emit('end');
    expect(input().props.value).toBe('one two');
  });

  it('cancels with the cancel control: the partial goes, the draft stays', async () => {
    await mount('Hello world');
    await placeCursor(5);
    await tapMic();
    await result('big', false);
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Cancel dictation'));
    });
    expect(mockRecognizer.aborts).toBe(1);
    expect(input().props.value).toBe('Hello world');
    // A late result is not written.
    await result('late', true);
    await emit('end');
    expect(input().props.value).toBe('Hello world');
    expect(screen.getByLabelText(MIC)).toBeTruthy();
  });

  it('cancels with Esc in the field', async () => {
    await mount('Hi');
    await placeCursor(2);
    await tapMic();
    await result('there', false);
    await act(async () => {
      fireEvent(input(), 'keyPress', { nativeEvent: { key: 'Escape' } });
    });
    expect(mockRecognizer.aborts).toBe(1);
    expect(input().props.value).toBe('Hi');
  });

  it('cancels with a hardware Esc, which the keys module catches only while listening', async () => {
    await mount('Hi');
    await placeCursor(2);
    expect(mockKeys.palette[mockKeys.palette.length - 1] ?? false).toBe(false);
    await tapMic();
    expect(mockKeys.palette[mockKeys.palette.length - 1]).toBe(true);
    await result('there', false);
    await act(async () => {
      for (const l of [...mockKeys.listeners]) l({ key: 'Escape', code: 'Escape', meta: false, ctrl: false, alt: false, shift: false, repeat: false });
    });
    expect(mockRecognizer.aborts).toBe(1);
    expect(input().props.value).toBe('Hi');
    expect(mockKeys.palette[mockKeys.palette.length - 1]).toBe(false);
  });

  it('says nothing was heard when the recognizer ends without text', async () => {
    await mount('Hi');
    await tapMic();
    await emit('error', { error: 'no-speech', message: 'No speech' });
    await emit('end');
    expect(input().props.value).toBe('Hi');
    expect(screen.getByText('No speech was heard in the recording.')).toBeTruthy();
  });

  it('sends only when the person taps send, with what they see', async () => {
    const { onSend } = await mount();
    await tapMic();
    await result('hello', false);
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Send'));
    });
    expect(mockRecognizer.aborts).toBe(1);
    expect(onSend).toHaveBeenCalledWith('hello', []);
  });
});

describe('the language', () => {
  it('follows the app’s Spanish, in the phone’s region when the phone speaks Spanish', async () => {
    setLanguageForTest('es');
    const intl = jest.spyOn(Intl, 'DateTimeFormat').mockImplementation(() => ({ resolvedOptions: () => ({ locale: 'es-AR' }) }) as unknown as Intl.DateTimeFormat);
    try {
      await mount();
      await act(async () => {
        fireEvent.press(screen.getByLabelText('Dictado por voz'));
      });
      expect(mockRecognizer.starts[0]).toMatchObject({ lang: 'es-AR' });
    } finally {
      intl.mockRestore();
    }
  });
});

describe('permission', () => {
  it('denied: nothing starts, the composer says so and opens the phone’s settings', async () => {
    mockRecognizer.permission = DENIED;
    const openSettings = jest.spyOn(Linking, 'openSettings').mockResolvedValue(undefined);
    await mount('Hi');
    await tapMic();
    expect(mockRecognizer.starts).toEqual([]);
    expect(screen.getByText('Gentle Shell can’t use the microphone. Allow it in the phone’s settings to dictate.')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Open settings'));
    expect(openSettings).toHaveBeenCalledTimes(1);
    expect(input().props.value).toBe('Hi');
    openSettings.mockRestore();
  });
});

// The phone-wide on-device answer gates dictation only on Android (iOS answers for its default locale).
describe('on-device recognition (Android)', () => {
  const OS = Platform.OS;
  beforeEach(() => {
    Platform.OS = 'android';
  });
  afterEach(() => {
    Platform.OS = OS;
  });
  const UNAVAILABLE = 'On-device recognition isn’t available on this phone. To dictate anyway, allow the network recognizer in Settings › General › Voice.';

  it('not supported and the network not allowed: explains, asks nothing and starts nothing', async () => {
    mockRecognizer.onDevice = false;
    await mount();
    await tapMic();
    expect(mockRecognizer.asked).toEqual([]);
    expect(mockRecognizer.starts).toEqual([]);
    expect(screen.getByText(UNAVAILABLE)).toBeTruthy();
  });

  it('not supported and the network allowed: the system service, with its permissions', async () => {
    mockRecognizer.onDevice = false;
    await settings.setNetworkFallback(true);
    await mount();
    await tapMic();
    expect(mockRecognizer.asked).toEqual(['speech+microphone']);
    expect(mockRecognizer.starts).toEqual([expect.objectContaining({ requiresOnDeviceRecognition: false })]);
  });

  it('supported but not for this language, the network not allowed: explains and stops', async () => {
    await mount();
    await tapMic();
    await emit('error', { error: 'language-not-supported', message: '' });
    expect(mockRecognizer.starts).toHaveLength(1);
    expect(screen.getByText('On-device recognition isn’t available for this language on this phone. To dictate anyway, allow the network recognizer in Settings › General › Voice.')).toBeTruthy();
    expect(screen.getByLabelText(MIC)).toBeTruthy();
  });

  it('supported but not for this language, the network allowed: starts again on the system service', async () => {
    await settings.setNetworkFallback(true);
    await mount();
    await tapMic();
    await emit('error', { error: 'language-not-supported', message: '' });
    expect(mockRecognizer.starts).toEqual([expect.objectContaining({ requiresOnDeviceRecognition: true }), expect.objectContaining({ requiresOnDeviceRecognition: false })]);
    expect(mockRecognizer.asked).toEqual(['microphone', 'speech+microphone']);
    expect(screen.getByLabelText(STOP)).toBeTruthy();
  });
});

// Ctrl+Shift+Space (⌃⇧Space on an iPad), the desktop's `session::ToggleVoice`.
describe('the dictation shortcut', () => {
  const props = { working: false, waits: false, onSend: async () => undefined, onStop: async () => undefined };
  const shortcut = () =>
    act(async () => {
      requestDictationToggle();
    });

  it('starts and stops dictation in the shown composer, like its mic, and never sends', async () => {
    const onSend = jest.fn(async () => undefined);
    await render(<Composer {...props} disabled={false} onSend={onSend} initialText="Hi" />);
    await placeCursor(2);
    await shortcut();
    expect(mockRecognizer.starts).toHaveLength(1);
    expect(screen.getByLabelText(STOP)).toBeTruthy();
    await result('there', false);
    await shortcut();
    expect(mockRecognizer.stops).toBe(1);
    await result('there', true);
    await emit('end');
    expect(input().props.value).toBe('Hi there');
    expect(onSend).not.toHaveBeenCalled();
  });

  it('only the shown composer reacts: a hidden one does not', async () => {
    await render(
      <>
        <Composer {...props} disabled={false} shown={false} initialText="hidden" />
        <Composer {...props} disabled={false} initialText="shown" />
      </>,
    );
    const [hidden, shown] = screen.getAllByLabelText('Message to the agent');
    await fireEvent(shown, 'selectionChange', { nativeEvent: { selection: { start: 5, end: 5 } } });
    await shortcut();
    expect(mockRecognizer.starts).toHaveLength(1);
    await result('one', true);
    await emit('end');
    expect(shown.props.value).toBe('shown one');
    expect(hidden.props.value).toBe('hidden');
  });

  it('a hidden composer alone does nothing; shown again, it reacts', async () => {
    const view = await render(<Composer {...props} disabled={false} shown={false} />);
    await shortcut();
    expect(mockRecognizer.starts).toEqual([]);
    expect(mockRecognizer.asked).toEqual([]);
    await view.rerender(<Composer {...props} disabled={false} shown />);
    await shortcut();
    expect(mockRecognizer.starts).toHaveLength(1);
  });

  it('a disabled composer (offline, session over) does not start, as its mic does not', async () => {
    await render(<Composer {...props} disabled />);
    await shortcut();
    expect(mockRecognizer.starts).toEqual([]);
  });

  it('says whether a composer took it', async () => {
    expect(requestDictationToggle()).toBe(false);
    const view = await render(<Composer {...props} disabled={false} />);
    let took = false;
    await act(async () => {
      took = requestDictationToggle();
    });
    expect(took).toBe(true);
    await view.unmount();
    expect(requestDictationToggle()).toBe(false);
  });
});

describe('the microphone stays only while dictating', () => {
  it('keeps no recording: start never asks the recognizer to save audio', async () => {
    await mount();
    await tapMic();
    expect(mockRecognizer.starts[0]).not.toHaveProperty('recordingOptions');
  });

  it('stops when the composer goes away', async () => {
    const { unmount } = await render(<Composer disabled={false} working={false} waits={false} onSend={async () => undefined} onStop={async () => undefined} />);
    await tapMic();
    await act(async () => unmount());
    expect(mockRecognizer.stops + mockRecognizer.aborts).toBeGreaterThan(0);
  });

  it('stops when the app goes to the background', async () => {
    const listeners: ((state: string) => void)[] = [];
    const spy = jest.spyOn(AppState, 'addEventListener').mockImplementation(((_: string, fn: (state: string) => void) => {
      listeners.push(fn);
      return { remove: () => undefined };
    }) as unknown as typeof AppState.addEventListener);
    try {
      await mount();
      await tapMic();
      expect(mockRecognizer.stops + mockRecognizer.aborts).toBe(0);
      await act(async () => listeners.forEach((fn) => fn('inactive')));
      expect(mockRecognizer.stops + mockRecognizer.aborts).toBe(0);
      await act(async () => listeners.forEach((fn) => fn('background')));
      expect(mockRecognizer.stops + mockRecognizer.aborts).toBeGreaterThan(0);
    } finally {
      spy.mockRestore();
    }
  });
});

describe('a permission already granted', () => {
  it('starts at once without asking again, even when the system’s request would never answer', async () => {
    mockRecognizer.current = GRANTED;
    mockRecognizer.hangs = true;
    await mount();
    await tapMic();
    expect(mockRecognizer.asked).toEqual([]);
    expect(mockRecognizer.starts).toHaveLength(1);
    expect(screen.getByText('Listening…')).toBeTruthy();
  });
});

describe('a system that never answers', () => {
  // The give-up timer is src/voice's own: Jest's timers move it.
  fakeTimeHere();

  it('gives up on a permission request after a while and says so, starting nothing', async () => {
    mockRecognizer.hangs = true;
    await mount();
    await tapMic();
    await act(async () => {
      await jest.advanceTimersByTimeAsync(10_000);
    });
    expect(mockRecognizer.starts).toEqual([]);
    expect(screen.getByText('Dictation stopped unexpectedly.')).toBeTruthy();
    expect(screen.queryByText('Listening…')).toBeNull();
  });
});
