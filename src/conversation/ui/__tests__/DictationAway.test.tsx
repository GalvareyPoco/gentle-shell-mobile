import { NavigationContext } from '@react-navigation/native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';

import type { NativeKeyEvent } from '../../../../modules/gentle-keys';
import { kanbanDetails } from '../../../testing/genui/fixtures';
import { MemoryStorage } from '../../../machines/store';
import { fakeRelay, pump } from '../../../testing/relayHarness';
import { setAppLocalVoice } from '../../../voice/local/app';
import { fakeVoice, type FakeVoice } from '../../../testing/voice/local/voice';
import { setAppVoiceSettings, VoiceSettings } from '../../../voice/settings';
import { requestDictationToggle } from '../../../voice/shortcut';
import { chatKey, ChatWorks } from '../../chatWork';
import { sharedConversation } from '../../follow';
import { assistantMessage, PNG, toolCall, toolResult, userMessage } from '../../../testing/conversation/testFixtures';
import { ConversationView } from '../ConversationView';
import type { PickedImage } from '../images';

jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }));

const mockKeys = {
  listeners: new Set<(e: NativeKeyEvent) => void>(),
  addListener(_: 'onKey', listener: (e: NativeKeyEvent) => void) {
    this.listeners.add(listener);
    return { remove: () => void this.listeners.delete(listener) };
  },
  async setPaletteKeys() {},
};
jest.mock('../../../../modules/gentle-keys', () => ({ loadKeysModule: () => mockKeys }));

const BASE = 'whisper-base';
const KEY = chatKey('box:47471', 's-1');

let fake: FakeVoice;
beforeEach(async () => {
  fake = fakeVoice({ installed: [BASE] });
  await fake.voice.store.select(BASE);
  setAppLocalVoice(fake.voice);
  setAppVoiceSettings(new VoiceSettings(new MemoryStorage()));
});
afterEach(async () => {
  for (const job of fake.speech.jobs) job.end.resolve({ result: '', isAborted: true });
  await act(async () => fake.voice.transcriber.shutdown());
  setAppLocalVoice(undefined);
  setAppVoiceSettings(null);
});

function screenUnder() {
  const listeners = new Map<string, Set<() => void>>([
    ['focus', new Set()],
    ['blur', new Set()],
  ]);
  let focused = true;
  const go = async (event: 'focus' | 'blur') => {
    focused = event === 'focus';
    await act(async () => listeners.get(event)!.forEach((fn) => fn()));
    await pump();
  };
  const navigation = {
    isFocused: () => focused,
    addListener: (event: string, listener: () => void) => {
      listeners.get(event)?.add(listener);
      return () => void listeners.get(event)?.delete(listener);
    },
  };
  return { navigation, go };
}

async function open(messages: Record<string, unknown>[] = []) {
  const relay = fakeRelay({ sessions: [{ id: 's-1', title: 'Tidy the repo', cwd: '/home/me/shop', state: 'idle', since: 1 }] });
  relay.host.conversation('s-1').messages.push(...messages);
  const drafts = new ChatWorks<PickedImage>({ storage: new MemoryStorage() });
  await drafts.load();
  const { navigation, go } = screenUnder();
  await pump();
  const view = await render(
    <NavigationContext.Provider value={navigation as never}>
      <ConversationView relay={relay.client} machineId="m-1" sessionId="s-1" title="T" machineName="Workstation" chats={drafts} onBack={() => undefined} />
    </NavigationContext.Provider>,
  );
  await pump();
  return { relay, drafts, go, view };
}

const composer = () => screen.getByLabelText('Message to the agent');
const press = async (label: string) => {
  await act(async () => void fireEvent.press(screen.getByLabelText(label)));
  await pump();
};
const heard = async (text: string) => {
  await act(async () => fake.speech.answer(text));
  await pump();
};

it('another screen over it (a terminal, Files) stops the microphone and writes what was said in the draft', async () => {
  const { go } = await open();
  await fireEvent.changeText(composer(), 'Look at');
  await fireEvent(composer(), 'selectionChange', { nativeEvent: { selection: { start: 7, end: 7 } } });
  await press('Voice dictation');
  await go('blur');
  expect(fake.recorder.log).toEqual(['start', 'stop']);
  expect(screen.getByText('Transcribing…')).toBeTruthy();
  await heard('the form');
  expect(composer().props.value).toBe('Look at the form');
  expect(fake.recorder.files.size).toBe(0);
});

it.each([
  ['an image opened large', [userMessage('look', [PNG])], 'Open Image 1 large', 'Close image'],
  [
    'a surface in its full view',
    [
      assistantMessage([toolCall('ui-1', 'gentle_ui', { action: 'show', id: 'board' })], { stopReason: 'toolUse' }),
      { ...toolResult('ui-1', 'gentle_ui', 'Shown'), details: kanbanDetails },
    ],
    'Open Sprint full screen',
    'Close full screen',
  ],
])('%s stops the microphone, which stays off until the next tap', async (_what, messages, opens, closes) => {
  await open(messages);
  await press('Voice dictation');
  await act(async () => void fireEvent.press(screen.getByLabelText(opens)));
  await pump();
  expect(fake.recorder.log).toEqual(['start', 'stop']);
  await heard('the form');
  await press(closes);
  expect(composer().props.value).toBe('the form');
  expect(fake.recorder.files.size).toBe(0);
  expect(fake.recorder.capturing).toBe(false);
  await press('Voice dictation');
  expect(fake.recorder.capturing).toBe(true);
  await press('Cancel dictation');
});

it('the shortcut opens no microphone while another screen is over it', async () => {
  const { go } = await open();
  await go('blur');
  expect(requestDictationToggle()).toBe(false);
  await pump();
  expect(fake.recorder.asked).toBe(0);
  await go('focus');
  await act(async () => void requestDictationToggle());
  await pump();
  expect(fake.recorder.capturing).toBe(true);
  await press('Cancel dictation');
});

it('Esc pressed in the screen over it does not cancel what still transcribes', async () => {
  const { go } = await open();
  const escape = () =>
    act(async () => {
      for (const listener of [...mockKeys.listeners]) listener({ key: 'Escape', code: 'Escape', meta: false, ctrl: false, alt: false, shift: false, repeat: false });
    });
  await press('Voice dictation');
  await go('blur');
  await escape();
  expect(fake.speech.jobs[0]!.stops).toBe(0);
  await go('focus');
  await escape();
  expect(fake.speech.jobs[0]!.stops).toBe(1);
  await heard('late');
  expect(composer().props.value).toBe('');
  expect(fake.recorder.files.size).toBe(0);
});

it('a failure behind another screen, left from there, is still said on return', async () => {
  const { go, drafts, relay, view } = await open();
  await press('Voice dictation');
  await go('blur');
  await heard('');
  await view.unmount();
  await render(<ConversationView relay={relay.client} machineId="m-1" sessionId="s-1" title="T" machineName="Workstation" chats={drafts} onBack={() => undefined} />);
  await pump();
  expect(screen.getByRole('alert')).toHaveTextContent(/No speech was heard/);
});

it('a new conversation in the same session (/new, switch_session) keeps the dictation', async () => {
  const { relay } = await open();
  await press('Voice dictation');
  await press('Stop and transcribe');
  await act(async () => sharedConversation(relay.client, 's-1').reload());
  await pump();
  expect(screen.getByText('Transcribing…')).toBeTruthy();
  await heard('the form');
  expect(composer().props.value).toBe('the form');
  expect(fake.recorder.files.size).toBe(0);
});

it('a session that ends while it transcribes keeps the text in its draft', async () => {
  const { relay, drafts } = await open();
  await fireEvent.changeText(composer(), 'Look at');
  await press('Voice dictation');
  await press('Stop and transcribe');
  relay.host.sessions = [];
  await act(async () => relay.conn().deliver({ type: 'detached', session: 's-1', reason: "the session's agent stopped", exitCode: 0 }));
  await pump();
  expect(screen.getByText('This session ended')).toBeTruthy();
  await heard('the form');
  expect(drafts.chat(KEY).draft?.text).toBe('Look at the form');
  expect(fake.recorder.files.size).toBe(0);
});
