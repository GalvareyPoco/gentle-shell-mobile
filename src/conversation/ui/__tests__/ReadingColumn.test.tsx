import { render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { Markdown } from '../../../markdown/Markdown';
import { READING_MAX } from '../../../shell/layout';
import { fakeRelay, pump } from '../../../testing/relayHarness';
import { restoreWindow, setWindow } from '../../../testing/shell/testWindow';
import { ReadingRoom } from '../../../ui/Reading';
import type { AssistantItem, Item, ToolItem } from '../../types';
import { ConversationView } from '../ConversationView';
import { Expanded, ExpandedContext, ThoughtClock, ThoughtClockContext } from '../hooks';
import { TranscriptList } from '../TranscriptList';

jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }));

afterEach(restoreWindow);

const ANSWER = ['A paragraph to read.', '', '# A heading', '', '- a point', '', '| a | b |', '| --- | --- |', '| cell | two |', '', '```ts', `const code = '${'x'.repeat(200)}';`, '```'].join('\n');
const tool: ToolItem = { kind: 'tool', key: 't-1', callId: 'c', name: 'edit', args: { path: 'a.ts' }, status: 'failed', output: 'FAIL here', images: [], details: null, durationMs: 100 };
const reply: AssistantItem = { kind: 'assistant', key: 'a-1', blocks: [{ type: 'text', text: ANSWER }], streaming: false, error: null };
const ITEMS: Item[] = [
  { kind: 'user', key: 'u-1', text: 'What I asked', images: [] },
  reply,
  tool,
  { kind: 'notice', key: 'n-1', tone: 'warn', text: 'A notice' },
];

const list = () => (
  <ExpandedContext.Provider value={new Expanded()}>
    <ThoughtClockContext.Provider value={new ThoughtClock()}>
      <TranscriptList items={ITEMS} />
    </ThoughtClockContext.Provider>
  </ExpandedContext.Provider>
);

type Drawn = ReturnType<typeof screen.getByText>;
const columnsOver = (from: Drawn) => {
  const found: object[] = [];
  for (let view: Drawn | null = from; view; view = view.parent) {
    const { maxWidth, width, alignSelf } = (StyleSheet.flatten(view.props.style as object) ?? {}) as Record<string, unknown>;
    if (maxWidth === READING_MAX) found.push({ maxWidth, width, alignSelf });
  }
  return found;
};
const COLUMN = [{ maxWidth: 760, width: '100%', alignSelf: 'center' }];

describe('the reading column', () => {
  it('holds the text on a wide window, centred, and lets code, tables and output take the whole width', async () => {
    await setWindow(1180);
    await render(list());
    for (const text of ['What I asked', 'A paragraph to read.', 'A heading', 'a point', 'A notice']) expect([text, columnsOver(screen.getByText(text))]).toEqual([text, COLUMN]);
    for (const text of ['cell', /FAIL here/]) expect([text, columnsOver(screen.getByText(text))]).toEqual([text, []]);
    expect(columnsOver(screen.getByTestId('code-card'))).toEqual([]);
  });

  it('holds the code whose lines fit in it', async () => {
    await setWindow(1180);
    await render(<Markdown text={'```sh\nls -la\n```'} />, { wrapper: ReadingRoom });
    expect(columnsOver(screen.getByTestId('code-card'))).toEqual(COLUMN);
  });

  it('is not there on a phone: the rows are drawn as they were', async () => {
    await setWindow(412);
    await render(list());
    for (const text of ['What I asked', 'A paragraph to read.', 'A notice']) expect(columnsOver(screen.getByText(text))).toEqual([]);
  });

  it.each([[1180, true], [412, false]])('is the composer’s too: %d', async (width, held) => {
    await setWindow(width);
    const relay = fakeRelay({ sessions: [{ id: 's-1', title: 'Tidy', cwd: '/home/me/shop', state: 'idle', since: 1 }] });
    await pump();
    await render(<ConversationView relay={relay.client} sessionId="s-1" title="Tidy" machineName="mac" onBack={() => undefined} />);
    await pump();
    const { maxWidth, alignSelf } = StyleSheet.flatten(screen.getByTestId('composer-column').props.style) as { maxWidth?: number; alignSelf?: string };
    expect([maxWidth, alignSelf]).toEqual(held ? [READING_MAX + 2 * 12, 'center'] : [undefined, undefined]);
  });
});
