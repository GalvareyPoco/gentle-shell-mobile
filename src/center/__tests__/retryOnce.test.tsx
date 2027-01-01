import { act, fireEvent, screen, within } from '@testing-library/react-native';

import type { RelayMessage } from '../../relay/protocol';
import { RelayRequestError } from '../../relay/errors';
import { bench, card, inPanel, inThisLayout, leave, press, s } from '../../testing/center/testBench';
import { pump } from '../../testing/relayHarness';
import { restoreWindow } from '../../testing/shell/testWindow';

jest.mock('react-native-webview', () => jest.requireActual('../../testing/webviewMock'));
jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }));

inThisLayout();

let stop: (() => void) | null = null;
afterEach(async () => {
  await act(async () => stop?.());
  stop = null;
  await restoreWindow();
});

const FAILED = { state: 'error', error: '529 overloaded' } as const;
const asks = (text: string): RelayMessage => ({ role: 'user', content: [{ type: 'text', text }] });

async function failed() {
  const env = await bench([s('bad', 'Broke the build', 'error', { ...FAILED, since: 1000 }), s('calm', 'Quiet one', 'idle')]);
  stop = env.stop;
  env.host.conversation('bad').messages.push(asks('Fix the total'));
  const mounted = await env.mount();
  const list = env.host.setSessions.bind(env.host);
  const listedFailed = () => {
    env.host.setSessions = (sessions) => list(sessions.map((entry) => (entry.id === 'bad' ? { ...entry, ...FAILED, since: 1000 } : entry)));
    return () => void (env.host.setSessions = list);
  };
  const show = async (id: string | null) => {
    await act(async () => void (id ? mounted.store.open({ machineId: env.boxId, sessionId: id, title: id }) : mounted.store.activate(null)));
    await pump();
  };
  const runs = async () => {
    await act(async () => env.host.conversation('bad').playAll());
    await pump();
  };
  return { ...env, ...mounted, listedFailed, show, runs };
}

const inChat = () => within(screen.getByTestId('failure')).getByRole('button', { name: 'Retry' });
const isOff = (button: ReturnType<typeof inChat>) => (button.props.accessibilityState as { disabled: boolean }).disabled;

describe('Retry, once per failure', () => {
  it('sent from the conversation stays off there, mounted again and in the Center, while the list still says that failure', async () => {
    const env = await failed();
    env.listedFailed();
    await env.show('bad');
    await press(inChat());
    await env.runs();
    expect(isOff(inChat())).toBe(true);
    await fireEvent.press(inChat());
    await env.show('calm');
    await env.show('bad');
    expect(isOff(inChat())).toBe(true);
    await fireEvent.press(inChat());
    await env.show(null);
    await press(card('Broke the build'));
    expect(isOff(inPanel('Retry')!)).toBe(true);
    await press(inPanel('Retry')!);
    expect(env.prompts()).toEqual(['Fix the total']);
  });

  it('sent from the Center stays off there opened again, and in the conversation', async () => {
    const env = await failed();
    env.listedFailed();
    await press(card('Broke the build'));
    await press(inPanel('Retry')!);
    await env.runs();
    expect(isOff(inPanel('Retry')!)).toBe(true);
    await leave();
    await env.show('bad');
    expect(isOff(inChat())).toBe(true);
    await press(inChat());
    expect(env.prompts()).toEqual(['Fix the total']);
  });

  it('comes back when the session works and fails again, with the same words', async () => {
    const env = await failed();
    await env.show('bad');
    await press(inChat());
    expect(screen.queryByTestId('failure')).toBeNull();
    await env.runs();
    await env.change('bad', { ...FAILED, since: 1000 });
    expect(isOff(inChat())).toBe(false);
    await press(inChat());
    expect(env.prompts()).toEqual(['Fix the total', 'Fix the total']);
  });

  it('comes back for a later failure whose run was not seen', async () => {
    const env = await failed();
    const undo = env.listedFailed();
    await env.show('bad');
    await press(inChat());
    await env.runs();
    expect(isOff(inChat())).toBe(true);
    undo();
    await env.change('bad', { since: 2000 });
    expect(isOff(inChat())).toBe(false);
  });

  it('not sent can be tapped again; without an answer, which may have arrived, it can’t', async () => {
    const env = await failed();
    await press(card('Broke the build'));
    const send = jest.spyOn(env.center.talk, 'sendAgain').mockRejectedValueOnce(new Error('no room'));
    await press(inPanel('Retry')!);
    expect(isOff(inPanel('Retry')!)).toBe(false);
    send.mockRejectedValueOnce(new RelayRequestError('no answer', 'timeout'));
    await press(inPanel('Retry')!);
    expect(isOff(inPanel('Retry')!)).toBe(true);
    send.mockRestore();
  });
});

it('a session at work again is not listed as failed by the fake machine, as a real one', async () => {
  const env = await failed();
  await env.change('bad', { state: 'idle', error: undefined, failed: '529 overloaded' });
  await env.show('bad');
  await press(inChat());
  await env.runs();
  expect(screen.queryByTestId('failure')).toBeNull();
});
