import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import * as ImagePicker from 'expo-image-picker';

import { SessionControls } from '../../../controls/controls';
import { systemClock } from '../../../relay/clock';
import { fakeRelay, pump } from '../../../testing/relayHarness';
import { chatKey } from '../../chatWork';
import { appChats } from '../appChats';
import { ConversationView } from '../ConversationView';

jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }));
jest.mock('expo-image-picker', () => ({ launchImageLibraryAsync: jest.fn() }));
jest.mock('expo-file-system', () => ({
  File: class {
    async base64() {
      return 'QUJD';
    }
  },
}));

const model = (id: string, name: string, input?: string[]) => ({ id, name, provider: 'openai', contextWindow: 400000, reasoning: true, ...(input ? { input } : {}) });
const TEXT = model('gpt-5-mini', 'GPT-5 mini', ['text']);
const SEES = model('gpt-5', 'GPT-5', ['text', 'image']);
const UNKNOWN = model('local', 'Local');
const WARNING = 'GPT-5 mini doesn’t take images, so it won’t see the ones you attached.';
const press = async (label: string) => {
  await fireEvent.press(screen.getByLabelText(label));
  await pump();
};

beforeEach(() => appChats().chat(chatKey('box:47471', 's-1')).clear());
afterEach(() => jest.restoreAllMocks());

async function open(current: object, models: object[] = [TEXT, SEES, UNKNOWN]) {
  const relay = fakeRelay({ sessions: [{ id: 's-1', title: 'T', state: 'idle' }] });
  const agent = relay.host.conversation('s-1').controls;
  agent.models = models as typeof agent.models;
  agent.model = current as typeof agent.model;
  await pump();
  await render(<ConversationView relay={relay.client} sessionId="s-1" title="T" machineName="Box" onBack={() => undefined} />);
  await pump();
  return relay;
}
async function attach() {
  (ImagePicker.launchImageLibraryAsync as jest.Mock).mockResolvedValue({ canceled: false, assets: [{ uri: 'file:///a.png', width: 800, height: 600, mimeType: 'image/png', fileSize: 1000, fileName: 'a.png' }] });
  await press('Attach images');
}
async function choose(from: string, to: string) {
  await press(from);
  await fireEvent.press(within(screen.getByLabelText('Model sheet')).getByLabelText(to));
  await pump();
}

describe('images for a model that doesn’t take them', () => {
  it('says so by its name while there are images, and doesn’t block', async () => {
    const relay = await open(TEXT);
    expect(screen.queryByText(WARNING)).toBeNull();
    await attach();
    expect(screen.getByText(WARNING)).toBeTruthy();
    await press('Remove image 1');
    expect(screen.queryByText(WARNING)).toBeNull();
    await attach();
    await press('Send');
    expect(relay.actions()).toEqual([{ type: 'prompt', message: '', images: [{ type: 'image', mimeType: 'image/png', data: 'QUJD' }] }]);
    expect(screen.queryByText(WARNING)).toBeNull();
  });

  it('offers to change it, and follows the change at once', async () => {
    await open(TEXT);
    await attach();
    await choose('Change model', 'GPT-5');
    expect(screen.queryByText(WARNING)).toBeNull();
    await choose('Model: GPT-5. Change it', 'GPT-5 mini');
    expect(screen.getByText(WARNING)).toBeTruthy();
  });

  it('a list that can’t be read is asked for once, then again on a reconnection or in the model sheet', async () => {
    const relay = await open(TEXT);
    const list = jest.spyOn(SessionControls.prototype, 'listModels').mockRejectedValueOnce(new Error('timeout')).mockRejectedValueOnce(new Error('timeout'));
    await attach();
    for (const text of ['a', 'ab', 'abc']) {
      await fireEvent.changeText(screen.getByLabelText('Message to the agent'), text);
      await pump();
    }
    expect(list).toHaveBeenCalledTimes(1);
    await act(async () => relay.conn().drop('gone'));
    await pump();
    await act(async () => relay.client.reconnectNow());
    await pump();
    expect(list).toHaveBeenCalledTimes(2);
    expect(screen.queryByText(WARNING)).toBeNull();
    await press('Model: GPT-5 mini. Change it');
    expect(list).toHaveBeenCalledTimes(3);
    await press('Close');
    expect(screen.getByText(WARNING)).toBeTruthy();
  });

  it('a list that fails while connected is asked for again on the session’s clock, never once the chat is left', async () => {
    await open(TEXT);
    const waits: { fn: () => void; ms: number }[] = [];
    const cleared: unknown[] = [];
    const set = systemClock.setTimeout;
    const clear = systemClock.clearTimeout;
    jest.spyOn(systemClock, 'setTimeout').mockImplementation((fn, ms) => (ms === 5000 || ms === 20_000 ? waits.push({ fn, ms }) && waits.at(-1) : set(fn, ms)));
    jest.spyOn(systemClock, 'clearTimeout').mockImplementation((handle) => (waits.includes(handle as (typeof waits)[number]) ? void cleared.push(handle) : clear(handle)));
    const list = jest.spyOn(SessionControls.prototype, 'listModels').mockRejectedValue(new Error('timeout'));
    await attach();
    expect(waits.map(({ ms }) => ms)).toEqual([5000]);
    await act(async () => waits[0].fn());
    await pump();
    expect(waits.map(({ ms }) => ms)).toEqual([5000, 20_000]);
    await screen.unmount();
    expect(cleared).toEqual([waits[1]]);
    expect(list).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['takes images', SEES, undefined],
    ['doesn’t say what it takes', UNKNOWN, undefined],
    ['isn’t in the machine’s list', TEXT, [SEES]],
  ])('one that %s gives no warning', async (_what, current, models) => {
    const relay = await open(current, models);
    await attach();
    expect(relay.commands().some((c) => c.type === 'get_available_models')).toBe(true);
    expect(screen.queryByLabelText('Change model')).toBeNull();
  });
});
