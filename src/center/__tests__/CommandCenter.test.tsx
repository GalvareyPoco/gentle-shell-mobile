import { act, fireEvent, screen, within } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import * as Reanimated from 'react-native-reanimated';

import { chatKey } from '../../conversation/chatWork';
import { appChats } from '../../conversation/ui/appChats';
import { resetLanguageForTest, setLanguageForTest } from '../../i18n/store';
import { Fleet } from '../../machines/fleet';
import { MachineStore, MemoryStorage } from '../../machines/store';
import { FakeHost, FakeTransport } from '../../relay/fakeTransport';
import type { RelayMessage, SessionEntry } from '../../relay/protocol';
import { fakeBack } from '../../testing/shell/testBack';
import { mountShell } from '../../testing/shell/testShell';
import { restoreWindow, setWindow } from '../../testing/shell/testWindow';
import { tabKey, TabStore } from '../../state/tabs';
import { pump } from '../../testing/relayHarness';
import { inThisLayout, leave, phoneIt, WIDE, wideIt } from '../../testing/center/testBench';
import { stateColor } from '../words';

jest.mock('react-native-webview', () => jest.requireActual('../../testing/webviewMock'));
jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }));
jest.mock('react-native-reanimated', () => ({ __esModule: true, ...jest.requireActual('react-native-reanimated'), useReducedMotion: jest.fn(() => false) }));

jest.mock('../words', () => {
  const actual = jest.requireActual('../words');
  return { ...actual, stateColor: jest.fn(actual.stateColor) };
});

const drawnCards = jest.mocked(stateColor);
const reducedMotion = Reanimated.useReducedMotion as jest.Mock;
const MINUTE = 60_000;

inThisLayout();

let back: ReturnType<typeof fakeBack>;
let stop: (() => void) | null = null;
beforeEach(() => {
  back = fakeBack();
  reducedMotion.mockReturnValue(false);
});
afterEach(async () => {
  await act(async () => stop?.());
  stop = null;
  back.restore();
  resetLanguageForTest();
  await restoreWindow();
});

const ago = (minutes: number) => Date.now() - minutes * MINUTE - 1000;
const s = (id: string, title: string, state: string, minutes: number, over: Partial<SessionEntry> = {}): SessionEntry => ({ id, title, cwd: '/home/me/shop', state, since: ago(minutes), ...over });

const BOX = () => [
  s('new', 'Pick a color', 'waiting', 2),
  s('old', 'Approve the plan', 'waiting', 90, { cwd: '/home/me/docs' }),
  s('bad', 'Broke the build', 'error', 5, { error: 'npm test failed\nexit 1' }),
  s('busy', 'Write the notes', 'working', 1),
  s('calm', 'Quiet one', 'idle', 30),
  s('nap', 'Sleepy one', 'idle', 300, { hibernated: true }),
];

interface Setup {
  box?: SessionEntry[];
  lap?: SessionEntry[] | null;
  tabs?: TabStore;
  refuse?: string[];
}

async function center({ box = BOX(), lap = [], tabs, refuse }: Setup = {}) {
  const transport = new FakeTransport({ schedule: (fn) => queueMicrotask(fn) });
  const host = transport.addHost('box', 47471, new FakeHost({ sessions: box, refuseCommands: refuse, folders: { '/home/me': [{ name: 'shop', dir: true, repo: true }], '/home/me/shop': [] } }));
  const laptop = new FakeHost({ sessions: lap ?? [] });
  transport.addHost('lap', 47471, laptop);
  if (lap === null) laptop.reachable = false;
  const store = await MachineStore.load(new MemoryStorage());
  const boxId = (await store.add({ name: 'Workstation', address: 'box' })).id;
  const lapId = (await store.add({ name: 'Laptop', address: 'lap' })).id;
  const fleet = new Fleet({ store, transport });
  fleet.start();
  stop = () => fleet.stop();
  await pump();
  const mounted = await mountShell(fleet, tabs);
  await pump();
  const change = async (id: string, over: Partial<SessionEntry> | null) => {
    await act(async () => host.setSessions(host.sessions.flatMap((e) => (e.id !== id ? [e] : over ? [{ ...e, ...over }] : []))));
    await pump();
  };
  const prompts = () => transport.sent('request').filter((m) => (m.command as RelayMessage).type === 'prompt').map((m) => [m.session, (m.command as RelayMessage).message]);
  const holdRequests = () => {
    const conn = transport.connections.find((c) => c.host === 'box')!;
    const handle = conn.onSend!;
    const held: RelayMessage[] = [];
    conn.onSend = (m) => (m.type === 'request' ? void held.push(m) : handle(m));
    return async () => {
      conn.onSend = handle;
      await act(async () => held.splice(0).forEach(handle));
      await pump();
    };
  };
  return { ...mounted, host, laptop, transport, fleet, boxId, lapId, change, prompts, holdRequests };
}

const home = () => screen.getByTestId('home');
const press = async (target: Parameters<typeof fireEvent.press>[0]) => {
  await fireEvent.press(target);
  await pump();
};
const names = (testID: string) => within(home()).queryAllByTestId(testID).map((r) => r.props.accessibilityLabel as string);
const field = () => within(home()).getByTestId('center-field');
const target = () => within(home()).getByTestId('center-target');
const send = () => within(home()).getByRole('button', { name: 'Send' });
const box = (name: string) => within(home()).getAllByTestId('center-machine').find((b) => b.props.accessibilityLabel === name)!;
const cards = (name: string) => within(box(name)).queryAllByTestId('center-card').map((c) => c.props.accessibilityLabel as string);
const card = (title: string) => within(home()).getAllByTestId('center-card').find((c) => (c.props.accessibilityLabel as string).startsWith(title))!;
const asks = (title: string) => within(home()).getAllByTestId('center-asks').find((c) => (c.props.accessibilityLabel as string).includes(title))!;
const panel = () => within(home()).getByTestId('center-panel');
const search = () => within(home()).getByLabelText('Find a session');
const note = () => within(home()).queryByTestId('center-note');
const sheet = () => screen.getByLabelText('Who you are talking to sheet');
const choices = () => within(sheet()).getAllByTestId('center-recipient').map((r) => r.props.accessibilityLabel as string);

describe('the Command center with sessions in every state', () => {
  wideIt('counts them in one line, in words', async () => {
    await center();
    expect(within(home()).getByTestId('center-totals')).toHaveTextContent('2 need you · 1 failed · 1 working · 1 idle · 1 asleep');
    expect(home().props.accessibilityLabel).toBe('Command center');
  });

  it('lists who needs you from the oldest, numbered, with how long each waits', async () => {
    await center();
    if (WIDE) expect(within(home()).getByText('2 sessions need you')).toBeTruthy();
    expect(names('center-asks')).toEqual(['1. Approve the plan, Workstation · docs, 1h', '2. Pick a color, Workstation · shop, 2m']);
  });

  wideIt('says that nobody does, and shows no empty group', async () => {
    await center({ box: [s('calm', 'Quiet one', 'idle', 30)] });
    expect(within(home()).getByText('No session needs you')).toBeTruthy();
    expect(names('center-asks')).toEqual([]);
    expect(within(home()).queryByText(/FAILED|FINISHED/)).toBeNull();
  });

  it('claims nothing of the ones on a machine out of reach', async () => {
    const env = await center({ box: [], lap: [s('l1', 'Migrate the data', 'waiting', 3)] });
    expect(names('center-asks')).toHaveLength(1);
    env.laptop.reachable = false;
    await act(async () => env.laptop.dropAll());
    await pump();
    if (WIDE) expect(within(home()).getByText('No open session needs you')).toBeTruthy();
    expect(names('center-asks')).toEqual([]);
    expect(within(box('Laptop')).getByText('Connecting')).toBeTruthy();
    expect(cards('Laptop')).toEqual([]);
    expect(within(box('Laptop')).getByText('1 not reachable')).toBeTruthy();
  });

  wideIt('says why one failed, and shows three of them and the rest behind a row', async () => {
    await center({ box: ['One', 'Two', 'Three', 'Four', 'Five'].map((title, i) => s(`f${i}`, title, 'error', i + 1, { error: 'rate limited' })) });
    expect(names('center-failed')).toEqual(['One', 'Two', 'Three'].map((title) => `${title}, Workstation · shop, failed, rate limited`));
    await press(within(home()).getByRole('button', { name: '2 more' }));
    expect(names('center-failed')).toHaveLength(5);
    expect(within(home()).queryByRole('button', { name: /more$/ })).toBeNull();
  });
});

describe('a session that finished', () => {
  phoneIt('is to review on its card while it hasn’t been opened, and opening it takes it off', async () => {
    const env = await center({ box: [s('busy', 'Write the notes', 'working', 1)] });
    await env.change('busy', { state: 'idle' });
    expect(within(home()).getByRole('button', { name: 'Done: 1' })).toBeTruthy();
    expect(cards('Workstation')).toEqual([expect.stringMatching(/^Write the notes, shop, done/)]);
    await press(card('Write the notes'));
    await press(within(panel()).getByRole('button', { name: 'Open session' }));
    await act(async () => env.store.activate(null));
    await pump();
    expect(cards('Workstation')).toEqual([]);
    expect(within(home()).getByRole('button', { name: 'Done: 0' })).toBeTruthy();
  });

  wideIt('shows while it hasn’t been opened, and opening it takes it off', async () => {
    const env = await center({ box: [s('busy', 'Write the notes', 'working', 1)] });
    await env.change('busy', { state: 'idle' });
    expect(within(home()).getByText('1 DONE')).toBeTruthy();
    expect(names('center-finished')).toEqual(['Write the notes, Workstation · shop, done']);
    expect(env.center.attention.snapshot().finished).toEqual([tabKey(env.boxId, 'busy')]);
    await press(within(home()).getByTestId('center-finished'));
    await press(within(panel()).getByRole('button', { name: 'Open session' }));
    expect(env.store.snapshot().active).toBe(tabKey(env.boxId, 'busy'));
    await act(async () => env.store.activate(null));
    await pump();
    expect(names('center-finished')).toEqual([]);
  });

  it('is known when it ended while another tab was on screen, and not when its own was', async () => {
    const tabs = await TabStore.load(new MemoryStorage());
    const env = await center({ box: [s('busy', 'Write the notes', 'working', 1), s('mine', 'On screen', 'working', 1)], tabs });
    await act(async () => tabs.open({ machineId: env.boxId, sessionId: 'mine', title: 'On screen' }));
    await env.change('busy', { state: 'idle' });
    await env.change('mine', { state: 'idle' });
    await act(async () => tabs.activate(null));
    await pump();
    if (WIDE) expect(names('center-finished')).toEqual(['Write the notes, Workstation · shop, done']);
    else expect(cards('Workstation').map((c) => c.split(',').slice(0, 3).join())).toEqual(['Write the notes, shop, done']);
  });
});

describe('Later', () => {
  it('moves one to the end until it asks something new, with Undo', async () => {
    const env = await center();
    const order = () => names('center-asks').map((n) => n.replace(/^\d\. |,.*/g, ''));
    await press(asks('Approve the plan'));
    await press(within(panel()).getByRole('button', { name: 'Later' }));
    expect(order()).toEqual(['Pick a color', 'Approve the plan']);
    expect(note()).toHaveTextContent(/^“Approve the plan” waits for later\./);
    await press(within(home()).getByRole('button', { name: 'Undo' }));
    expect(order()).toEqual(['Approve the plan', 'Pick a color']);
    expect(note()).toBeNull();
    await press(asks('Approve the plan'));
    await press(within(panel()).getByRole('button', { name: 'Later' }));
    await env.change('old', { since: ago(3) });
    expect(order()).toEqual(['Approve the plan', 'Pick a color']);
  });
});

describe('the box of each machine', () => {
  it('says its name, sessions and connection, with cards for what goes on and one line for the rest', async () => {
    await center({ lap: null });
    expect(names('center-machine')).toEqual(['Workstation', 'Laptop']);
    expect(within(box('Workstation')).getByText('6 sessions')).toBeTruthy();
    expect(within(box('Workstation')).getByText('Connected')).toBeTruthy();
    expect(within(box('Laptop')).getByText('Unreachable')).toBeTruthy();
    expect(cards('Workstation')).toEqual([
      'Pick a color, shop, needs you, 2m, 2 of 2 for you',
      'Approve the plan, docs, needs you, 1h, 1 of 2 for you',
      `Broke the build, shop, failed, 5m${WIDE ? '' : ', npm test failed'}`,
      'Write the notes, shop, working, 1m',
    ]);
    expect(within(box('Workstation')).queryByText('Quiet one')).toBeNull();
    const fold = within(box('Workstation')).getByRole('button', { name: '1 idle · 1 asleep' });
    expect(fold.props.accessibilityState).toMatchObject({ expanded: false });
    await press(fold);
    expect(names('center-folded')).toEqual(['Quiet one, shop, idle, 30m', 'Sleepy one, shop, asleep, 5h']);
    expect(within(box('Workstation')).getByRole('button', { name: '1 idle · 1 asleep' }).props.accessibilityState).toMatchObject({ expanded: true });
  });

  phoneIt('keeps a chosen idle one in its line, so nothing moves under its sheet', async () => {
    await center();
    await press(within(box('Workstation')).getByRole('button', { name: '1 idle · 1 asleep' }));
    await press(within(home()).getAllByTestId('center-folded')[0]);
    expect(within(panel()).getByRole('header', { name: 'Quiet one' })).toBeTruthy();
    await leave();
    expect(names('center-folded')).toHaveLength(2);
  });

  wideIt('gives a chosen idle one a card, and folds it again', async () => {
    await center();
    await press(within(box('Workstation')).getByRole('button', { name: '1 idle · 1 asleep' }));
    await press(within(home()).getAllByTestId('center-folded')[0]);
    expect(card('Quiet one').props.accessibilityState).toMatchObject({ selected: true });
    expect(names('center-folded')).toEqual(['Sleepy one, shop, asleep, 5h']);
    await press(card('Quiet one'));
    expect(names('center-folded')).toHaveLength(2);
  });

  it('tries the connection of one out of reach again at once, and only there', async () => {
    const env = await center({ lap: null });
    const again = () => within(home()).queryByRole('button', { name: 'Try to connect to Laptop again' });
    const dials = () => env.transport.connections.filter((conn) => conn.host === 'lap').length;
    expect(within(home()).queryByRole('button', { name: /Workstation again/ })).toBeNull();
    const before = dials();
    await press(again()!);
    expect(dials()).toBe(before + 1);
    expect(again()!.props.accessibilityState).toMatchObject({ busy: true, disabled: true });
    env.laptop.reachable = true;
    await act(async () => void (await new Promise((done) => setTimeout(done, 1600))));
    expect(again()!.props.accessibilityState).toMatchObject({ busy: false, disabled: false });
    await press(again()!);
    expect(again()).toBeNull();
    expect(within(box('Laptop')).getByText('Connected')).toBeTruthy();
  });

  it('draws a long list a part at a time', async () => {
    await center({ box: Array.from({ length: 70 }, (_, i) => s(`i${i}`, `Idle ${i}`, 'idle', i + 1)) });
    await press(within(box('Workstation')).getByRole('button', { name: '70 idle' }));
    expect(names('center-folded')).toHaveLength(30);
    await press(within(box('Workstation')).getByRole('button', { name: '40 more' }));
    expect(names('center-folded')).toHaveLength(60);
  });
});

describe('a machine that lists its sessions again', () => {
  it('draws only the card that changed', async () => {
    const env = await center();
    drawnCards.mockClear();
    await env.change('busy', { title: 'Write more notes' });
    expect(card('Write more notes')).toBeTruthy();
    expect(drawnCards).toHaveBeenCalledTimes(1);
    drawnCards.mockClear();
    await env.change('busy', {});
    expect(drawnCards).not.toHaveBeenCalled();
  });
});

describe('the search', () => {
  it('has a line height of its own on iOS, where a reused field keeps the last one’s', async () => {
    await center();
    const { fontSize, lineHeight } = StyleSheet.flatten(search().props.style);
    expect(lineHeight).toBeCloseTo(fontSize * 1.2);
  });

  it('reaches folded sessions by title, folder or machine, and clears', async () => {
    await center({ lap: [s('l1', 'Índice', 'idle', 4, { cwd: '/srv/api' })] });
    const found = async (text: string) => {
      await fireEvent.changeText(search(), text);
      return names('center-card').map((n) => n.split(',')[0]);
    };
    expect(await found('sleepy')).toEqual(['Sleepy one']);
    expect(await found('DOCS')).toEqual(['Approve the plan']);
    expect(await found('laptop')).toEqual(['Índice']);
    expect(await found('indice')).toEqual(['Índice']);
    expect(await found('zzzz')).toEqual([]);
    expect(within(home()).getByText('Nothing matches “zzzz”')).toBeTruthy();
    await press(within(home()).getByRole('button', { name: 'Show all sessions' }));
    expect(search().props.value).toBe('');
    expect(names('center-machine')).toEqual(['Workstation', 'Laptop']);
  });
});

describe('a chosen session', () => {
  wideIt('says what is going on there and opens as a tab', async () => {
    const env = await center();
    await press(card('Broke the build'));
    expect(target().props.accessibilityLabel).toBe('Broke the build · Workstation · shop');
    expect(field().props.placeholder).toBe('Write to “Broke the build”');
    expect(within(panel()).getByText('Workstation · shop')).toBeTruthy();
    expect(within(panel()).getByText('failed · 5m')).toBeTruthy();
    expect(within(panel()).getByText('npm test failed\nexit 1')).toBeTruthy();
    expect(within(panel()).queryByRole('button', { name: 'Later' })).toBeNull();
    expect(env.store.snapshot().tabs).toEqual([]);
    await press(within(panel()).getByRole('button', { name: 'Open session' }));
    expect(env.store.snapshot().active).toBe(tabKey(env.boxId, 'bad'));
    expect(screen.queryByTestId('home')).toBeNull();
  });

  phoneIt('that waits says only that, with its place in the line, Open session and Later', async () => {
    await center();
    await press(asks('Pick a color'));
    expect(within(panel()).getByText('2 of 2 for you')).toBeTruthy();
    expect(within(panel()).getByText('Workstation · shop · needs you · 2m')).toBeTruthy();
    expect(within(panel()).getByText('Open it to read it and answer, or write to it below.')).toBeTruthy();
    expect(within(panel()).getByRole('button', { name: 'Open session' })).toBeTruthy();
    expect(within(panel()).getByRole('button', { name: 'Later' })).toBeTruthy();
    await leave();
    expect(names('center-asks')).toHaveLength(2);
  });

  wideIt('that waits says only that, with its place in the list, Open session and Later', async () => {
    await center();
    await press(asks('Pick a color'));
    expect(within(panel()).getByText('2 of 2 for you · 2m')).toBeTruthy();
    expect(within(panel()).getByText('Open it to read it and answer, or write to it above.')).toBeTruthy();
    expect(within(panel()).getByRole('button', { name: 'Open session' })).toBeTruthy();
    expect(within(panel()).getByRole('button', { name: 'Later' })).toBeTruthy();
    expect(names('center-asks')).toEqual([]);
    await press(within(panel()).getByRole('button', { name: 'See all 2' }));
    expect(names('center-asks')).toHaveLength(2);
  });

  wideIt('chosen again leaves nobody chosen', async () => {
    await center();
    await press(card('Write the notes'));
    expect(field().props.placeholder).toBe('Write to “Write the notes”');
    await press(card('Write the notes'));
    expect(field().props.placeholder).toBe('Give it a goal or ask what is going on');
    expect(target().props.accessibilityLabel).toMatch(/^New session in /);
  });

  it('says when its machine is out of reach, and takes no message', async () => {
    const env = await center();
    await press(card('Write the notes'));
    await fireEvent.changeText(field(), 'Go on');
    env.host.reachable = false;
    await act(async () => env.host.dropAll());
    await pump();
    expect(within(panel()).getByText('Its machine is out of reach.')).toBeTruthy();
    await press(send());
    expect(note()).toHaveTextContent('Its machine is out of reach. Your message is still here.');
    expect(field().props.value).toBe('Go on');
  });
});

describe('a session closed anywhere', () => {
  it('leaves the cards, the list, the recipients and the search at once', async () => {
    const env = await center();
    await env.change('old', null);
    expect(names('center-asks')).toEqual(['1. Pick a color, Workstation · shop, 2m']);
    expect(cards('Workstation').some((c) => c.startsWith('Approve'))).toBe(false);
    await press(target());
    expect(choices().some((c) => c.startsWith('Approve'))).toBe(false);
    await env.change('busy', { closed: true });
    expect(choices().some((c) => c.startsWith('Write the notes'))).toBe(false);
    await fireEvent.changeText(search(), 'approve');
    expect(names('center-card')).toEqual([]);
  });

  it('while chosen offers its text apart from the field, with nobody chosen', async () => {
    const env = await center();
    await press(card('Write the notes'));
    await fireEvent.changeText(field(), 'Half a thought');
    await env.change('busy', null);
    expect(target().props.accessibilityLabel).toMatch(/^New session/);
    expect(field().props.value).toBe('');
    expect(within(screen.getByTestId('draft-offer')).getByText('Half a thought')).toBeTruthy();
    expect(note()).toHaveTextContent('The session “Write the notes” closed.');
    expect(names('center-asks')).toHaveLength(2);
  });
});

describe('a card with little room', () => {
  it('shortens the folder first, never the state and how long it waits', async () => {
    await center();
    const words = within(card('Pick a color'));
    const folder = words.getByText('shop');
    const state = words.getByText(' · needs you · 2m');
    expect(folder.props.numberOfLines).toBe(1);
    expect(StyleSheet.flatten(folder.props.style)).toMatchObject({ flexShrink: 1 });
    expect(StyleSheet.flatten(state.props.style)).toMatchObject({ flexShrink: 0 });
  });

  it('starts with the state when the session has no folder', async () => {
    await center({ box: [s('new', 'Pick a color', 'waiting', 2, { cwd: undefined })] });
    expect(within(card('Pick a color')).getByText('needs you · 2m')).toBeTruthy();
  });
});

describe('the field', () => {
  it('writes to the chosen session without opening it', async () => {
    const env = await center();
    await press(card('Broke the build'));
    await fireEvent.changeText(field(), 'Try again');
    const release = env.holdRequests();
    await press(send());
    expect(field().props).toMatchObject({ value: 'Try again', editable: false });
    expect(send().props.accessibilityState).toMatchObject({ disabled: true });
    expect(note()).toHaveTextContent('Sending…');
    await release();
    expect(field().props).toMatchObject({ value: '', editable: true });
    expect(note()).toHaveTextContent(/^Sent to “Broke the build”/);
    expect(env.prompts()).toEqual([['bad', 'Try again']]);
    expect(env.store.snapshot()).toMatchObject({ tabs: [], active: null });
    expect(home()).toBeTruthy();
  });

  wideIt('keeps one height for the line of counts and for what came of a message', async () => {
    await center();
    const height = () => StyleSheet.flatten(within(home()).getByTestId('center-note-place').props.style).height;
    const before = height();
    expect(before).toBeGreaterThanOrEqual(32);
    await press(card('Broke the build'));
    await fireEvent.changeText(field(), 'Try again');
    await press(send());
    expect(within(within(home()).getByTestId('center-note-place')).getByTestId('center-note')).toBeTruthy();
    expect(height()).toBe(before);
  });

  it('says that a question still waits after writing to who asks', async () => {
    const env = await center();
    await act(async () => void env.host.conversation('new').command({ type: 'prompt', message: 'x' }));
    await env.change('new', { state: 'waiting' });
    await press(asks('Pick a color'));
    await fireEvent.changeText(field(), 'Any will do');
    await press(send());
    expect(note()).toHaveTextContent(/^Sent to “Pick a color”\. Its question still waits for your answer\./);
  });

  it.each([
    ['es', 'Elige un color', 'Enviar', 'Enviado a “Elige un color”. Su pregunta sigue esperando tu respuesta.'],
    ['en', 'Which color?', 'Send', 'Sent to “Which color?” Its question still waits for your answer.'],
  ] as const)('separates its two sentences with one mark (%s, %s)', async (language, title, button, says) => {
    setLanguageForTest(language);
    const env = await center();
    await act(async () => void env.host.conversation('new').command({ type: 'prompt', message: 'x' }));
    await env.change('new', { state: 'waiting', title });
    await press(asks(title));
    await fireEvent.changeText(field(), 'Any will do');
    await press(within(home()).getByRole('button', { name: button }));
    expect(note()).toHaveTextContent(says, { exact: false });
  });

  it('with nobody chosen starts a session in the folder it names, and opens it from the note', async () => {
    const env = await center({ box: [s('calm', 'Quiet one', 'idle', 30)] });
    expect(target().props.accessibilityLabel).toBe('New session in shop · Workstation');
    expect(send().props.accessibilityState).toMatchObject({ disabled: true });
    await fireEvent.changeText(field(), 'Plan the redesign');
    await press(send());
    expect(env.transport.sent('open').map((m) => m.cwd)).toEqual(['/home/me/shop']);
    expect(env.prompts()).toEqual([['fake-1', 'Plan the redesign']]);
    expect(field().props.value).toBe('');
    expect(note()).toHaveTextContent(/^Sent to a new session in shop/);
    await press(within(note()!).getByRole('button', { name: 'Open session' }));
    expect(env.store.snapshot().active).toBe(tabKey(env.boxId, 'fake-1'));
  });

  it('sends once with a double tap', async () => {
    const env = await center();
    await press(card('Broke the build'));
    await fireEvent.changeText(field(), 'Once');
    const release = env.holdRequests();
    await fireEvent.press(send());
    await fireEvent.press(send());
    await release();
    expect(env.prompts()).toEqual([['bad', 'Once']]);
  });

  it('sends nothing when who gets it changed under the finger', async () => {
    const env = await center();
    await press(card('Write the notes'));
    await fireEvent.changeText(field(), 'For the notes only');
    await fireEvent(home(), 'touchStart');
    await env.change('busy', null);
    await press(send());
    await fireEvent(home(), 'touchEnd');
    await pump();
    expect(env.prompts()).toEqual([]);
    expect(env.transport.sent('open')).toEqual([]);
    expect(field().props.value).toBe('');
    expect(within(screen.getByTestId('draft-offer')).getByText('For the notes only')).toBeTruthy();
  });

  it('keeps what is written with each recipient, also after leaving the screen', async () => {
    const env = await center();
    await fireEvent.changeText(field(), 'A new thing');
    await press(card('Write the notes'));
    expect(field().props.value).toBe('');
    await fireEvent.changeText(field(), 'For the notes');
    await leave();
    await press(card('Broke the build'));
    expect(field().props.value).toBe('');
    await leave();
    await press(card('Write the notes'));
    expect(field().props.value).toBe('For the notes');
    await act(async () => env.store.open({ machineId: env.boxId, sessionId: 'calm', title: 'Quiet one' }));
    await pump();
    expect(screen.queryByTestId('home')).toBeNull();
    await act(async () => env.store.activate(null));
    await pump();
    const chooseTheNotes = async () => {
      if (WIDE) return press(card('Write the notes'));
      await press(target());
      await press(within(sheet()).getByRole('button', { name: /^Write the notes/ }));
    };
    if (!WIDE) {
      expect(field().props.value).toBe('A new thing');
      await chooseTheNotes();
    }
    expect(field().props.value).toBe('For the notes');
    expect(target().props.accessibilityLabel).toBe('Write the notes · Workstation · shop');
    await chooseTheNotes();
    expect(field().props.value).toBe('A new thing');
  });

  it('left while a message fails has it in that session’s composer', async () => {
    const env = await center({ refuse: ['prompt'] });
    await press(card('Broke the build'));
    await fireEvent.changeText(field(), 'Try again');
    const release = env.holdRequests();
    await press(send());
    await press(within(panel()).getByRole('button', { name: 'Open session' }));
    expect(screen.queryByTestId('home')).toBeNull();
    expect(screen.getByLabelText('Message to the agent').props.value).toBe('');
    await release();
    expect(screen.getByLabelText('Message to the agent').props.value).toBe('Try again');
    expect(env.prompts()).toHaveLength(1);
    appChats().chat(chatKey('box:47471', 'bad')).clear();
  });
});

describe('the text of the chosen session', () => {
  it('shows what its queue gives back while the field is there', async () => {
    const env = await center();
    await press(card('Write the notes'));
    await fireEvent.changeText(field(), 'Mine');
    await act(async () => appChats().chat(chatKey('box:47471', 'busy')).giveBack({ text: 'Queued', images: [], notes: ['It came back'] }));
    expect(field().props.value).toBe('Queued\n\nMine');
    expect(note()).toHaveTextContent('It came back');
    expect(env.prompts()).toEqual([]);
    appChats().chat(chatKey('box:47471', 'busy')).clear();
  });
});

describe('the sheet of who gets it', () => {
  it('has the sessions within reach, the known folders and the form for any other', async () => {
    const env = await center({ lap: [s('l1', 'Index the tokens', 'idle', 4, { cwd: '/srv/ui' })] });
    await press(target());
    expect(choices()).toEqual([
      'Pick a color, Workstation · shop, needs you',
      'Approve the plan, Workstation · docs, needs you',
      'Broke the build, Workstation · shop, failed',
      'Write the notes, Workstation · shop, working',
      'Quiet one, Workstation · shop, idle',
      'Sleepy one, Workstation · shop, asleep',
      'Index the tokens, Laptop · ui, idle',
      'New session in shop, Workstation',
      'New session in docs, Workstation',
      'New session in ui, Laptop',
    ]);
    await press(within(sheet()).getByRole('button', { name: 'New session in ui, Laptop' }));
    expect(screen.queryByLabelText('Who you are talking to sheet')).toBeNull();
    expect(target().props.accessibilityLabel).toBe('New session in ui · Laptop');
    await fireEvent.changeText(field(), 'Look around');
    await press(send());
    expect(env.transport.connections.find((c) => c.host === 'lap')!.sent.filter((m) => m.type === 'open')).toMatchObject([{ cwd: '/srv/ui' }]);
  });

  it('chooses a session, marks it, and chosen again there leaves nobody', async () => {
    await center();
    await press(target());
    await press(within(sheet()).getByRole('button', { name: /^Quiet one/ }));
    expect(field().props.placeholder).toBe('Write to “Quiet one”');
    await press(target());
    const row = within(sheet()).getByRole('button', { name: /^Quiet one/ });
    expect(row.props.accessibilityState).toMatchObject({ selected: true });
    await press(row);
    expect(target().props.accessibilityLabel).toMatch(/^New session/);
  });

  it('“Choose a folder” opens the New session form with the text, and Home brings it back', async () => {
    await center();
    await fireEvent.changeText(field(), 'Somewhere else');
    await press(target());
    await press(within(sheet()).getByRole('button', { name: 'Choose a folder' }));
    const first = screen.getByLabelText('First message');
    expect(first.props.value).toBe('Somewhere else');
    await fireEvent.changeText(first, 'Somewhere else entirely');
    await press(screen.getByRole('button', { name: 'Command center' }));
    expect(field().props.value).toBe('Somewhere else entirely');
  });

  it('opens by itself when there is no folder to start in', async () => {
    const env = await center({ box: [] });
    await fireEvent.changeText(field(), 'Hello');
    await press(send());
    expect(within(sheet()).getByRole('button', { name: 'Choose a folder' })).toBeTruthy();
    expect(env.transport.sent('open')).toEqual([]);
    expect(field().props.value).toBe('Hello');
  });
});

describe('on a wide screen', () => {
  const measure = async (width: number) => {
    await fireEvent(home(), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width, height: 800 } } });
  };

  it('keeps a card its own height beside a session with subagents', async () => {
    await setWindow(1300);
    await center();
    await measure(880);
    expect(StyleSheet.flatten(card('Approve the plan').props.style).flexGrow).toBeUndefined();
  });

  it('has the map beside the panel from 880 dp, and one column under it', async () => {
    await setWindow(1300);
    await center();
    await measure(880);
    expect(StyleSheet.flatten(within(home()).getByTestId('center-side').props.style)).toMatchObject({ width: 400 });
    expect(within(within(home()).getByTestId('center-side')).getByText('2 sessions need you')).toBeTruthy();
    await fireEvent.changeText(search(), 'sleepy');
    await measure(879);
    expect(within(home()).queryByTestId('center-side')).toBeNull();
    expect(search().props.value).toBe('sleepy');
  });
});

describe('under a finger that is pressing', () => {
  it('nothing moves until it lifts', async () => {
    const env = await center();
    await fireEvent(home(), 'touchStart');
    await env.change('old', null);
    expect(names('center-asks')).toHaveLength(2);
    await fireEvent(home(), 'touchEnd');
    await pump();
    expect(names('center-asks')).toHaveLength(1);
  });

  it('moves again when the scroll takes the touch', async () => {
    const env = await center();
    await fireEvent(home(), 'touchStart');
    await env.change('old', null);
    await fireEvent(home(), 'touchCancel');
    await pump();
    expect(names('center-asks')).toHaveLength(1);
  });
});

describe('motion', () => {
  const moving = () => within(home()).queryAllByTestId('center-enter');

  it('brings the panel’s parts in, and nothing with reduced motion', async () => {
    await center();
    expect(moving()).toEqual([]);
    await press(card('Broke the build'));
    expect(moving().length).toBeGreaterThan(0);
  });

  it('is still with reduced motion, and folding is immediate', async () => {
    reducedMotion.mockReturnValue(true);
    await center();
    await press(card('Broke the build'));
    expect(moving()).toEqual([]);
    await leave();
    const fold = () => within(box('Workstation')).getByRole('button', { name: '1 idle · 1 asleep' });
    await press(fold());
    expect(names('center-folded')).toHaveLength(2);
    await press(fold());
    expect(names('center-folded')).toEqual([]);
  });
});

describe('in Spanish', () => {
  it('says all of it with the desktop’s words', async () => {
    setLanguageForTest('es');
    await center();
    expect(home().props.accessibilityLabel).toBe('Command center');
    if (WIDE) expect(within(home()).getByTestId('center-totals')).toHaveTextContent('2 te necesitan · 1 con error · 1 trabajando · 1 sin actividad · 1 en reposo');
    if (WIDE) expect(within(home()).getByText('2 sesiones te necesitan')).toBeTruthy();
    expect(field().props.placeholder).toBe('Dale un objetivo o pregunta qué está pasando');
    await press(within(home()).getAllByTestId('center-asks')[0]);
    expect(within(panel()).getByText(WIDE ? '1 de 2 para ti · 1 h' : '1 de 2 para ti')).toBeTruthy();
    expect(within(panel()).getByRole('button', { name: 'Más tarde' })).toBeTruthy();
    expect(within(panel()).getByRole('button', { name: 'Abrir la sesión' })).toBeTruthy();
  });
});
