import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { SlashMenu } from '../../../controls/SlashMenu';
import { MemoryStorage } from '../../../machines/store';
import type { FakeHostOptions } from '../../../relay/fakeTransport';
import { confirmRequest, inputRequest, snapshot, SESSION as PORT_SESSION } from '../../../testing/conversation/testFixtures';
import { PortRelay } from '../../../testing/portRelay';
import { fakeRelay, pump } from '../../../testing/relayHarness';
import { fakeBack } from '../../../testing/shell/testBack';
import { applyAppearance, DEFAULT_APPEARANCE, setStyle, type TodoStyle } from '../../../theme/appearance';
import { ChatWorks } from '../../chatWork';
import type { PickedImage } from '../images';
import { cover, useCovered } from '../../../ui/covers';
import { ConversationView, type ConversationViewProps } from '../ConversationView';

jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }));

let back: ReturnType<typeof fakeBack>;
beforeEach(() => {
  back = fakeBack();
});
afterEach(() => {
  back.restore();
  applyAppearance(DEFAULT_APPEARANCE);
});

const pressBack = async () => {
  let taken = false;
  await act(async () => {
    taken = back.press();
  });
  await pump();
  return taken;
};

const SESSION = { id: 's-1', title: 'Tidy the repo', cwd: '/home/me/shop', state: 'idle', since: 1 };
const FIVE = ['Read the code', 'Write the tests', 'Fix the bug', 'Ship it', 'Tell the team'].map((title, i) => ({ title, status: i ? 'pending' : 'done' }));
const planned = (tasks: unknown[]) => [
  { role: 'user', content: [{ type: 'text', text: 'plan it' }] },
  { role: 'assistant', content: [{ type: 'toolCall', id: 't1', name: 'todo', arguments: { action: 'set' } }], stopReason: 'toolUse' },
  { role: 'toolResult', toolCallId: 't1', toolName: 'todo', content: [{ type: 'text', text: 'ok' }], isError: false, details: { gentleTodo: { tasks } } },
];

const covers: boolean[] = [];
function Probe() {
  covers.push(useCovered());
  return null;
}

async function open(history: Record<string, unknown>[] = [], options: FakeHostOptions = {}) {
  const relay = fakeRelay({ sessions: [SESSION], ...options });
  relay.host.conversation('s-1').messages.push(...history);
  await pump();
  const chats = new ChatWorks<PickedImage>({ storage: new MemoryStorage() });
  const at = (over: Partial<ConversationViewProps> = {}) => (
    <>
      <Probe />
      <ConversationView relay={relay.client} sessionId="s-1" chats={chats} title="Tidy the repo" machineName="Workstation" onBack={() => undefined} {...over} />
    </>
  );
  const view = await render(at());
  await pump();
  covers.length = 0;
  const place = async (over: Partial<ConversationViewProps>) => {
    await view.rerender(at(over));
    await pump();
  };
  return { relay, place };
}

const input = () => screen.getByLabelText('Message to the agent');
const type = async (text: string) => {
  await fireEvent.changeText(input(), text);
  await pump();
};

describe('Back and the to-do', () => {
  it.each<[TodoStyle, string, string]>([
    ['island', 'Show tasks', 'Hide tasks'],
    ['panel', 'Show tasks', 'Hide tasks'],
    ['chip', 'Show tasks', 'Hide tasks'],
    ['line', 'Show tasks', 'Hide tasks'],
    ['corner', 'Show tasks', 'Hide tasks'],
    ['drawer', 'Show tasks', 'Hide tasks'],
    ['card', '+2 more', 'Show less'],
    ['board', 'Unfold the board', 'Fold the board'],
  ])('%s: closes it once, without covering the conversation; the next Back goes on', async (todoStyle, show, hide) => {
    await open(planned(FIVE));
    await act(() => setStyle(new MemoryStorage(), { todoStyle }));
    expect(await pressBack()).toBe(false);
    await fireEvent.press(screen.getAllByLabelText(show)[0]);
    expect(screen.getAllByLabelText(hide).length).toBeGreaterThan(0);
    expect(await pressBack()).toBe(true);
    expect(screen.queryByLabelText(hide)).toBeNull();
    expect(covers).not.toContain(true);
    expect(await pressBack()).toBe(false);
  });

  it('is not listened to when nothing is left to fold: the plan is gone, or fits whole in its card', async () => {
    const { relay } = await open(planned(FIVE));
    const replan = async (tasks: unknown[]) => {
      const [, call, result] = planned(tasks);
      await act(async () => {
        relay.conn().deliver({ type: 'event', session: 's-1', record: { type: 'message_end', message: { ...call, content: [{ type: 'toolCall', id: 't2', name: 'todo', arguments: {} }] } } });
        relay.conn().deliver({ type: 'event', session: 's-1', record: { type: 'tool_execution_start', toolCallId: 't2', toolName: 'todo', args: {} } });
        relay.conn().deliver({ type: 'event', session: 's-1', record: { type: 'tool_execution_end', toolCallId: 't2', toolName: 'todo', result, isError: false } });
      });
      await pump();
    };
    await act(() => setStyle(new MemoryStorage(), { todoStyle: 'card' }));
    await fireEvent.press(screen.getByLabelText('+2 more'));
    await replan(FIVE.slice(0, 2));
    expect(screen.queryByLabelText('Show less')).toBeNull();
    expect(await pressBack()).toBe(false);
    await act(() => setStyle(new MemoryStorage(), { todoStyle: 'line' }));
    expect(screen.getByLabelText('Hide tasks')).toBeTruthy();
    await replan([]);
    expect(screen.queryByLabelText('Hide tasks')).toBeNull();
    expect(await pressBack()).toBe(false);
  });

  it.each([
    ['a drawer or a floating card is over it', { obscured: true }],
    ['another screen covers it', { covered: true }],
  ])('leaves Back alone while %s, and takes it again after', async (_when, over) => {
    const { place } = await open(planned(FIVE));
    await fireEvent.press(screen.getByLabelText('Show tasks'));
    await place(over);
    expect(await pressBack()).toBe(false);
    await place({});
    expect(await pressBack()).toBe(true);
    expect(screen.queryByLabelText('Hide tasks')).toBeNull();
  });

  it('leaves Back to a sheet over it', async () => {
    await open(planned(FIVE));
    await fireEvent.press(screen.getByLabelText('Show tasks'));
    let uncover = () => undefined as void;
    await act(async () => {
      uncover = cover();
    });
    expect(await pressBack()).toBe(false);
    await act(async () => uncover());
    expect(await pressBack()).toBe(true);
  });
});

describe('Back and the review confirmation', () => {
  it('drops it without changing the review; the next Back goes on', async () => {
    const { relay } = await open();
    await fireEvent.press(screen.getByLabelText('Review on (receipt-driven development)'));
    await fireEvent.press(within(screen.getByLabelText('Review mode sheet')).getByLabelText('This repository: Turn off'));
    await pump();
    expect(screen.getByLabelText('Review mode confirmation')).toBeTruthy();
    expect(await pressBack()).toBe(true);
    expect(screen.queryByLabelText('Review mode confirmation')).toBeNull();
    const sets = relay.sent('desktop').filter((m) => String(m.payload).includes('set_review_mode'));
    expect(sets).toHaveLength(1);
    expect(screen.getByLabelText('Review on (receipt-driven development)')).toBeTruthy();
    expect(await pressBack()).toBe(false);
  });
});

describe('Back and the / menu', () => {
  it('hides it and keeps the text; it comes back when the text changes, also to what it was', async () => {
    await open();
    await type('/comp');
    expect(screen.getByLabelText('Commands')).toBeTruthy();
    expect(await pressBack()).toBe(true);
    expect(screen.queryByLabelText('Commands')).toBeNull();
    expect(input().props.value).toBe('/comp');
    expect(await pressBack()).toBe(false);
    await type('/com');
    expect(screen.getByLabelText('Commands')).toBeTruthy();
    await type('/comp');
    expect(screen.getByLabelText('Commands')).toBeTruthy();
  });

  it('is not listened to with no command to show, nor under a drawer', async () => {
    const { place } = await open();
    await type('/nothing-like-it');
    expect(await pressBack()).toBe(false);
    await type('/comp');
    await place({ obscured: true });
    expect(await pressBack()).toBe(false);
    expect(screen.getByLabelText('Commands')).toBeTruthy();
  });

  it('what opened last closes first', async () => {
    await open(planned(FIVE));
    await fireEvent.press(screen.getByLabelText('Show tasks'));
    await type('/comp');
    await pressBack();
    expect(screen.queryByLabelText('Commands')).toBeNull();
    expect(screen.getByLabelText('Hide tasks')).toBeTruthy();
    await pressBack();
    expect(screen.queryByLabelText('Hide tasks')).toBeNull();
  });
});

describe('Back and a question', () => {
  async function asked(...questions: Record<string, unknown>[]) {
    const relay = new PortRelay();
    const at = (over: Partial<ConversationViewProps> = {}) => <ConversationView relay={relay} sessionId={PORT_SESSION} title="Tidy" machineName="Workstation" onBack={() => undefined} {...over} />;
    const view = await render(at());
    await pump();
    const ask = async (list: Record<string, unknown>[]) => {
      await act(async () => relay.deliver(snapshot({ questions: list })));
      await pump();
    };
    await ask(questions);
    return { relay, ask, place: (over: Partial<ConversationViewProps>) => view.rerender(at(over)) };
  }
  const dialog = () => screen.queryByLabelText('Question from the agent');

  it('folds it to a line with its title, answering nothing; a tap unfolds it with what was typed', async () => {
    const { relay } = await asked(inputRequest);
    await fireEvent.changeText(screen.getByLabelText('Enter a value'), 'half an answer');
    const sent = JSON.stringify(relay.sent);
    expect(await pressBack()).toBe(true);
    expect(dialog()).toBeNull();
    const line = screen.getByRole('button', { name: 'Enter a value' });
    expect(line.props.accessibilityState).toMatchObject({ expanded: false });
    expect(within(line).getByText('Enter a value').props.numberOfLines).toBe(1);
    expect(await pressBack()).toBe(false);
    expect(JSON.stringify(relay.sent)).toBe(sent);
    await fireEvent.press(line);
    expect(dialog()).toBeTruthy();
    expect(screen.getByLabelText('Enter a value').props.value).toBe('half an answer');
    expect(await pressBack()).toBe(true);
    expect(dialog()).toBeNull();
  });

  it('a new one arrives unfolded', async () => {
    const { ask } = await asked(inputRequest);
    await pressBack();
    expect(dialog()).toBeNull();
    await ask([confirmRequest]);
    expect(dialog()).toBeTruthy();
    expect(screen.getByText('Clear session?')).toBeTruthy();
  });

  it('is left alone under a drawer', async () => {
    const { place } = await asked(inputRequest);
    await place({ obscured: true });
    expect(await pressBack()).toBe(false);
    expect(dialog()).toBeTruthy();
  });
});

describe('the / menu over the keyboard', () => {
  const styleOf = (node: { props: { style?: unknown } }) => StyleSheet.flatten(node.props.style as never) as Record<string, unknown>;

  it('gives up its own height, down to nothing, before the field loses any', async () => {
    await open();
    await type('/');
    const column = screen.getByTestId('composer-column');
    const place = within(column).getByTestId('slash-place');
    expect(within(place).queryByLabelText('Message to the agent')).toBeNull();
    let node = within(place).getByLabelText('/compact').parent;
    const shrinks: unknown[] = [];
    for (; node && node !== column; node = node.parent) if (typeof node.type === 'string' && node.props.style && node.type !== 'RCTScrollContentView') shrinks.push(styleOf(node).flexShrink);
    expect(shrinks.length).toBeGreaterThanOrEqual(4);
    expect(new Set(shrinks)).toEqual(new Set([1]));
    for (node = input().parent; node && node !== column; node = node.parent) expect(styleOf(node).flexShrink ?? 0).toBe(0);
    expect(styleOf(column).flexShrink).toBe(1);
  });

  it('keeps 256 as the most its list takes', async () => {
    await render(<SlashMenu matches={[{ name: 'compact', description: 'Compact', source: 'builtin' }]} onPick={() => undefined} />);
    expect(styleOf(screen.getByTestId('slash-list')).maxHeight).toBe(256);
  });
});
