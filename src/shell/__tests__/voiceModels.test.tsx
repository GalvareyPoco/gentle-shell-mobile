import { act, fireEvent, screen, within } from '@testing-library/react-native';

import { MemoryStorage } from '../../machines/store';
import { TabStore } from '../../state/tabs';
import { pump } from '../../testing/relayHarness';
import { toolsFleet } from '../../testing/toolsHost';
import { setAppLocalVoice } from '../../voice/local/app';
import { fakeVoice, type FakeVoice } from '../../testing/voice/local/voice';
import { setAppVoiceSettings, VoiceSettings } from '../../voice/settings';
import { requestDictationToggle } from '../../voice/shortcut';
import { fakeBack } from '../../testing/shell/testBack';
import { mountShell } from '../../testing/shell/testShell';
import { PHONE, restoreWindow, setWindow } from '../../testing/shell/testWindow';

jest.mock('react-native-webview', () => jest.requireActual('../../testing/webviewMock'));
jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }));

let back: ReturnType<typeof fakeBack>;
let stop: (() => void) | null = null;
let fake: FakeVoice;
beforeEach(() => {
  back = fakeBack();
  fake = fakeVoice();
  setAppLocalVoice(fake.voice);
  setAppVoiceSettings(new VoiceSettings(new MemoryStorage()));
});
afterEach(async () => {
  await act(async () => stop?.());
  await fake.voice.transcriber.shutdown();
  stop = null;
  setAppLocalVoice(undefined);
  setAppVoiceSettings(null);
  back.restore();
  await restoreWindow();
});

const PAGE = 'Voice models screen';
const composer = () => screen.getByLabelText('Message to the agent');
const tapMic = () =>
  act(async () => {
    fireEvent.press(screen.getByLabelText('Voice dictation'));
  });

async function conversation(width: number) {
  await setWindow(width);
  const env = await toolsFleet();
  stop = env.stop;
  const tabs = await TabStore.load(new MemoryStorage());
  tabs.open({ machineId: env.machineId, sessionId: 'ws-1', title: 'Fix the form', cwd: '/home/me/shop' });
  const shell = await mountShell(env.fleet, tabs);
  await pump();
  await fireEvent.changeText(composer(), 'half a thought');
  return shell;
}

describe.each([
  ['a phone', PHONE.width],
  ['a wide window', 1200],
])('the mic without a model, on %s', (_what, width) => {
  it('opens the Voice models page over the conversation; closing it goes back with the draft', async () => {
    const { screens } = await conversation(width);
    await tapMic();
    await pump();
    const page = within(screen.getByLabelText(PAGE));
    expect(page.getByText('Download a model to dictate.')).toBeTruthy();
    expect(page.queryByText(/^Back to/)).toBeNull();
    expect(fake.recorder.asked).toBe(0);
    expect(screens).toEqual([]);
    await act(async () => fireEvent.press(page.getByRole('button', { name: 'Close' })));
    expect(screen.queryByLabelText(PAGE)).toBeNull();
    expect(composer().props.value).toBe('half a thought');
  });

  it('from the shortcut, download and Back: the next tap dictates into the same draft', async () => {
    await conversation(width);
    await act(async () => void requestDictationToggle());
    await pump();
    expect(screen.getByLabelText(PAGE)).toBeTruthy();
    await act(async () => {
      fireEvent.press(screen.getByLabelText(/^Download Whisper Base/));
    });
    await pump();
    await act(async () => fake.files.finish());
    await pump();
    expect(fake.voice.store.get().selected).toBe('whisper-base');
    await act(async () => expect(back.press()).toBe(true));
    expect(screen.queryByLabelText(PAGE)).toBeNull();
    await tapMic();
    await pump();
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Stop and transcribe'));
    });
    await pump();
    await act(async () => fake.speech.answer('and the rest'));
    await pump();
    expect(composer().props.value).toBe('half a thought and the rest');
  });
});
