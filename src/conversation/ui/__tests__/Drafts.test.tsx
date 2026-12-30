import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import { MemoryStorage } from '../../../machines/store';
import { FakeClock } from '../../../testing/fakeClock';
import { fakeRelay, pump } from '../../../testing/relayHarness';
import { ChatWorks } from '../../chatWork';
import { DRAFTS_KEY } from '../../drafts';
import { ConversationView } from '../ConversationView';
import type { PickedImage } from '../images';

jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }));

const SESSIONS = [
  { id: 's-1', title: 'Tidy the repo', cwd: '/home/me/shop', state: 'idle', since: 1 },
  { id: 's-2', title: 'Write the docs', cwd: '/home/me/shop', state: 'idle', since: 1 },
];

type Relay = ReturnType<typeof fakeRelay>;

function setup(options: { refuseCommands?: string[] } = {}) {
  const relay = fakeRelay({ sessions: SESSIONS, refuseCommands: options.refuseCommands });
  const storage = new MemoryStorage();
  const drafts = new ChatWorks<PickedImage>({ storage });
  return { relay, storage, drafts };
}

async function open(relay: Relay, drafts: ChatWorks<PickedImage>, sessionId = 's-1') {
  await pump();
  const view = await render(
    <ConversationView relay={relay.client} machineId="m-1" sessionId={sessionId} title="T" machineName="Workstation" chats={drafts} onBack={() => undefined} />,
  );
  await pump();
  return view;
}

const input = () => screen.getByLabelText('Message to the agent');
const type = async (text: string) => fireEvent.changeText(input(), text);

async function storedTexts(storage: MemoryStorage): Promise<string[]> {
  const raw = await storage.getItem(DRAFTS_KEY);
  return raw ? (JSON.parse(raw) as { text: string }[]).map((d) => d.text) : [];
}

describe('composer drafts', () => {
  it('restores the unsent text when the conversation is opened again', async () => {
    const { relay, drafts } = setup();
    const first = await open(relay, drafts);
    await type('half a thought');
    await first.unmount();

    await open(relay, drafts);
    expect(input().props.value).toBe('half a thought');
  });

  it('keeps a separate draft per session', async () => {
    const { relay, drafts } = setup();
    const one = await open(relay, drafts, 's-1');
    await type('for the repo');
    await one.unmount();

    const two = await open(relay, drafts, 's-2');
    expect(input().props.value).toBe('');
    await type('for the docs');
    await two.unmount();

    const again = await open(relay, drafts, 's-1');
    expect(input().props.value).toBe('for the repo');
    await again.unmount();
    await open(relay, drafts, 's-2');
    expect(input().props.value).toBe('for the docs');
  });

  it('sending clears the draft', async () => {
    const { relay, storage, drafts } = setup();
    const view = await open(relay, drafts);
    await type('List the files');
    await fireEvent.press(screen.getByLabelText('Send'));
    await pump();
    expect(relay.actions()).toEqual([{ type: 'prompt', message: 'List the files' }]);
    await view.unmount();
    await pump();
    expect(await storedTexts(storage)).toEqual([]);

    await open(relay, drafts);
    expect(input().props.value).toBe('');
  });

  it('a failed send keeps the draft', async () => {
    const { relay, storage, drafts } = setup({ refuseCommands: ['prompt'] });
    const view = await open(relay, drafts);
    await type('List the files');
    await fireEvent.press(screen.getByLabelText('Send'));
    await pump();
    expect(screen.getByRole('alert')).toBeTruthy();
    expect(input().props.value).toBe('List the files');
    await view.unmount();
    await pump();
    expect(await storedTexts(storage)).toEqual(['List the files']);

    await open(relay, drafts);
    expect(input().props.value).toBe('List the files');
  });

  it('clearing the input removes the stored draft', async () => {
    const { relay, storage, drafts } = setup();
    const view = await open(relay, drafts);
    await type('something');
    await view.unmount();
    await pump();
    expect(await storedTexts(storage)).toEqual(['something']);

    const again = await open(relay, drafts);
    await type('');
    await again.unmount();
    await pump();
    expect(await storedTexts(storage)).toEqual([]);
    await open(relay, drafts);
    expect(input().props.value).toBe('');
  });

  it('restores the text after an app restart (a new store over the same storage)', async () => {
    const { relay, storage, drafts } = setup();
    const view = await open(relay, drafts);
    await type('before the restart');
    await view.unmount();
    await pump();

    const restarted = new ChatWorks<PickedImage>({ storage });
    await open(relay, restarted);
    expect(input().props.value).toBe('before the restart');
  });

  it('saves while the screen stays open, once the typing pauses (debounced)', async () => {
    const { relay, storage } = setup();
    const clock = new FakeClock();
    const drafts = new ChatWorks<PickedImage>({ storage, delayMs: 200, clock });
    await open(relay, drafts);
    await type('t');
    await type('ty');
    await type('typing…');
    await pump();
    expect(await storedTexts(storage)).toEqual([]);
    await act(async () => clock.advance(199));
    await pump();
    expect(await storedTexts(storage)).toEqual([]);
    await act(async () => clock.advance(1));
    await waitFor(async () => expect(await storedTexts(storage)).toEqual(['typing…']));
  });
});
