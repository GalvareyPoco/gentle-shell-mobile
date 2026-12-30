import { act, fireEvent, screen, within } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { followConversation } from '../../conversation/follow';
import { resetLanguageForTest, setLanguageForTest } from '../../i18n/store';
import { Fleet } from '../../machines/fleet';
import { MachineStore, MemoryStorage } from '../../machines/store';
import { RETRY_MS } from '../../relay/client';
import type { FakeAsk } from '../../relay/fakeConversation';
import { FakeHost, FakeTransport } from '../../relay/fakeTransport';
import type { RelayMessage, SessionEntry } from '../../relay/protocol';
import { fakeBack } from '../../testing/shell/testBack';
import { mountShell } from '../../testing/shell/testShell';
import { restoreWindow } from '../../testing/shell/testWindow';
import { tabKey } from '../../state/tabs';
import { FakeClock } from '../../testing/fakeClock';
import { pump } from '../../testing/relayHarness';

import { CARDS_HELLO, inThisLayout, WIDE } from '../../testing/center/testBench';

jest.mock('react-native-webview', () => jest.requireActual('../../testing/webviewMock'));
jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }));

inThisLayout();

const [WHERE, DONDE] = WIDE ? ['above', 'arriba'] : ['below', 'abajo'];

let back: ReturnType<typeof fakeBack>;
let stop: (() => void) | null = null;
let now = 1_800_000_000_000;
beforeEach(() => {
  back = fakeBack();
  jest.spyOn(Date, 'now').mockImplementation(() => now);
});
afterEach(async () => {
  await act(async () => stop?.());
  stop = null;
  back.restore();
  resetLanguageForTest();
  await restoreWindow();
  jest.restoreAllMocks();
});

const later = (ms: number) => {
  now += ms;
};
const minutesAgo = (minutes: number) => now - minutes * 60_000 - 1000;
const s = (id: string, title: string, state = 'idle', over: Partial<SessionEntry> = {}): SessionEntry => ({ id, title, cwd: '/home/me/shop', state, since: minutesAgo(1), ...over });

const COLOR: FakeAsk = {
  id: 'q1',
  method: 'select',
  title: 'Which color?',
  options: ['Red', 'Blue', 'Type something.'],
  own: 'Type something.',
  details: { number: 1, of: 2, descriptions: { Red: 'Warm', Blue: 'Cold' }, context: { happening: 'It draws the button', risk: 'Low contrast' } },
};
const PLAIN: FakeAsk = { id: 'q1', method: 'select', title: 'Which color?', options: ['Red', 'Blue'] };
const LINE: FakeAsk = { id: 'q1', method: 'input', title: 'What name?' };
const SURE: FakeAsk = { id: 'q1', method: 'confirm', title: 'Run it?', message: 'rm -rf dist' };

type Asks = Record<string, FakeAsk[]>;

async function center(box: Asks, { lap = {}, extras = true, more = [], cards = false }: { lap?: Asks; extras?: boolean; more?: SessionEntry[]; cards?: boolean } = {}) {
  const clock = new FakeClock();
  const transport = new FakeTransport({ schedule: (fn) => queueMicrotask(fn) });
  const add = (name: string, asks: Asks, others: SessionEntry[]) => {
    const host = transport.addHost(name, 47471, new FakeHost({ extras, hello: cards ? CARDS_HELLO : undefined, sessions: [...Object.keys(asks).map((id) => s(id, `Session ${id}`)), ...others] }));
    let minutes = 9;
    for (const [id, list] of Object.entries(asks)) host.conversation(id).ask(...list.map((ask) => ({ asked: minutesAgo(minutes--), ...ask })));
    return host;
  };
  const host = add('box', box, more);
  const laptop = add('lap', lap, []);
  const store = await MachineStore.load(new MemoryStorage());
  const boxId = (await store.add({ name: 'Workstation', address: 'box' })).id;
  await store.add({ name: 'Laptop', address: 'lap' });
  const fleet = new Fleet({ store, transport, clock });
  fleet.start();
  stop = () => fleet.stop();
  await pump();
  const mounted = await mountShell(fleet);
  await pump();
  later(1000);
  const answers = (id = 'a', from = host) => from.conversation(id).answers.map((answer) => answer.payload);
  const reconnect = async () => {
    await act(async () => host.dropAll());
    await pump();
    const away = within(panel()).queryByText('Its machine is out of reach.');
    await act(async () => clock.advance(RETRY_MS));
    await pump();
    return away;
  };
  return { ...mounted, fleet, transport, host, laptop, boxId, answers, reconnect };
}

const home = () => screen.getByTestId('home');
const panel = () => within(home()).getByTestId('center-panel');
const field = () => within(home()).getByTestId('center-field');
const note = () => within(home()).queryByTestId('center-note');
const button = (name: string | RegExp) => within(home()).getByRole('button', { name });
const inPanel = (name: string | RegExp) => within(panel()).queryByRole('button', { name });
const options = () => within(panel()).queryAllByTestId('center-option');
const labels = () => options().map((option) => option.props.accessibilityLabel as string);
const option = (label: string) => options().find((o) => (o.props.accessibilityLabel as string).startsWith(label))!;
const press = async (target: Parameters<typeof fireEvent.press>[0]) => {
  await fireEvent.press(target);
  await pump();
};
const open = async (title: string) => {
  await press(within(home()).getAllByTestId('center-asks').find((row) => (row.props.accessibilityLabel as string).includes(title))!);
  later(1000);
};
const down = () => fireEvent(home(), 'touchStart');
const up = async () => {
  await fireEvent(home(), 'touchEnd');
  await pump();
};
const tap = async (find: () => Parameters<typeof fireEvent.press>[0]) => {
  await down();
  await fireEvent.press(find());
  await up();
};
const asker = (name: string) => (WIDE ? within(panel()).queryByText(`${name} · Workstation · shop`) : within(panel()).queryByRole('header', { name }));
const title = (text: string) => within(panel()).queryByRole('header', { name: text });

describe('a question on screen', () => {
  it('shows its title, place in the line, step, context and options with what they mean', async () => {
    await center({ a: [COLOR], b: [SURE] });
    await open('Session a');
    expect(title('Which color?')).toBeTruthy();
    expect(within(panel()).getByText(WIDE ? '1 of 2 for you · 9m' : '1 of 2 for you')).toBeTruthy();
    expect(within(panel()).getByText('Question 1 of 2')).toBeTruthy();
    expect(asker('Session a')).toBeTruthy();
    expect(labels()).toEqual(['Red, Warm', 'Blue, Cold']);
    expect(within(panel()).getByText('It draws the button')).toBeTruthy();
    if (WIDE) {
      expect(within(panel()).queryByText('Low contrast')).toBeNull();
      await press(inPanel('Show more')!);
    }
    expect(within(panel()).getByText('What can go wrong')).toBeTruthy();
    expect(within(panel()).getByText('Low contrast')).toBeTruthy();
    expect(within(panel()).getByText(`Or answer ${WHERE} in your own words.`)).toBeTruthy();
    expect(field().props.placeholder).toBe('Answer “Session a” in your own words');
    expect(button('Answer')).toBeTruthy();
    for (const row of options()) expect(StyleSheet.flatten(typeof row.props.style === 'function' ? row.props.style({ pressed: false }) : row.props.style).minHeight).toBeGreaterThanOrEqual(44);
  });

  it('is read before its options', async () => {
    await center({ a: [COLOR] });
    await open('Session a');
    const drawn = JSON.stringify(screen.toJSON());
    expect(drawn.indexOf('Which color?')).toBeLessThan(drawn.indexOf('Red, Warm'));
  });

  it('goes without what the agent said of it when the server can’t say', async () => {
    const env = await center({ a: [PLAIN] });
    await open('Session a');
    expect(env.transport.sent('request').map((m) => (m.command as RelayMessage).type)).toEqual(['get_session_details']);
    expect(labels()).toEqual(['Red', 'Blue']);
    expect(note()).toBeNull();
  });

  it('shows no control or direction characters, and answers with the option as it came', async () => {
    const env = await center({ a: [{ ...PLAIN, title: 'Delete\u202e it?\u0007', options: ['Y\u202ees', 'No'] }] });
    await open('Session a');
    expect(title('Delete it?')).toBeTruthy();
    await press(option('Yes'));
    expect(env.answers()).toEqual([{ value: 'Y\u202ees' }]);
  });

  it('on a server that doesn’t say it only waits, and nothing is asked of it', async () => {
    const env = await center({ a: [PLAIN] }, { extras: false });
    await open('Session a');
    expect(within(panel()).getByText(`Open it to read it and answer, or write to it ${WHERE}.`)).toBeTruthy();
    expect(options()).toEqual([]);
    expect(env.transport.sent('request')).toEqual([]);
  });
});

describe('each kind of question', () => {
  it('confirm: its message, Yes and No', async () => {
    const env = await center({ a: [SURE], b: [{ ...SURE, title: 'And this?' }] });
    await open('Session a');
    expect(within(panel()).getByText('rm -rf dist')).toBeTruthy();
    await press(inPanel('No')!);
    expect(env.answers('a')).toEqual([{ confirmed: false }]);
    expect(note()).toHaveTextContent('Sent to “Session a”: No');
    await press(inPanel('Yes')!);
    expect(env.answers('b')).toEqual([{ confirmed: true }]);
  });

  it('input: what is written above', async () => {
    const env = await center({ a: [LINE] });
    await open('Session a');
    expect(within(panel()).getByText(`Write your answer ${WHERE}.`)).toBeTruthy();
    await fireEvent.changeText(field(), 'Rosa');
    await press(button('Answer'));
    expect(env.answers()).toEqual([{ value: 'Rosa' }]);
    expect(field().props.value).toBe('');
    expect(note()).toHaveTextContent('Sent to “Session a”: Rosa');
  });

  it('a list with room for one’s own words: its option first, then the words', async () => {
    const env = await center({ a: [COLOR] });
    await open('Session a');
    await fireEvent.changeText(field(), 'Dark green');
    await press(button('Answer'));
    expect(env.answers()).toEqual([{ value: 'Type something.' }, { value: 'Dark green' }]);
  });

  it('a list without it: what is written goes as a message', async () => {
    const env = await center({ a: [PLAIN] });
    await open('Session a');
    expect(within(panel()).getByText(`This question takes one of its options. What you write ${WHERE} goes as a message.`)).toBeTruthy();
    expect(button('Send')).toBeTruthy();
    expect(field().props.placeholder).toBe('Write to “Session a”');
    expect(env.answers()).toEqual([]);
  });

  it.each<[string, Partial<FakeAsk>, string]>([
    ['an editor', { method: 'editor', options: undefined }, 'Only its own tab can take this answer.'],
    ['a method nobody knows', { method: 'slider' }, 'Only its own tab can take this answer.'],
    ['one that was cut', { title: `Which? ${'x'.repeat(1300)}` }, 'Only its own tab can take this answer.'],
  ])('%s: only Open session', async (_, over, says) => {
    const env = await center({ a: [{ ...PLAIN, ...over }] });
    await open('Session a');
    expect(within(panel()).getByText(says)).toBeTruthy();
    expect(options()).toEqual([]);
    await press(inPanel('Open session')!);
    expect(env.store.snapshot().active).toBe(tabKey(env.boxId, 'a'));
  });
});

describe('a list that takes several', () => {
  const SEVERAL: FakeAsk = {
    ...COLOR,
    options: ['[ ] Red', '☐ Blue', 'Done', 'Type something.'],
  };
  const boxes = () => options().map((row) => [row.props.accessibilityLabel, row.props.accessibilityRole, row.props.accessibilityState.checked]);
  const mark = async (label: string) => {
    later(1000);
    await tap(() => option(label));
  };

  it('has a box per option, sends each mark, and its last option ends it', async () => {
    const env = await center({ a: [SEVERAL], b: [PLAIN] });
    await open('Session a');
    expect(boxes()).toEqual([
      ['Red, Warm', 'checkbox', false],
      ['Blue, Cold', 'checkbox', false],
    ]);
    expect(within(panel()).getByText(`This question takes several of its options. Or answer ${WHERE} in your own words.`)).toBeTruthy();
    expect(inPanel('Type something.')).toBeNull();
    await mark('Red');
    expect(env.answers()).toEqual([{ value: '[ ] Red' }]);
    expect(boxes().map(([, , checked]) => checked)).toEqual([true, false]);
    expect(note()).toBeNull();
    await mark('Blue');
    await mark('Red');
    expect(boxes().map(([, , checked]) => checked)).toEqual([false, true]);
    later(1000);
    await tap(() => inPanel('Done')!);
    expect(env.answers()).toEqual([{ value: '[ ] Red' }, { value: '☐ Blue' }, { value: '[x] Red' }, { value: 'Done' }]);
    expect(note()).toHaveTextContent(/Session a.*: Blue$/);
  });

  it('comes again in place, also over words being written, which can still answer it', async () => {
    const env = await center({ a: [{ ...SEVERAL, details: undefined }] });
    await open('Session a');
    await fireEvent.changeText(field(), 'Dark green');
    await mark('Red');
    expect(title('Which color?')).toBeTruthy();
    expect(boxes()[0][2]).toBe(true);
    expect(field().props.value).toBe('Dark green');
    later(1000);
    await press(button('Answer'));
    expect(env.answers()).toEqual([{ value: '[ ] Red' }, { value: 'Type something.' }, { value: 'Dark green' }]);
  });

  it.each([
    ['en', 'Cancel', /: Cancel$/],
    ['en', 'Done', /: Done$/],
    ['es', 'Cancel', /: Cancel$/],
  ] as const)('with more than one ending (%s) says the one that was chosen: %s', async (language, end, says) => {
    setLanguageForTest(language);
    const env = await center({ a: [{ ...PLAIN, options: ['[x] Red', '[ ] Blue', 'Done', 'Cancel'] }] });
    await open('Session a');
    await tap(() => inPanel(end)!);
    expect(env.answers()).toEqual([{ value: end }]);
    expect(note()).toHaveTextContent(says);
  });

  it('says in Spanish too that it takes several and one’s own words', async () => {
    setLanguageForTest('es');
    await center({ a: [SEVERAL] });
    await open('Session a');
    expect(within(panel()).getByText(`Esta pregunta acepta varias de sus opciones. O responde ${DONDE} con tus palabras.`)).toBeTruthy();
  });

  it.each([
    ['en', `This question takes several of its options. What you write ${WHERE} goes as a message.`],
    ['es', `Esta pregunta acepta varias de sus opciones. Lo que escribas ${DONDE} va como mensaje.`],
  ] as const)('without an option for one’s own words says that it takes several (%s)', async (language, says) => {
    setLanguageForTest(language);
    await center({ a: [{ ...PLAIN, options: ['[ ] Red', '[ ] Blue', 'Done'] }] });
    await open('Session a');
    expect(within(panel()).getByText(says)).toBeTruthy();
  });

  it('ended in one’s own words says what was marked and the words, as its agent gets both', async () => {
    const env = await center({ a: [{ ...SEVERAL, options: ['[x] Red', '☑ Blue', '[ ] Green', 'Done', 'Type something.'] }] });
    await open('Session a');
    await fireEvent.changeText(field(), 'Dark green');
    await press(button('Answer'));
    expect(env.answers().at(-1)).toEqual({ value: 'Dark green' });
    expect(note()).toHaveTextContent('Sent to “Session a”: Red, Blue, Dark green');
  });

  it('with nothing to end it is marked here too, as on the desktop', async () => {
    const env = await center({ a: [{ ...PLAIN, options: ['[X] Red', '☑ Blue'] }] });
    await open('Session a');
    await mark('Red');
    expect(env.answers()).toEqual([{ value: '[X] Red' }]);
    expect(boxes().map(([, , checked]) => checked)).toEqual([false, true]);
  });
});

describe('one’s own words for a list, while the list of sessions is late', () => {
  it('never say that the question no longer waits', async () => {
    const env = await center({ a: [COLOR] });
    await open('Session a');
    const conn = env.transport.connections.find((c) => c.host === 'box')!;
    const deliver = conn.deliver.bind(conn);
    const held: RelayMessage[] = [];
    let holding = false;
    conn.deliver = (m) => {
      if (m.type !== 'sessions') return deliver(m);
      if (holding) return void held.push(m);
      deliver(m);
      holding = (m.sessions as SessionEntry[]).some(({ state, question }) => state === 'waiting' && question?.id === 'q1-own');
    };
    const quiet = () => {
      expect(within(home()).queryByText('This question is no longer waiting for an answer.')).toBeNull();
      expect(within(home()).queryByText('It has a question for you now.')).toBeNull();
      expect(title('What name?')).toBeNull();
    };
    await fireEvent.changeText(field(), 'Dark green');
    await press(button('Answer'));
    expect(env.answers()).toHaveLength(2);
    quiet();
    expect(within(panel()).getByText('Waiting for its next question…')).toBeTruthy();
    for (const message of held.splice(0)) {
      await act(async () => deliver(message));
      await pump();
      quiet();
    }
    holding = false;
    await act(async () => env.host.conversation('a').ask({ ...LINE, id: 'q9' }));
    await pump();
    expect(title('What name?')).toBeTruthy();
  });
});

describe('what is said of an option, longer than the details tell', () => {
  const WHOLE = `Warm ${'and bright '.repeat(60)}to the end.`;
  const CUT = `${WHOLE.slice(0, 300)}…`;
  const asked = (options: RelayMessage[], context?: RelayMessage): RelayMessage => ({ role: 'assistant', stopReason: 'toolUse', content: [{ type: 'toolCall', id: 'call-1', name: 'ask_user_choice', arguments: { question: 'Which color?', options, context } }] });
  const long = async (messages: RelayMessage[], over: Partial<FakeAsk> = {}) => {
    const env = await center({ a: [{ ...PLAIN, details: { number: 1, of: 1, descriptions: { Red: CUT, Blue: 'Cold' } }, ...over }] });
    env.host.conversation('a').messages.push(...messages);
    await open('Session a');
    return env;
  };
  const shown = () => within(panel()).getAllByTestId('center-means')[0];

  it('is read whole from the conversation, folded until it is asked for, and that answers nothing', async () => {
    const env = await long([asked([{ label: 'Red', description: WHOLE, value: 'secret-token' }, { label: 'Blue', description: 'Cold' }])]);
    expect(shown()).toHaveTextContent(WHOLE);
    expect(shown().props.numberOfLines).toBeGreaterThan(0);
    await press(inPanel('Show all of it, Red')!);
    expect(shown().props.numberOfLines).toBeUndefined();
    expect(env.answers()).toEqual([]);
    expect(JSON.stringify(screen.toJSON())).not.toContain('secret-token');
    later(1000);
    await tap(() => option('Red'));
    expect(env.answers()).toEqual([{ value: 'Red' }]);
  });

  it('has a bound', async () => {
    await long([asked([{ label: 'Red', description: `${WHOLE}${'x'.repeat(100_000)}` }])]);
    expect(JSON.stringify(screen.toJSON()).length).toBeLessThan(80_000);
    expect(shown()).toHaveTextContent(/…$/);
  });

  it('is what the details tell when the conversation says another thing', async () => {
    await long([asked([{ label: 'Red', description: 'Something else' }])]);
    expect(shown()).toHaveTextContent(CUT);
  });

  const several = (...questions: RelayMessage[]): RelayMessage => ({ role: 'assistant', stopReason: 'toolUse', content: [{ type: 'toolCall', id: 'call-1', name: 'ask_user_question', arguments: { questions } }] });
  const red = (description: string) => [{ label: 'Red', description }];

  it('is what the details tell when the same is asked twice in one go', async () => {
    await long([several({ question: 'Which color?', options: red(WHOLE) }, { question: 'Which color?', options: red(`${WHOLE} Or not.`) })]);
    expect(shown()).toHaveTextContent(CUT);
  });

  it('is that of its own question among several, titled with its header', async () => {
    await long([several({ header: 'Size', question: 'Which color?', options: red(`${WHOLE} Not this.`) }, { header: 'Paint', question: 'Which color?', options: red(WHOLE) })], { title: 'Paint: Which color?' });
    expect(shown()).toHaveTextContent(WHOLE);
  });

  it('answers nothing to a tap made as it grows', async () => {
    const env = await center({ a: [{ ...PLAIN, details: { number: 1, of: 1, descriptions: { Red: CUT, Blue: 'Cold' } } }] });
    env.host.conversation('a').messages.push(asked(red(WHOLE)));
    const conn = env.transport.connections.find((c) => c.host === 'box')!;
    const deliver = conn.deliver.bind(conn);
    const held: RelayMessage[] = [];
    conn.deliver = (m) => (m.type === 'snapshot' ? void held.push(m) : deliver(m));
    await open('Session a');
    expect(shown()).toHaveTextContent(CUT);
    await act(async () => held.forEach(deliver));
    await pump();
    expect(shown()).toHaveTextContent(WHOLE);
    await tap(() => option('Red'));
    expect(env.answers()).toEqual([]);
    later(1000);
    await tap(() => option('Red'));
    expect(env.answers()).toEqual([{ value: 'Red' }]);
  });

  it('is whole in the context too', async () => {
    const risk = `It may ${'break the build '.repeat(50)}for good.`;
    await long([asked([], { risk })], { details: { number: 1, of: 1, context: { risk: `${risk.slice(0, 500)}…` } } });
    expect(within(panel()).getByText(risk)).toBeTruthy();
  });
});

describe('a question too long for the list', () => {
  const LONG = `Which color? ${'x'.repeat(1300)} The end.`;

  it('is read whole from its details, and answered here', async () => {
    const env = await center({ a: [{ ...PLAIN, title: LONG, whole: true }] }, { cards: true });
    await open('Session a');
    expect(title(LONG)).toBeTruthy();
    expect(labels()).toEqual(['Red', 'Blue']);
    await tap(() => option('Blue'));
    expect(env.answers()).toEqual([{ value: 'Blue' }]);
  });

  it('is marked here, one round after another', async () => {
    const env = await center({ a: [{ ...PLAIN, title: LONG, whole: true, options: ['[ ] Red', '[ ] Blue', 'Done'] }] }, { cards: true });
    await open('Session a');
    await tap(() => option('Red'));
    later(1000);
    await tap(() => option('Blue'));
    later(1000);
    await tap(() => inPanel('Done')!);
    expect(env.answers()).toEqual([{ value: '[ ] Red' }, { value: '[ ] Blue' }, { value: 'Done' }]);
  });

  it('stays in place between rounds, the last one on screen and not to be answered until the next comes whole', async () => {
    const env = await center({ a: [{ ...PLAIN, title: LONG, whole: true, options: ['[ ] Red', '[ ] Blue', 'Done'], details: COLOR.details }] }, { cards: true });
    await open('Session a');
    if (WIDE) await press(inPanel('Show more')!);
    const conn = env.transport.connections.find((c) => c.host === 'box')!;
    const handle = conn.onSend!;
    const held: RelayMessage[] = [];
    conn.onSend = (m) => ((m.command as RelayMessage | undefined)?.type === 'get_session_details' ? void held.push(m) : handle(m));
    await tap(() => option('Red'));
    expect(env.host.conversation('a').asking?.id).not.toBe('q1');
    expect(title(LONG)).toBeTruthy();
    expect(options().map((row) => row.props.accessibilityState)).toEqual([
      { disabled: true, checked: false },
      { disabled: true, checked: false },
    ]);
    expect(within(panel()).queryByText('Loading…')).toBeNull();
    expect(within(panel()).queryByText('Only its own tab can take this answer.')).toBeNull();
    expect(within(panel()).getByText('Low contrast')).toBeTruthy();
    later(1000);
    await tap(() => option('Red'));
    expect(env.answers()).toEqual([{ value: '[ ] Red' }]);
    conn.onSend = handle;
    await act(async () => held.splice(0).forEach(handle));
    await pump();
    expect(options().map((row) => row.props.accessibilityState)).toEqual([
      { disabled: false, checked: true },
      { disabled: false, checked: false },
    ]);
    expect(within(panel()).getByText('Low contrast')).toBeTruthy();
    later(1000);
    await tap(() => inPanel('Done')!);
    expect(env.answers()).toEqual([{ value: '[ ] Red' }, { value: 'Done' }]);
  });

  it('whose next round doesn’t come whole is left to its conversation', async () => {
    const env = await center({ a: [{ ...PLAIN, title: LONG, whole: true, options: ['[ ] Red', 'Done'] }] }, { cards: true });
    await open('Session a');
    const conn = env.transport.connections.find((c) => c.host === 'box')!;
    const handle = conn.onSend!;
    conn.onSend = (m) => ((m.command as RelayMessage | undefined)?.type === 'get_session_details' ? conn.deliver({ type: 'error', id: m.id, session: m.session, message: 'refused' }) : handle(m));
    await tap(() => option('Red'));
    expect(options()).toEqual([]);
    expect(within(panel()).getByText('Only its own tab can take this answer.')).toBeTruthy();
  });

  it('for an editor stays for its own conversation', async () => {
    await center({ a: [{ id: 'q1', method: 'editor', title: 'Edit the plan', whole: true }] }, { cards: true });
    await open('Session a');
    expect(within(panel()).getByText('Only its own tab can take this answer.')).toBeTruthy();
  });
});

describe('a tap on an option', () => {
  it('answers once, and the second of a double tap does nothing to the next question', async () => {
    const env = await center({ a: [PLAIN], b: [PLAIN] });
    await open('Session a');
    await tap(() => option('Red'));
    expect(env.answers('a')).toEqual([{ value: 'Red' }]);
    expect(asker('Session b')).toBeTruthy();
    later(200);
    await tap(() => option('Red'));
    expect(env.answers('b')).toEqual([]);
    later(200);
    await tap(() => option('Red'));
    expect(env.answers('b')).toEqual([]);
    later(600);
    await tap(() => option('Red'));
    expect(env.answers('b')).toEqual([{ value: 'Red' }]);
  });

  it('says that it is on its way while the options can’t be tapped, and that its machine is out of reach', async () => {
    const env = await center({ a: [PLAIN] });
    await open('Session a');
    const conn = env.transport.connections.find((c) => c.host === 'box')!;
    const handle = conn.onSend!;
    conn.onSend = (m) => (m.type === 'answer' ? undefined : handle(m));
    await tap(() => option('Red'));
    expect(options()[0].props.accessibilityState).toMatchObject({ disabled: true });
    expect(within(panel()).getByText('Sending…')).toBeTruthy();
    await act(async () => env.host.dropAll());
    await pump();
    expect(within(panel()).getByText('Its machine is out of reach.')).toBeTruthy();
    expect(within(panel()).queryByText('Sending…')).toBeNull();
  });

  it('can’t be made while an answer in words is on its way, which is said', async () => {
    const env = await center({ a: [COLOR] });
    await open('Session a');
    const conn = env.transport.connections.find((c) => c.host === 'box')!;
    const handle = conn.onSend!;
    const held: RelayMessage[] = [];
    conn.onSend = (m) => (m.type === 'answer' ? void held.push(m) : handle(m));
    await fireEvent.changeText(field(), 'Dark green');
    await press(button('Answer'));
    expect(options().map((one) => one.props.accessibilityState.disabled)).toEqual([true, true]);
    expect(within(panel()).getAllByText('Sending…')).toHaveLength(1);
    await tap(() => option('Red'));
    expect(within(home()).queryByText('That question is gone or changed. Nothing was sent.')).toBeNull();
    conn.onSend = handle;
    await act(async () => held.splice(0).forEach(handle));
    await pump();
    expect(env.answers()).toEqual([{ value: 'Type something.' }, { value: 'Dark green' }]);
  });

  it('says that the machine is out of reach also while one’s own words are being passed on', async () => {
    const env = await center({ a: [{ ...COLOR, own: undefined }] });
    await open('Session a');
    await fireEvent.changeText(field(), 'Dark green');
    await press(button('Answer'));
    expect(within(panel()).getByText('Passing on your words…')).toBeTruthy();
    await act(async () => env.host.dropAll());
    await pump();
    expect(within(panel()).getByText('Its machine is out of reach.')).toBeTruthy();
    await press(inPanel('Cancel')!);
    expect(field().props.value).toBe('Dark green');
    await fireEvent.changeText(field(), '');
  });

  it('that began just as the question appeared is not for it', async () => {
    const env = await center({ a: [PLAIN], b: [PLAIN] });
    await open('Session a');
    const conn = env.transport.connections.find((c) => c.host === 'box')!;
    const handle = conn.onSend!;
    const held: RelayMessage[] = [];
    conn.onSend = (m) => (m.type === 'answer' ? void held.push(m) : handle(m));
    await tap(() => option('Red'));
    later(2000);
    conn.onSend = handle;
    await act(async () => held.splice(0).forEach(handle));
    await pump();
    expect(asker('Session b')).toBeTruthy();
    later(100);
    await tap(() => option('Red'));
    expect(env.answers('b')).toEqual([]);
  });

  it('does nothing when the question changed between finger down and up, and says so', async () => {
    const env = await center({ a: [PLAIN, { ...PLAIN, id: 'q2', title: 'Which size?' }] });
    await open('Session a');
    await down();
    await act(async () => env.host.conversation('a').settleAsk());
    await pump();
    expect(title('Which color?')).toBeTruthy();
    await press(option('Red'));
    await up();
    expect(env.answers()).toEqual([]);
    expect(note()).toHaveTextContent('That question is gone or changed. Nothing was sent.');
    expect(options()).toEqual([]);
    expect(within(panel()).getByText('This question is no longer waiting: it asks something else now.')).toBeTruthy();
    await press(inPanel('See what it asks now')!);
    expect(title('Which size?')).toBeTruthy();
  });

  it('says when it is gone, and Continue leaves it', async () => {
    const env = await center({ a: [PLAIN] });
    await open('Session a');
    await act(async () => env.host.conversation('a').settleAsk());
    await pump();
    expect(within(panel()).getByText('This question is no longer waiting for an answer.')).toBeTruthy();
    await press(inPanel('Continue')!);
    expect(title('Which color?')).toBeNull();
    expect(title('Session a')).toBeTruthy();
  });

  it('answers the machine on screen when another has the same ids', async () => {
    const env = await center({ a: [PLAIN] }, { lap: { a: [{ ...PLAIN, asked: 1 }] } });
    await press(within(home()).getAllByTestId('center-asks')[0]);
    later(1000);
    await tap(() => option('Blue'));
    expect(env.answers('a', env.laptop)).toEqual([{ value: 'Blue' }]);
    expect(env.answers('a')).toEqual([]);
  });

  it('waits for the machine to be back, with the same question', async () => {
    const env = await center({ a: [PLAIN] });
    await open('Session a');
    await fireEvent.changeText(field(), 'Half a thought');
    expect(await env.reconnect()).toBeTruthy();
    expect(title('Which color?')).toBeTruthy();
    expect(field().props.value).toBe('Half a thought');
    later(1000);
    await tap(() => option('Red'));
    expect(env.answers()).toEqual([{ value: 'Red' }]);
  });
});

describe('what is written when the question changes', () => {
  it('stays, answers nothing, and can go as a message', async () => {
    const env = await center({ a: [LINE, { ...LINE, id: 'q2', title: 'What size?' }] });
    await open('Session a');
    await fireEvent.changeText(field(), 'Rosa');
    await act(async () => env.host.conversation('a').settleAsk());
    await pump();
    await press(button('Answer'));
    expect(env.answers()).toEqual([]);
    expect(field().props.value).toBe('Rosa');
    expect(note()).toHaveTextContent('That question is gone or changed. Nothing was sent.');
    await press(inPanel('Send it as a message')!);
    expect(env.transport.sent('request').map((m) => (m.command as RelayMessage).message)).toContain('Rosa');
    expect(env.answers()).toEqual([]);
  });

  it('a question that comes while writing a message is said, not opened', async () => {
    const env = await center({}, { more: [s('a', 'Session a', 'working')] });
    await press(within(home()).getAllByTestId('center-card')[0]);
    await fireEvent.changeText(field(), 'Skip the lint');
    await act(async () => env.host.conversation('a').ask(LINE));
    await pump();
    expect(within(panel()).getByText('It has a question for you now.')).toBeTruthy();
    expect(button('Send')).toBeTruthy();
    await press(inPanel('See what it asks now')!);
    expect(title('What name?')).toBeTruthy();
    expect(field().props.value).toBe('Skip the lint');
    expect(button('Answer')).toBeTruthy();
  });
});

describe('a session stopped while it asks', () => {
  it('asks nothing any more', async () => {
    const env = await center({ a: [PLAIN] });
    await open('Session a');
    await act(async () => {
      const { session, release } = followConversation(env.fleet.client(env.boxId)!, 'a');
      await session.abort();
      release();
    });
    await pump();
    expect(env.answers()).toEqual([{ cancelled: true }]);
    expect(options()).toEqual([]);
    expect(within(panel()).getByText('This question is no longer waiting for an answer.')).toBeTruthy();
    await press(inPanel('Continue')!);
    expect(title('Which color?')).toBeNull();
  });
});

describe('Later with a question', () => {
  it('lasts while the same one waits, and the numbering follows the new one', async () => {
    const env = await center({ a: [PLAIN, { ...PLAIN, id: 'q2' }], b: [PLAIN] });
    const order = () => within(home()).getAllByTestId('center-asks').map((row) => (row.props.accessibilityLabel as string).replace(/^(\d\. ).*(Session \w).*$/, '$1$2'));
    await open('Session a');
    await press(inPanel('Later')!);
    expect(order()).toEqual(['1. Session b', '2. Session a']);
    await act(async () => env.host.setSessions(env.host.sessions.map((entry) => (entry.id === 'a' ? { ...entry, since: now } : entry))));
    await pump();
    expect(order()).toEqual(['1. Session b', '2. Session a']);
    await act(async () => env.host.conversation('a').settleAsk());
    await pump();
    expect(order()).toEqual(['1. Session a', '2. Session b']);
  });
});

describe('the to-do of a session', () => {
  const card = () => within(home()).getAllByTestId('center-card')[0];
  const parts = () => within(card()).queryAllByTestId('center-todo-part').map((part) => part.props.accessibilityLabel ?? StyleSheet.flatten(part.props.style).backgroundColor);
  const withTodo = (total: number) => center({}, { more: [s('w', 'Busy', 'working', { todo: { done: 1, doing: 1, blocked: 0, total, rev: 1, now: 'Write the fix' } })] });

  it('is a bar with a part per task, the one under way and how many are done', async () => {
    await withTodo(5);
    expect(parts()).toHaveLength(5);
    expect(new Set(parts()).size).toBe(3);
    expect(within(card()).getByText('Write the fix')).toBeTruthy();
    expect(within(card()).getByText('1 of 5')).toBeTruthy();
    expect(card().props.accessibilityLabel).toBe('Busy, shop, working, 1m, 1 of 5 tasks, Write the fix');
  });

  it('is one part past 12 tasks', async () => {
    await withTodo(13);
    expect(parts()).toHaveLength(1);
    expect(within(card()).getByText('1 of 13')).toBeTruthy();
  });

  it('has a part per task up to 12', async () => {
    await withTodo(12);
    expect(parts()).toHaveLength(12);
  });
});

describe('a session whose last turn failed', () => {
  const FAILED = WIDE ? 'center-failed' : 'center-card';

  it('is among the failed ones and says why', async () => {
    await center({}, { more: [s('f', 'Broke', 'idle', { failed: 'rate limited' })] });
    expect(within(home()).getByTestId(FAILED).props.accessibilityLabel).toBe(WIDE ? 'Broke, Workstation · shop, failed, rate limited' : 'Broke, shop, failed, 1m, rate limited');
    await press(within(home()).getByTestId(FAILED));
    expect(within(panel()).getByText('rate limited')).toBeTruthy();
  });
});

describe('subagents', () => {
  it('hang from the card of their session', async () => {
    await center({}, { more: [s('w', 'Busy', 'working', { subagents: { shown: [{ id: 't', name: 'Reader', agent: 'r', state: 'running' }], more: 0, rev: 1 } })] });
    expect(within(home()).getByRole('button', { name: 'Reader, working' })).toBeTruthy();
  });
});

describe('in Spanish', () => {
  it('uses the desktop’s words', async () => {
    setLanguageForTest('es');
    const env = await center({ a: [COLOR] });
    await open('Session a');
    expect(within(panel()).getByText('Pregunta 1 de 2')).toBeTruthy();
    expect(within(panel()).getByText(`O responde ${DONDE} con tus palabras.`)).toBeTruthy();
    expect(field().props.placeholder).toBe('Responde a “Session a” con tus palabras');
    await press(option('Red'));
    expect(env.answers()).toEqual([{ value: 'Red' }]);
    expect(note()).toHaveTextContent('Enviado a “Session a”: Red');
    expect(within(panel()).getByText('Esperando su próxima pregunta…')).toBeTruthy();
  });
});
