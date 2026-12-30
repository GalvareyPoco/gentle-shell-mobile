import { act, fireEvent, screen, within } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { resetLanguageForTest } from '../../i18n/store';
import { fakeBack } from '../../testing/shell/testBack';
import { restoreWindow } from '../../testing/shell/testWindow';
import { pump } from '../../testing/relayHarness';
import { agent, agentRow, agents, bench, card, crew, field, home, inPanel, inThisLayout, leave, map, note, panel, press, s, WIDE, wideIt, write } from '../../testing/center/testBench';

jest.mock('react-native-webview', () => jest.requireActual('../../testing/webviewMock'));
jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }));

inThisLayout();

const WHERE = WIDE ? 'above' : 'below';

let back: ReturnType<typeof fakeBack>;
let stop: (() => void) | null = null;
beforeEach(() => {
  back = fakeBack();
});
afterEach(async () => {
  await act(async () => stop?.());
  stop = null;
  back.restore();
  resetLanguageForTest();
  await restoreWindow();
});

const CREW = [
  agent('1', 'finished', { asked: 'Draft it', steps: [], said: 'The **draft** is ready.' }),
  agent('2', 'running', { asked: 'Read every commit', steps: [{ text: 'read CHANGELOG.md', state: 'done' }, { text: 'bash git log', state: 'running' }], cut: true }),
  agent('3', 'waiting', { needs: 'answer', question: 'Which version?' }),
  agent('4', 'failed', { failure: 'The provider is overloaded', steps: [{ text: 'bash npm test', state: 'failed' }] }),
  agent('5', 'stopped'),
];

async function setup(list = CREW, more = 2) {
  const shown = more ? [CREW[0], CREW[2], CREW[1]] : list.slice(0, 3);
  const env = await bench([s('busy', 'Write the notes', 'working', { subagents: crew(1, more, ...shown) }), s('ask', 'Pick a color', 'working', { subagents: crew(1, 0, agent('9', 'running')) }), s('calm', 'Other one', 'working')]);
  stop = env.stop;
  env.host.told.set('busy', { subagents: list });
  env.host.told.set('ask', { subagents: [agent('9', 'running')] });
  return { ...env, ...(await env.mount()) };
}

describe('the subagents under a card', () => {
  it('are up to three, the ones that work, wait or failed first, and the rest counted', async () => {
    await setup();
    expect(agents(map()).slice(0, 3)).toEqual(['Worker 3, Task 3, waiting', 'Worker 2, Task 2, working', 'Worker 1, Task 1, finished']);
    const more = within(map()).getByRole('button', { name: '2 more subagents' });
    await press(more);
    expect(field().props.placeholder).toBe('Write to “Write the notes”');
    await leave();
    await press(within(map()).getByRole('button', { name: '2 more subagents' }));
    expect(field().props.placeholder).toBe('Write to “Write the notes”');
  });

  it('are 44 dp to the finger and go when the session sleeps', async () => {
    const env = await setup();
    const row = agentRow('Worker 3', map());
    const style = row.props.style;
    const { minHeight, height } = StyleSheet.flatten(typeof style === 'function' ? style({ pressed: false }) : style);
    expect(minHeight ?? height).toBeGreaterThanOrEqual(44);
    await env.change('busy', { hibernated: true });
    expect(agents(map())).toEqual(['Worker 9, Task 9, working']);
  });
});

describe('the subagents in the panel', () => {
  it('are all of them, the active ones and then the last launched', async () => {
    await setup();
    await press(card('Write the notes'));
    expect(within(panel()).getByText('SUBAGENTS')).toBeTruthy();
    expect(agents()).toEqual(['Worker 3, Task 3, waiting', 'Worker 2, Task 2, working', 'Worker 5, Task 5, stopped', 'Worker 4, Task 4, failed', 'Worker 1, Task 1, finished']);
  });

  it('fold past five, also when they are fifty', async () => {
    await setup(Array.from({ length: 50 }, (_, i) => agent(`${i + 1}`, 'finished')), 47);
    await press(card('Write the notes'));
    expect(agents()).toHaveLength(5);
    await press(inPanel('45 more')!);
    expect(agents()).toHaveLength(50);
    await press(inPanel('Show fewer')!);
    expect(within(panel()).getByRole('button', { name: '45 more' })).toBeTruthy();
  });

  it('are the ones of the list when the server doesn’t tell the rest', async () => {
    const env = await setup();
    env.host.told.set('busy', {});
    await press(card('Write the notes'));
    expect(agents()).toHaveLength(3);
    expect(within(panel()).getByText('2 more subagents')).toBeTruthy();
  });
});

describe('a chosen subagent', () => {
  it('says what it needs, was asked and did, with its latest steps', async () => {
    await setup();
    await press(agentRow('Worker 2', map()));
    const has = (text: string) => within(panel()).getByText(text);
    expect(within(panel()).getByRole('header', { name: 'Worker 2, Task 2' })).toBeTruthy();
    for (const text of ['Subagent of “Write the notes”', 'working', 'WHAT IT NEEDS', 'Nothing. It is working.', 'WHAT “WRITE THE NOTES” ASKED IT TO DO', 'Read every commit', 'WHAT IT DID', 'Only its latest steps are here.', 'read CHANGELOG.md', 'bash git log']) expect(has(text)).toBeTruthy();
    expect(has(`It only listens to “Write the notes”. What you write ${WHERE} goes there and names this subagent.`)).toBeTruthy();
    await leave();
    expect(agentRow('Worker 2', map()).props.accessibilityState).toMatchObject({ selected: WIDE });
    expect(card('Write the notes').props.accessibilityState).toMatchObject({ selected: false });
  });

  it('says its question, its result or why it failed', async () => {
    await setup();
    await press(agentRow('Worker 3', map()));
    expect(within(panel()).getByText('It asked “Write the notes” and waits for the answer:')).toBeTruthy();
    expect(within(panel()).getByText('Which version?')).toBeTruthy();
    await leave();
    await press(agentRow('Worker 1', map()));
    expect(within(panel()).getByText('ITS RESULT')).toBeTruthy();
    expect(within(panel()).getByText('draft')).toBeTruthy();
    await press(inPanel('See “Write the notes”')!);
    await press(agentRow('Worker 4'));
    expect(within(panel()).getByText('WHY IT FAILED')).toBeTruthy();
    expect(within(panel()).getByText('The provider is overloaded')).toBeTruthy();
  });

  wideIt('goes back to its session, and chosen again there leaves nobody', async () => {
    await setup();
    await press(agentRow('Worker 2', map()));
    await press(inPanel('See “Write the notes”')!);
    expect(within(panel()).getByRole('header', { name: 'Write the notes' })).toBeTruthy();
    expect(field().props.placeholder).toBe('Write to “Write the notes”');
    await press(agentRow('Worker 2', map()));
    await press(agentRow('Worker 2', map()));
    expect(field().props.placeholder).toBe('Give it a goal or ask what is going on');
  });

  it('says when its session no longer lists it, keeping the last known', async () => {
    const env = await setup();
    await press(agentRow('Worker 2', map()));
    env.host.told.set('busy', { subagents: [CREW[0]] });
    await env.change('busy', { subagents: crew(2, 0, CREW[0]) });
    expect(within(panel()).getByText('“Write the notes” no longer lists this subagent. This is the last that was known.')).toBeTruthy();
    expect(within(panel()).getByText('Read every commit')).toBeTruthy();
  });

  it('has no control or direction characters', async () => {
    const env = await setup();
    const odd = agent('7', 'running', { name: 'Wor\u202eker', task: 'Do\u0007 it', asked: 'As\u202eked', steps: [{ text: 'ba\u202esh', state: 'done' }] });
    env.host.told.set('busy', { subagents: [odd] });
    await env.change('busy', { subagents: crew(2, 0, odd) });
    await press(agentRow('Worker, Do it', map()));
    expect(within(panel()).getByText('Asked')).toBeTruthy();
    expect(JSON.stringify(screen.toJSON())).not.toMatch(/\u202e|\\u0007/);
  });
});

describe('writing about a subagent', () => {
  it('goes to its session as a message that names it', async () => {
    const env = await setup();
    await press(agentRow('Worker 2', map()));
    expect(field().props.placeholder).toBe('Tell “Write the notes” something about this subagent');
    await write('Skip the tags');
    expect(env.prompts()).toEqual(['About your subagent gentle-ai-worker 2 (Task 2): Skip the tags']);
    expect(note()).toHaveTextContent(/^Sent to “Write the notes”, about Worker 2/);
    expect(field().props.value).toBe('');
  });

  it('never answers its session’s question', async () => {
    const env = await setup();
    env.host.conversation('ask').ask({ id: 'q1', method: 'input', title: 'Which color?' });
    await pump();
    await press(agentRow('Worker 9', map()));
    expect(within(panel()).getByText("It doesn't answer the question “Pick a color” has for you.")).toBeTruthy();
    expect(within(panel()).queryByText('Which color?')).toBeNull();
    await write('Blue');
    expect(env.host.conversation('ask').answers).toEqual([]);
    expect(env.prompts()).toEqual(['About your subagent gentle-ai-worker 9 (Task 9): Blue']);
  });

  it('keeps its own text, apart from its session’s, and gets it back as written when it fails', async () => {
    const env = await setup();
    await press(agentRow('Worker 2', map()));
    await fireEvent.changeText(field(), 'For the worker');
    await press(inPanel('See “Write the notes”')!);
    expect(field().props.value).toBe('');
    await leave();
    await press(agentRow('Worker 2', map()));
    expect(field().props.value).toBe('For the worker');
    const conn = env.conn();
    const handle = conn.onSend!;
    conn.onSend = (m) => (m.type === 'request' && (m.command as { type?: string }).type === 'prompt' ? conn.deliver({ type: 'response', session: m.session, id: m.id, record: { type: 'response', success: false, error: 'busy' } }) : handle(m));
    await press(within(home()).getByRole('button', { name: 'Send' }));
    expect(field().props.value).toBe('For the worker');
    expect(note()).toHaveTextContent(/busy/);
  });
});

describe('reading a subagent', () => {
  const of = (env: { asked(): { subagent?: unknown }[] }) => env.asked().filter((c) => c.subagent !== undefined).map((c) => c.subagent);
  let ticks = new Map<unknown, () => void>();
  beforeEach(() => {
    ticks = new Map();
    const [set, clear] = [globalThis.setInterval, globalThis.clearInterval];
    jest.spyOn(globalThis, 'setInterval').mockImplementation(((run: () => void, ms: number) => {
      if (ms !== 30_000) return set(run, ms);
      const handle = {};
      ticks.set(handle, run);
      return handle;
    }) as typeof setInterval);
    jest.spyOn(globalThis, 'clearInterval').mockImplementation(((handle: never) => {
      if (!ticks.delete(handle)) clear(handle);
    }) as typeof clearInterval);
  });
  afterEach(() => jest.restoreAllMocks());
  const halfMinute = async () => {
    await act(async () => [...ticks.values()].forEach((run) => run()));
    await pump();
  };

  it('asks once, again when its session’s change, and every 30 s only while it is open', async () => {
    const env = await setup();
    await press(card('Write the notes'));
    const before = env.asked().length;
    await halfMinute();
    expect(env.asked()).toHaveLength(before);
    await press(agentRow('Worker 2'));
    expect(of(env)).toEqual(['2']);
    await env.change('busy', { title: 'Write the notes now' });
    expect(of(env)).toHaveLength(1);
    await env.change('busy', { subagents: crew(2, 2, CREW[0], CREW[1], CREW[2]) });
    expect(of(env)).toHaveLength(2);
    await halfMinute();
    expect(of(env)).toHaveLength(3);
    await press(inPanel(/^See /)!);
    await halfMinute();
    expect(of(env)).toHaveLength(3);
  });

  wideIt('asks nothing while the screen is covered', async () => {
    const env = await setup();
    await press(agentRow('Worker 2', map()));
    await press(screen.getByLabelText('Search'));
    await halfMinute();
    expect(of(env)).toEqual(['2']);
    await act(async () => void back.press());
    await pump();
    expect(of(env)).toEqual(['2']);
    await halfMinute();
    expect(of(env)).toEqual(['2', '2']);
  });

  it('shows nothing of one under another', async () => {
    const env = await setup();
    const conn = env.conn();
    const deliver = conn.deliver.bind(conn);
    const held: Parameters<typeof deliver>[0][] = [];
    conn.deliver = (m) => (m.type === 'response' ? void held.push(m) : deliver(m));
    await press(agentRow('Worker 2', map()));
    await leave();
    await press(agentRow('Worker 1', map()));
    expect(within(panel()).getByText('Reading what it did…')).toBeTruthy();
    await act(async () => deliver(held[0]));
    await pump();
    expect(within(panel()).queryByText('Read every commit')).toBeNull();
    expect(within(panel()).getByRole('header', { name: 'Worker 1, Task 1' })).toBeTruthy();
  });
});
