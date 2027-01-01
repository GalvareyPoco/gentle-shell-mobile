import { act, screen, within } from '@testing-library/react-native';

import { bench, card, leave, press, s } from '../../testing/center/testBench';
import { pump } from '../../testing/relayHarness';

jest.mock('react-native-webview', () => jest.requireActual('../../testing/webviewMock'));
jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }));

const START = 1_800_000_000_000;
const MINUTE = 60_000;
const QUESTION = { id: 'q1', method: 'confirm', title: 'Run the migration on staging?' };

let now = START;
let stop: (() => void) | null = null;
beforeEach(() => {
  now = START;
  jest.spyOn(Date, 'now').mockImplementation(() => now);
});
afterEach(async () => {
  await act(async () => stop?.());
  stop = null;
  jest.restoreAllMocks();
});

async function working() {
  const env = await bench([s('busy', 'Write the notes', 'idle')]);
  stop = env.stop;
  const { store } = await env.mount();
  const talk = env.host.conversation('busy');
  const show = async (id: string | null) => {
    await act(async () => void (id ? store.open({ machineId: env.boxId, sessionId: id, title: id }) : store.activate(null)));
    await pump();
  };
  await show('busy');
  await act(async () => {
    talk.command({ type: 'prompt', message: 'Go' });
    talk.playUntil('thinking_delta');
  });
  await pump();
  const does = async (act_: () => void) => {
    await act(async () => act_());
    await pump();
  };
  return { ...env, talk, show, does };
}

const clock = () => within(screen.getByTestId('activity-clock')).getByText(/\d/).props.children as string;

describe('the clock of a turn', () => {
  it('keeps its start when the person comes back from the Center while the session waits', async () => {
    const env = await working();
    now += MINUTE;
    await env.does(() => env.talk.ask(QUESTION));
    now += 2 * MINUTE;
    await env.show(null);
    now += MINUTE;
    await env.show('busy');
    expect(clock()).toBe('4m 0s');
  });

  it('keeps it when the question came, or was answered, while the person was in the Center', async () => {
    const env = await working();
    now += MINUTE;
    await env.show(null);
    await env.does(() => env.talk.ask(QUESTION, { ...QUESTION, id: 'q2' }));
    now += MINUTE;
    await press(card('Write the notes'));
    await leave();
    await env.show('busy');
    expect(clock()).toBe('2m 0s');
    await env.show(null);
    now += MINUTE;
    await env.does(() => env.talk.settleAsk({ confirmed: true }));
    await env.does(() => env.host.setSessions(env.host.sessions.map((entry) => ({ ...entry, state: 'working', since: now }))));
    await env.show('busy');
    expect(clock()).toBe('3m 0s');
  });

  it('is another one’s for a turn that began while the person was away', async () => {
    const env = await working();
    now += MINUTE;
    await env.show(null);
    now += MINUTE;
    await env.does(() => env.talk.playAll());
    now += 10 * MINUTE;
    await env.does(() => env.talk.ask(QUESTION));
    now += MINUTE;
    await env.show('busy');
    expect(clock()).toBe('1m 0s');
  });
});
