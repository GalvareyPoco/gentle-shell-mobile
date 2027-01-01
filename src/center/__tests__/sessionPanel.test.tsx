import { act, fireEvent, screen, within } from '@testing-library/react-native';
import { AppState, StyleSheet } from 'react-native';

import { resetLanguageForTest, setLanguageForTest } from '../../i18n/store';
import type { RelayMessage } from '../../relay/protocol';
import { fakeBack } from '../../testing/shell/testBack';
import { restoreWindow } from '../../testing/shell/testWindow';
import { tabKey } from '../../state/tabs';
import { pump } from '../../testing/relayHarness';
import { space } from '../../theme';
import { agent, agentRow, bench, card, crew, home, inPanel, inThisLayout, leave, panel, press, reads, s, said, WIDE } from '../../testing/center/testBench';

jest.mock('react-native-webview', () => jest.requireActual('../../testing/webviewMock'));
jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }));

inThisLayout();

let back: ReturnType<typeof fakeBack>;
let stop: (() => void) | null = null;
let appState: ((state: string) => void)[] = [];
beforeEach(() => {
  back = fakeBack();
  appState = [];
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
    appState.push(listener as (state: string) => void);
    return { remove: () => void (appState = appState.filter((other) => other !== listener)) } as ReturnType<typeof AppState.addEventListener>;
  });
});
afterEach(async () => {
  await act(async () => stop?.());
  stop = null;
  back.restore();
  resetLanguageForTest();
  await restoreWindow();
  jest.restoreAllMocks();
});

const TASKS: RelayMessage[] = [
  { title: 'Map the page', status: 'done' },
  { title: 'Draw the target', status: 'done' },
  { title: 'Merge the steps', status: 'done' },
  { title: 'Run the tests', status: 'in_progress', note: '3 of 9' },
  { title: 'Publish it', status: 'blocked', note: 'the signing key' },
  { title: 'Tell the team', status: 'pending' },
  { title: 'Close the ticket', status: 'pending' },
];
const TODO = { done: 3, doing: 1, blocked: 1, total: 7, rev: 1 };

async function setup(options?: Parameters<typeof bench>[1]) {
  const env = await bench(
    [s('busy', 'Write the notes', 'working', { todo: TODO }), s('done', 'Broke the build', 'error', { error: 'npm test failed' }), s('nap', 'Sleepy one', 'idle', { hibernated: true }), s('new', 'Brand new', 'working')],
    options,
  );
  stop = env.stop;
  env.host.conversation('busy').atWork({ role: 'user', content: 'Go' }, said('The notes are **half** done.'), reads('src/notes/CHANGELOG.md'));
  env.host.conversation('done').messages.push(said('It fails in `cart.ts`.'));
  env.host.conversation('nap').messages.push(said('Good night.'));
  env.host.told.set('busy', { todo: TASKS });
  return { ...env, ...(await env.mount()) };
}
const saidPart = () => within(panel()).queryByTestId('center-said');
const unfold = async () => press(within(home()).getByRole('button', { name: /asleep$/ }));
const nap = () => within(home()).getByTestId('center-folded');

describe('what a chosen session last said', () => {
  it('shows as Markdown, with what it does now while it works', async () => {
    await setup();
    await press(card('Write the notes'));
    expect(within(panel()).getByText('WHAT IT LAST SAID')).toBeTruthy();
    expect(within(saidPart()!).getByText('half')).toBeTruthy();
    expect(within(panel()).getByText('Reading CHANGELOG.md')).toBeTruthy();
    await leave();
    await press(card('Broke the build'));
    expect(within(saidPart()!).getByText('cart.ts')).toBeTruthy();
    expect(within(panel()).queryByText(/^Reading/)).toBeNull();
  });

  it('shows twelve lines, and all of it on demand', async () => {
    const env = await setup();
    env.host.conversation('done').messages.push(said(Array.from({ length: 30 }, (_, i) => `Line ${i}`).join('\n\n')));
    await press(card('Broke the build'));
    const height = () => StyleSheet.flatten(within(panel()).getByTestId('center-said-window').props.style).maxHeight as number | undefined;
    expect(height()).toBeGreaterThan(0);
    await press(inPanel('Show all of it')!);
    expect(height()).toBeUndefined();
    expect(within(panel()).getByText('Line 29')).toBeTruthy();
    await press(inPanel('Show less')!);
    expect(height()).toBeGreaterThan(0);
  });

  it('offers no more when it fits', async () => {
    await setup();
    await press(card('Broke the build'));
    expect(inPanel('Show all of it')).toBeNull();
  });

  it('is bounded and has no control or direction characters', async () => {
    const env = await setup();
    env.host.conversation('done').messages.push(said(`Safe\u202e text\u0007 ${'word '.repeat(40_000)}`));
    await press(card('Broke the build'));
    await press(inPanel('Show all of it')!);
    const drawn = JSON.stringify(screen.toJSON());
    expect(drawn).toContain('Safe text');
    expect(drawn.length).toBeLessThan(200_000);
  });

  it('opens the session, as its title does', async () => {
    const env = await setup();
    await press(card('Write the notes'));
    await press(saidPart()!);
    expect(env.store.snapshot().active).toBe(tabKey(env.boxId, 'busy'));
    if (!WIDE) return;
    await act(async () => env.store.activate(null));
    await pump();
    await press(within(panel()).getByRole('header', { name: 'Write the notes' }));
    expect(env.store.snapshot().active).toBe(tabKey(env.boxId, 'busy'));
  });

  it('is nothing yet for one that did nothing', async () => {
    const env = await setup();
    await env.change('new', { state: 'idle' });
    await press(card('Brand new'));
    expect(within(panel()).getByText("It hasn't done anything yet.")).toBeTruthy();
    expect(saidPart()).toBeNull();
  });
});

describe('its card, on a server that tells it', () => {
  const CARD: RelayMessage = {
    asked: 'Fix the\u202e cart total',
    said: 'It is **fixed** now.',
    steps: [
      { text: 'Read src/cart.ts', state: 'done' },
      { text: 'Run npm test', state: 'failed' },
    ],
  };
  const steps = () => within(panel()).queryAllByTestId('center-step').map((row) => row.props.accessibilityLabel as string);

  it('says what one asleep was last asked, did and said, and wakes nothing', async () => {
    const env = await setup({ cards: true });
    env.host.told.set('nap', { card: CARD });
    await unfold();
    await press(nap());
    expect(within(panel()).getByText('WHAT IT WAS LAST ASKED')).toBeTruthy();
    expect(within(panel()).getByText('Fix the cart total')).toBeTruthy();
    expect(within(panel()).getByText('WHAT IT DID LATELY')).toBeTruthy();
    expect(steps()).toEqual(['Read src/cart.ts, done', 'Run npm test, failed']);
    expect(within(saidPart()!).getByText('fixed')).toBeTruthy();
    expect(within(panel()).getByText('It is asleep. Open it or write to it to wake it.')).toBeTruthy();
    expect(env.attached()).toEqual([]);
  });

  it('of one awake adds what it was asked and did, and what it said is its conversation’s', async () => {
    const env = await setup({ cards: true });
    env.host.told.set('done', { card: CARD });
    await press(card('Broke the build'));
    expect(within(panel()).getByText('Fix the cart total')).toBeTruthy();
    expect(steps()).toHaveLength(2);
    expect(within(saidPart()!).getByText('cart.ts')).toBeTruthy();
    expect(within(panel()).queryByText('fixed')).toBeNull();
  });

  it('of one awake whose conversation has nothing to show says what the card has', async () => {
    const env = await setup({ cards: true });
    env.host.told.set('new', { card: { said: 'All \u202eset.' } });
    await env.change('new', { state: 'idle' });
    await press(card('Brand new'));
    expect(within(panel()).getByText('WHAT IT LAST SAID')).toBeTruthy();
    expect(within(saidPart()!).getByText('All set.')).toBeTruthy();
    expect(within(panel()).queryByText("It hasn't done anything yet.")).toBeNull();
  });

  it('is read again when the session changes, and every 30 s while it works', async () => {
    jest.useFakeTimers({ doNotFake: ['queueMicrotask', 'nextTick', 'setImmediate', 'clearImmediate', 'performance'] });
    try {
      const env = await setup({ cards: true });
      await press(card('Brand new'));
      expect(env.asked()).toHaveLength(1);
      env.host.told.set('new', { card: { ...CARD, steps: [{ text: 'Read a.ts', state: 'running' }] } });
      await act(async () => jest.advanceTimersByTime(30_000));
      await pump();
      expect(env.asked()).toHaveLength(2);
      expect(steps()).toEqual(['Read a.ts, working']);
      env.host.told.set('new', { card: CARD });
      await env.change('new', { state: 'idle' });
      expect(env.asked()).toHaveLength(3);
      expect(steps()).toHaveLength(2);
      await act(async () => jest.advanceTimersByTime(90_000));
      await pump();
      expect(env.asked()).toHaveLength(3);
    } finally {
      jest.useRealTimers();
    }
  }, 20_000);

  it('is not asked of an older server, whose panel stays as it was', async () => {
    const env = await setup();
    env.host.told.set('nap', { card: CARD });
    env.host.told.set('done', { card: CARD });
    await press(card('Broke the build'));
    await leave();
    await unfold();
    await press(nap());
    expect(env.asked()).toEqual([]);
    expect(within(panel()).queryByText('WHAT IT WAS LAST ASKED')).toBeNull();
  });

  it('shows a long request in part, and all of it on demand', async () => {
    const env = await setup({ cards: true });
    env.host.told.set('nap', { card: { asked: Array.from({ length: 20 }, (_, i) => `Line ${i}`).join('\n') } });
    await unfold();
    await press(nap());
    const lines = () => within(panel()).getByTestId('center-asked').props.numberOfLines as number | undefined;
    expect(lines()).toBeGreaterThan(0);
    await press(inPanel('Show all of it')!);
    expect(lines()).toBeUndefined();
    await press(inPanel('Show less')!);
    expect(lines()).toBeGreaterThan(0);
  });
});

describe('following a session', () => {
  it('never wakes one asleep: it says so and follows nothing', async () => {
    const env = await setup();
    await unfold();
    await press(nap());
    expect(within(panel()).getByText('It is asleep. Open it or write to it to wake it.')).toBeTruthy();
    expect(env.attached()).toEqual([]);
    expect(env.asked()).toEqual([]);
  });

  it('stops when it falls asleep', async () => {
    const env = await setup();
    await press(card('Broke the build'));
    expect(env.following()).toEqual(['done']);
    await env.change('done', { hibernated: true });
    expect(env.following()).toEqual([]);
    expect(env.attached()).toEqual(['done']);
    expect(within(panel()).getByText('It is asleep. Open it or write to it to wake it.')).toBeTruthy();
  });

  it('has one at a time, and none once nobody is chosen', async () => {
    const env = await setup();
    expect(env.following()).toEqual([]);
    await press(card('Write the notes'));
    expect(env.following()).toEqual(['busy']);
    await leave();
    await press(card('Broke the build'));
    expect(env.following()).toEqual(['done']);
    await press(inPanel('Close')!);
    expect(env.following()).toEqual([]);
  });

  it('stops in the background, and goes on when the app comes back', async () => {
    const env = await setup();
    await press(card('Broke the build'));
    await act(async () => appState.forEach((tell) => tell('background')));
    await pump();
    expect(env.following()).toEqual([]);
    expect(within(saidPart()!).getByText('cart.ts')).toBeTruthy();
    await env.change('done', { hibernated: true });
    await act(async () => appState.forEach((tell) => tell('active')));
    await pump();
    expect(env.attached()).toEqual(['done']);
    await env.change('done', { hibernated: undefined });
    expect(env.following()).toEqual(['done']);
  });

  it('stops while a full screen covers it', async () => {
    const env = await setup();
    await press(card('Broke the build'));
    await press(screen.getByLabelText('Search'));
    expect(env.following()).toEqual([]);
  });

  it('waits for the list after a reconnection, in case it sleeps by now', async () => {
    const env = await setup();
    await press(card('Broke the build'));
    env.host.sessions = env.host.sessions.map((e) => (e.id === 'done' ? { ...e, hibernated: true } : e));
    await act(async () => env.host.dropAll());
    await pump();
    await act(async () => env.clock.advance(60_000));
    await pump();
    expect(env.attached()).toEqual(['done']);
  });

  it('never shows one session’s text under another’s name', async () => {
    const env = await setup();
    const conn = env.conn();
    const late: RelayMessage[] = [];
    const deliver = conn.deliver.bind(conn);
    conn.deliver = (message) => (message.type === 'snapshot' ? void late.push(message) : deliver(message));
    await fireEvent.press(card('Write the notes'));
    await leave();
    await fireEvent.press(card('Broke the build'));
    await pump();
    const drawn = () => JSON.stringify(screen.toJSON());
    expect(late.map((m) => m.session)).toEqual(['busy', 'done']);
    await act(async () => deliver(late[0]));
    await pump();
    expect(drawn()).not.toContain('half');
    await act(async () => deliver(late[1]));
    await pump();
    expect(within(saidPart()!).getByText('cart.ts')).toBeTruthy();
    expect(drawn()).not.toContain('half');
  });
});

describe('its tasks', () => {
  const tasks = () => within(panel()).queryAllByTestId('center-task').map((row) => row.props.accessibilityLabel as string);

  it('are five around the one under way, each with its state and note, and the rest on demand', async () => {
    await setup();
    await press(card('Write the notes'));
    expect(within(panel()).getByText('ITS TO-DO')).toBeTruthy();
    expect(tasks()).toEqual(['Draw the target, done', 'Merge the steps, done', 'Run the tests, doing now, 3 of 9', 'Publish it, blocked, Waits for: the signing key', 'Tell the team, to do']);
    await press(inPanel('2 more')!);
    expect(tasks()).toHaveLength(7);
    await press(inPanel('Show fewer')!);
    expect(tasks()).toHaveLength(5);
  });

  it('are asked once for each change of the list, and what isn’t known isn’t shown', async () => {
    const env = await setup();
    await press(card('Write the notes'));
    expect(env.asked()).toHaveLength(1);
    await env.change('busy', { title: 'Write more notes' });
    expect(env.asked()).toHaveLength(1);
    env.host.told.set('busy', { todo: [{ title: 'Only one', status: 'pending' }] });
    await env.change('busy', { todo: { ...TODO, rev: 2 } });
    expect(env.asked()).toHaveLength(2);
    expect(tasks()).toEqual(['Only one, to do']);
    await env.change('busy', { todo: undefined });
    expect(tasks()).toEqual([]);
    expect(within(panel()).queryByText('ITS TO-DO')).toBeNull();
    expect(env.asked()).toHaveLength(2);
  });

  it('aren’t asked of a server that says nothing of them, which still tells what it last said', async () => {
    const env = await setup({ extras: false });
    await env.change('busy', { todo: undefined });
    await press(card('Write the notes'));
    expect(env.asked()).toEqual([]);
    expect(within(saidPart()!).getByText('half')).toBeTruthy();
    expect(tasks()).toEqual([]);
  });

  it('go quietly when the server refuses to tell them', async () => {
    const env = await setup({ extras: false });
    await press(card('Write the notes'));
    expect(env.asked()).toHaveLength(1);
    expect(tasks()).toEqual([]);
    expect(within(home()).queryByTestId('center-note')).toBeNull();
  });
});

describe('its headings', () => {
  it('have room above, from the scale', async () => {
    const env = await setup({ cards: true });
    env.host.told.set('busy', { todo: TASKS, subagents: [agent('1', 'running')], card: { asked: 'Go', steps: [{ text: 'Read a.ts', state: 'done' }] } });
    await env.change('busy', { subagents: crew(1, 0, agent('1', 'running')) });
    await press(card('Write the notes'));
    const room = (text: string) => {
      let node = within(panel()).getByText(text).parent;
      while (node && StyleSheet.flatten(node.props.style)?.paddingTop === undefined) node = node.parent;
      return node && StyleSheet.flatten(node.props.style).paddingTop;
    };
    for (const text of ['WHAT IT WAS LAST ASKED', 'WHAT IT DID LATELY', 'WHAT IT LAST SAID', 'ITS TO-DO', 'SUBAGENTS']) expect([text, room(text)]).toEqual([text, space.gap]);
    await press(agentRow('Worker 1'));
    expect(room('WHAT IT NEEDS')).toBe(space.gap);
  });
});

describe('in Spanish', () => {
  it('uses the desktop’s words', async () => {
    setLanguageForTest('es');
    const env = await setup();
    env.host.told.set('busy', { todo: TASKS, subagents: [agent('1', 'running')] });
    await env.change('busy', { subagents: crew(1, 0, agent('1', 'running')) });
    await press(card('Write the notes'));
    for (const title of ['LO ÚLTIMO QUE DIJO', 'SUS TAREAS', 'SUBAGENTES']) expect(within(panel()).getByText(title)).toBeTruthy();
    expect(inPanel('2 más')).toBeTruthy();
    expect(within(panel()).getByText('Espera: the signing key')).toBeTruthy();
  });
});

describe('Retry on a failed session', () => {
  const asks = (text: string, ...more: RelayMessage[]): RelayMessage => ({ role: 'user', content: [{ type: 'text', text }, ...more] });
  const retry = () => inPanel('Retry');

  it('shows the last message and sends it again once, on the tap only', async () => {
    const env = await setup();
    env.host.conversation('done').messages.push(asks('First one'), asks('Fix the total'));
    await press(card('Broke the build'));
    expect(within(panel()).getByText('Fix the total')).toBeTruthy();
    expect(env.prompts()).toEqual([]);
    const button = retry()!;
    await act(async () => {
      fireEvent.press(button);
      fireEvent.press(button);
    });
    await pump();
    expect(env.prompts()).toEqual(['Fix the total']);
    expect(within(home()).getByTestId('center-note')).toHaveTextContent(/^Sent to “Broke the build”/);
  });

  it('says why it was not sent, and can be tapped again', async () => {
    const env = await setup();
    env.host.conversation('done').messages.push(asks('Fix the total'));
    await press(card('Broke the build'));
    const deliver = jest.spyOn(env.center.talk, 'sendAgain').mockRejectedValueOnce(new Error('It was not sent: no room'));
    await press(retry()!);
    expect(within(panel()).getByRole('alert')).toHaveTextContent('It was not sent: no room');
    deliver.mockRestore();
    await press(retry()!);
    expect(env.prompts()).toEqual(['Fix the total']);
  });

  it.each([
    ['nothing was said', []],
    ['the last message had pictures', [asks('Look', { type: 'image', data: 'aGk=', mimeType: 'image/png' })]],
  ])('is not offered when %s', async (_when, messages) => {
    const env = await setup();
    env.host.conversation('done').messages.push(...messages);
    await press(card('Broke the build'));
    expect(within(panel()).getByText('npm test failed')).toBeTruthy();
    expect(retry()).toBeNull();
  });

  it('is not offered on one asleep, whose conversation is not read', async () => {
    const env = await setup();
    env.host.conversation('done').messages.push(asks('Fix the total'));
    await env.change('done', { hibernated: true });
    await press(card('Broke the build'));
    expect(within(panel()).getByText('npm test failed')).toBeTruthy();
    expect(retry()).toBeNull();
    expect(env.attached()).not.toContain('done');
  });
});
