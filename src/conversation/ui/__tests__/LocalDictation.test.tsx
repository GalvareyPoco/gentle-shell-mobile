import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { AppState } from 'react-native';

import { MemoryStorage } from '../../../machines/store';
import { setAppLocalVoice } from '../../../voice/local/app';
import { fakeVoice, type FakeVoice } from '../../../voice/local/testing/voice';
import { setAppVoiceSettings, VoiceSettings } from '../../../voice/settings';
import { requestDictationToggle } from '../../../voice/shortcut';
import { Composer } from '../Composer';

jest.mock('expo-image-picker', () => ({ launchImageLibraryAsync: jest.fn() }));
jest.mock('expo-file-system', () => ({ File: class {} }));
jest.mock('expo-image-manipulator', () => ({ SaveFormat: {}, ImageManipulator: {} }));

const mockRecognizer = {
  available: true,
  granted: true,
  asked: [] as string[],
  starts: 0,
  isRecognitionAvailable: () => mockRecognizer.available,
  supportsOnDeviceRecognition: () => true,
  getPermissionsAsync: async () => ({ granted: mockRecognizer.granted }),
  getMicrophonePermissionsAsync: async () => ({ granted: mockRecognizer.granted }),
  requestPermissionsAsync: async () => ({ granted: false }),
  requestMicrophonePermissionsAsync: async () => (mockRecognizer.asked.push('microphone'), { granted: false }),
  start: () => void mockRecognizer.starts++,
  stop: () => undefined,
  abort: () => undefined,
  addListener: () => ({ remove: () => undefined }),
};
jest.mock('../../../voice/native', () => ({ loadRecognizer: () => mockRecognizer }));

const BASE = 'whisper-base';
const MIC = 'Voice dictation';
const input = () => screen.getByLabelText('Message to the agent');
const press = (label: string) =>
  act(async () => {
    fireEvent.press(screen.getByLabelText(label));
  });

let fake: FakeVoice;
beforeEach(() => {
  jest.useFakeTimers();
  Object.assign(mockRecognizer, { available: true, granted: true, asked: [], starts: 0 });
  setAppVoiceSettings(new VoiceSettings(new MemoryStorage()));
});
afterEach(() => {
  setAppLocalVoice(undefined);
  setAppVoiceSettings(null);
  jest.useRealTimers();
});

async function mount({ installed = [BASE], selected = BASE as string | null, text = 'Hello world' } = {}) {
  fake = fakeVoice({ installed });
  if (selected) await fake.voice.store.select(selected);
  setAppLocalVoice(fake.voice);
  const onSend = jest.fn(async () => undefined);
  const view = await render(<Composer disabled={false} working={false} waits={false} onSend={onSend} onStop={async () => undefined} initialText={text} />);
  await fireEvent(input(), 'selectionChange', { nativeEvent: { selection: { start: 5, end: 5 } } });
  return { onSend, view };
}

async function transcribing(options?: Parameters<typeof mount>[0]) {
  const mounted = await mount(options);
  await press(MIC);
  expect(screen.getByText('Listening…')).toBeTruthy();
  await press('Stop and transcribe');
  return mounted;
}

const answer = (text: string) =>
  act(async () => {
    fake.speech.answer(text);
  });

it('records, says it is transcribing and writes at the cursor, never sending', async () => {
  const { onSend } = await transcribing();
  expect(mockRecognizer.starts).toBe(0);
  expect(screen.getByText('Transcribing…')).toBeTruthy();
  expect(screen.queryByText('Listening…')).toBeNull();
  expect(screen.getByLabelText(MIC).props.accessibilityState).toMatchObject({ disabled: true, busy: true });
  expect(input().props.value).toBe('Hello world');
  await answer(' big');
  expect(input().props.value).toBe('Hello big world');
  expect(screen.queryByText('Transcribing…')).toBeNull();
  expect(onSend).not.toHaveBeenCalled();
  expect(fake.recorder.files.size).toBe(0);
});

it.each([
  ['the cancel control', () => press('Cancel dictation')],
  ['Escape', () => act(async () => void fireEvent(input(), 'keyPress', { nativeEvent: { key: 'Escape' } }))],
])('cancels while transcribing with %s', async (_what, cancel) => {
  await transcribing();
  await cancel();
  expect(fake.speech.jobs[0]!.stops).toBe(1);
  await answer('late');
  expect(input().props.value).toBe('Hello world');
  expect(screen.queryByText('Transcribing…')).toBeNull();
  expect(fake.recorder.files.size).toBe(0);
});

it('a send while transcribing sends what is shown and drops the rest', async () => {
  const { onSend } = await transcribing();
  await press('Send');
  expect(onSend).toHaveBeenCalledWith('Hello world', []);
  expect(fake.speech.jobs[0]!.stops).toBe(1);
  await answer('late');
  expect(input().props.value).toBe('');
});

it('unmounting stops the transcription and deletes the recording', async () => {
  const { view } = await transcribing();
  await act(async () => view.unmount());
  expect(fake.speech.jobs[0]!.stops).toBe(1);
  await answer('late');
  expect(fake.recorder.files.size).toBe(0);
});

it('the background stops the recording and writes nothing, whichever hears of it first', async () => {
  const listeners: ((state: string) => void)[] = [];
  const spy = jest.spyOn(AppState, 'addEventListener').mockImplementation(((_: string, fn: (state: string) => void) => {
    listeners.push(fn);
    return { remove: () => undefined };
  }) as unknown as typeof AppState.addEventListener);
  try {
    await transcribing();
    await act(async () => listeners.forEach((fn) => fn('background')));
    await answer('late');
    expect(input().props.value).toBe('Hello world');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(fake.recorder.files.size).toBe(0);
    expect(fake.speech.log[fake.speech.log.length - 1]).toBe(`release ${BASE}`);
  } finally {
    spy.mockRestore();
  }
});

it('uses the system recognizer while no model is selected', async () => {
  await mount({ selected: null });
  await press(MIC);
  expect(mockRecognizer.starts).toBe(1);
  expect(fake.recorder.log).toEqual([]);
});

it('says when the selected model’s file is gone instead of changing engine', async () => {
  await mount();
  fake.files.disk.clear();
  await press(MIC);
  expect(screen.getByText('The selected voice model isn’t on this phone any more. Download it again or choose another in Settings › General › Voice models.')).toBeTruthy();
  expect(mockRecognizer.starts).toBe(0);
  expect(fake.recorder.log).toEqual([]);
});

it('says when the model does not load', async () => {
  await mount();
  fake.speech.loadError = new Error('bad');
  await press(MIC);
  expect(screen.getByText('The voice model couldn’t be loaded. Try again, or choose a smaller one in Settings › General › Voice models.')).toBeTruthy();
  expect(fake.recorder.capturing).toBe(false);
});

it('asks for the microphone only when it is not granted yet', async () => {
  mockRecognizer.granted = false;
  await mount();
  await press(MIC);
  expect(mockRecognizer.asked).toEqual(['microphone']);
  expect(screen.getByLabelText('Open settings')).toBeTruthy();
  expect(fake.recorder.log).toEqual([]);
});

it('without a system recognizer, shows the mic once a model is selected', async () => {
  mockRecognizer.available = false;
  await mount({ selected: null });
  expect(screen.queryByLabelText(MIC)).toBeNull();
  expect(requestDictationToggle()).toBe(false);
  await act(async () => void (await fake.voice.store.select(BASE)));
  await press(MIC);
  expect(screen.getByText('Listening…')).toBeTruthy();
});
