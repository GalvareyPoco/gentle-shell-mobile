import { act, fireEvent, render, screen, userEvent, within } from '@testing-library/react-native';
import * as Clipboard from 'expo-clipboard';
import { Linking, Platform, StyleSheet } from 'react-native';

import { JobsSheet } from '../../../controls/sheets/JobsSheet';
import type { Job, SessionControls } from '../../../controls/controls';
import { Said } from '../../../center/Said';
import { Markdown } from '../../../markdown/Markdown';
import { fakeBack } from '../../../testing/shell/testBack';
import { fakeTimeHere } from '../../../testing/fakeTimeHere';
import { hold } from '../../../testing/hold';
import { SheetHost } from '../../../ui/SheetHost';
import type { AssistantItem, Block, CustomItem, Item, ToolItem, UserItem } from '../../types';
import { Expanded, ExpandedContext, ThoughtClock, ThoughtClockContext } from '../hooks';
import { TranscriptList } from '../TranscriptList';

jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }));

fakeTimeHere();
let back: ReturnType<typeof fakeBack>;
let openURL: jest.SpyInstance;
beforeEach(() => {
  back = fakeBack();
  jest.mocked(Clipboard.setStringAsync).mockClear();
  openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
});
afterEach(() => {
  back.restore();
  openURL.mockRestore();
});

const user = (text: string): UserItem => ({ kind: 'user', key: 'u', text, images: [] });
const answer = (...blocks: Block[]): AssistantItem => ({ kind: 'assistant', key: 'a', blocks, streaming: false, error: null });
const text = (value: string): Block => ({ type: 'text', text: value });
const tool = (extra: Partial<ToolItem>): ToolItem => ({ kind: 'tool', key: 't', callId: 'c', name: 'bash', args: {}, status: 'failed', output: '', images: [], details: null, durationMs: null, ...extra });

const list = (items: Item[], stores: { expanded: Expanded; thoughts: ThoughtClock }) => (
  <SheetHost>
    <ExpandedContext.Provider value={stores.expanded}>
      <ThoughtClockContext.Provider value={stores.thoughts}>
        <TranscriptList items={items} />
      </ThoughtClockContext.Provider>
    </ExpandedContext.Provider>
  </SheetHost>
);
async function show(...items: Item[]) {
  const stores = { expanded: new Expanded(), thoughts: new ThoughtClock() };
  const view = await render(list(items, stores));
  return { again: (...next: Item[]) => view.rerender(list(next, stores)) };
}

const tap = (what: Parameters<ReturnType<typeof userEvent.setup>['press']>[0]) => userEvent.setup().press(what);
const options = () => within(screen.getByTestId('sheet-host')).getAllByRole('button').map((b) => b.props.accessibilityLabel as string).filter((label) => label !== 'Close');
const copied = () => jest.mocked(Clipboard.setStringAsync).mock.calls.map(([value]) => value);
const choose = (label: string) => tap(within(screen.getByTestId('sheet-host')).getByLabelText(label));
const closed = () => screen.queryByTestId('sheet-host') === null;

const ANSWER = 'First **bold** line.\n\n```ts\nconst a = 1;\n```\n\nLast [link](https://x.dev/a).';
const ANSWER_READ = 'First bold line.\n\nconst a = 1;\n\nLast link (https://x.dev/a).';

describe('a long press on the text of a conversation', () => {
  it('on an answer copies its Markdown source, and closes', async () => {
    await show(answer(text(ANSWER)));
    await hold(screen.getByText('First bold line.'));
    expect(options()).toEqual(['Copy', 'Select text']);
    await choose('Copy');
    expect(copied()).toEqual([ANSWER]);
    expect(closed()).toBe(true);
  });

  it('on a code block copies the code alone, or the whole answer it is part of', async () => {
    await show(answer(text(ANSWER)));
    await hold(screen.getByTestId('code-body'));
    expect(options()).toEqual(['Copy', 'Copy the whole answer', 'Select text']);
    await choose('Copy');
    await hold(screen.getByTestId('code-body'));
    await choose('Copy the whole answer');
    expect(copied()).toEqual(['const a = 1;', ANSWER]);
  });

  it('leaves the touch to the code and the table, which scroll sideways: on Android one claimed around them holds a slow drag still', async () => {
    await show(answer(text(`${ANSWER}\n\n| Name | Size |\n| --- | --- |\n| page | 12 |`)));
    for (const inside of [screen.getByTestId('code-body'), screen.getByText('page')]) {
      const claims: string[] = [];
      for (let node = inside.parent; node && node.props.testID !== 'transcript'; node = node.parent) {
        if (node.type !== 'RCTScrollView' && node.props.onStartShouldSetResponder?.()) claims.push(String(node.props.testID ?? node.type));
      }
      expect(claims).toEqual([]);
    }
  });

  it('on one part of an answer offers the whole of it, without its thoughts', async () => {
    await show(answer(text('One.'), { type: 'thinking', text: 'Hmm.' }, text('Two.')));
    await hold(screen.getByText('Two.'));
    await choose('Copy');
    await hold(screen.getByText('Two.'));
    await choose('Copy the whole answer');
    expect(copied()).toEqual(['Two.', 'One.\n\nTwo.']);
  });

  it('on a message copies all of it, also what is folded', async () => {
    const long = Array.from({ length: 60 }, (_, i) => `Line ${i}`).join('\n\n');
    await show(user(long));
    await hold(screen.getByText('Line 0'));
    expect(options()).toEqual(['Copy', 'Select text']);
    await choose('Copy');
    expect(copied()).toEqual([long]);
  });

  it('on a step copies its command or its output, whole', async () => {
    const output = Array.from({ length: 30 }, (_, i) => `out ${i}`).join('\n');
    await show(tool({ args: { command: 'npm test' }, output }));
    await hold(screen.getAllByText('npm test').at(-1)!);
    await choose('Copy');
    await hold(screen.getByLabelText('Output'));
    await choose('Copy');
    expect(copied()).toEqual(['npm test', output]);
  });

  it('on a thought or a report copies it', async () => {
    const report: CustomItem = { kind: 'custom', key: 'r', customType: 'note', text: 'It went well.', details: null };
    const { again } = await show(answer({ type: 'thinking', text: 'Which file first?' }, text('Done.')));
    await tap(screen.getByLabelText('Thought'));
    await hold(screen.getByText('Which file first?'));
    expect(options()).toEqual(['Copy', 'Select text']);
    await choose('Copy');
    await again(report);
    await tap(screen.getByRole('button', { name: /note/i }));
    await hold(screen.getAllByText('It went well.').at(-1)!);
    await choose('Copy');
    expect(copied()).toEqual(['Which file first?', 'It went well.']);
  });

  it('leaves out control and direction characters, keeping tabs and lines', async () => {
    await show(answer(text('Safe\u202e\u0007 text\n\n```\na\tb\r\nc\n```')));
    await hold(screen.getByText(/^Safe/));
    await choose('Copy');
    expect(copied()).toEqual(['Safe text\n\n```\na\tb\nc\n```']);
  });

  it('says so when it could not be copied', async () => {
    jest.mocked(Clipboard.setStringAsync).mockRejectedValueOnce(new Error('no clipboard'));
    await show(answer(text('Hello.')));
    await hold(screen.getByText('Hello.'));
    await choose('Copy');
    expect(screen.getByRole('alert')).toHaveTextContent('Couldn’t copy it.');
  });
});

describe('Select text', () => {
  const field = (hidden = false) => screen.getByTestId('selectable-text', { includeHiddenElements: hidden });

  it.each(['ios', 'android'] as const)('shows the whole text in one read-only field on %s, and leaves nothing selected', async (os) => {
    const was = Platform.OS;
    Platform.OS = os;
    try {
      await show(answer(text(ANSWER)));
      await hold(screen.getByText('First bold line.'));
      await choose('Select text');
      expect(screen.getAllByTestId('selectable-text')).toHaveLength(1);
      if (os === 'ios') expect(field().props).toMatchObject({ value: ANSWER_READ, editable: false, multiline: true, scrollEnabled: false });
      else {
        expect(field()).toHaveTextContent(ANSWER_READ, { normalizer: (s: string) => s } as never);
        expect(field().props.selectable).toBe(true);
      }
      await act(async () => void back.press());
      if (os === 'android') {
        expect(closed()).toBe(false);
        expect(StyleSheet.flatten(field(true).props.style).display).toBe('none');
        await act(async () => void jest.advanceTimersByTime(100));
      }
      expect(closed()).toBe(true);
      expect(screen.queryByTestId('selectable-text')).toBeNull();
    } finally {
      Platform.OS = was;
    }
  });

  it('stays open when the row it came from goes away', async () => {
    const { again } = await show(tool({ output: 'boom' }));
    await hold(screen.getByLabelText('Output'));
    await choose('Select text');
    await again(user('Next'));
    expect(field().props.value).toBe('boom');
  });

  const MARKS = '# Not **a** title\n- `x`';
  const selected = async (what: Parameters<typeof hold>[0]) => {
    await hold(what);
    await choose('Select text');
    return field().props.value as string;
  };

  it('shows an answer without its marks, while both copies keep them', async () => {
    await show(answer(text('## One'), { type: 'thinking', text: 'Hmm.' }, text('**Two.**')));
    expect(await selected(screen.getByText('Two.'))).toBe('Two.');
    await act(async () => void back.press());
    await hold(screen.getByText('Two.'));
    await choose('Copy');
    await hold(screen.getByText('Two.'));
    await choose('Copy the whole answer');
    expect(copied()).toEqual(['**Two.**', '## One\n\n**Two.**']);
  });

  it('shows without marks to a screen reader’s action too', async () => {
    await show(answer(text('**Two.**')));
    await fireEvent(screen.getByText('Two.'), 'accessibilityAction', { nativeEvent: { actionName: 'selectText' } });
    expect(field().props.value).toBe('Two.');
  });

  it('shows the Center’s last answer without marks, all of it', async () => {
    const lines = Array.from({ length: 40 }, (_, i) => `Line **${i}**`);
    await render(<SheetHost><Said text={lines.join('\n\n')} /></SheetHost>);
    expect(await selected(screen.getByTestId('center-said'))).toBe(lines.join('\n\n').replaceAll('**', ''));
  });

  it('shows a Markdown file or memory without marks', async () => {
    await render(<SheetHost><Markdown text={'# Title\n\n**Body.**'} /></SheetHost>);
    expect(await selected(screen.getByText('Title'))).toBe('Title\n\nBody.');
  });

  it('keeps what the person wrote exactly', async () => {
    await show(user(MARKS));
    expect(await selected(screen.getByText('Not a title'))).toBe(MARKS);
  });

  it('keeps a step’s output exactly', async () => {
    await show(tool({ output: MARKS }));
    expect(await selected(screen.getByLabelText('Output'))).toBe(MARKS);
  });

  it('keeps a code block pressed by itself exactly', async () => {
    await show(answer(text('```md\n' + MARKS + '\n```')));
    expect(await selected(screen.getByTestId('code-body'))).toBe(MARKS);
  });

  it('keeps a thought exactly', async () => {
    await show(answer({ type: 'thinking', text: MARKS }, text('Done.')));
    await tap(screen.getByLabelText('Thought'));
    expect(await selected(screen.getAllByText(MARKS).at(-1)!)).toBe(MARKS);
  });
});

describe('what the conversation keeps', () => {
  const inPlace = () => (JSON.stringify(screen.toJSON()).match(/"selectable":true/g) ?? []).length;

  it('has no text selectable in place', async () => {
    await show(user('Hi'), answer(text(ANSWER)), tool({ args: { command: 'ls' }, output: 'a' }));
    expect(inPlace()).toBe(0);
  });

  it('opens a link with a tap, and only the sheet with a long press', async () => {
    await show(answer(text(ANSWER)));
    await hold(screen.getByRole('link'));
    expect(options()).toEqual(['Copy', 'Select text']);
    expect(openURL).not.toHaveBeenCalled();
    await choose('Copy');
    await tap(screen.getByRole('link'));
    expect(openURL).toHaveBeenCalledWith('https://x.dev/a');
  });

  it('offers the same to a screen reader, on what it reads', async () => {
    await show(answer(text(ANSWER)));
    const code = screen.getByTestId('code-body');
    expect(code.props.accessibilityActions).toEqual([
      { name: 'copy', label: 'Copy' },
      { name: 'copyAnswer', label: 'Copy the whole answer' },
      { name: 'selectText', label: 'Select text' },
    ]);
    const act = (actionName: string) => fireEvent(code, 'accessibilityAction', { nativeEvent: { actionName } });
    await act('copy');
    await act('copyAnswer');
    expect(copied()).toEqual(['const a = 1;', ANSWER]);
    await act('selectText');
    expect(screen.getByTestId('selectable-text').props.value).toBe('const a = 1;');
    expect(screen.getByText('First bold line.').props.accessibilityActions.map((a: { name: string }) => a.name)).toEqual(['copy', 'selectText']);
  });
});

describe('the other places with the same text', () => {
  it('the Center’s last answer: a tap opens its session, a long press only the sheet, with all of it', async () => {
    const onOpen = jest.fn();
    const long = Array.from({ length: 40 }, (_, i) => `Line ${i}`).join('\n\n');
    await render(<SheetHost><Said text={long} onOpen={onOpen} /></SheetHost>);
    const card = screen.getByTestId('center-said');
    await hold(card);
    expect(onOpen).not.toHaveBeenCalled();
    await choose('Copy');
    expect(copied()).toEqual([long]);
    expect(card.props.accessibilityActions.map((a: { name: string }) => a.name)).toEqual(['copy', 'selectText']);
    await tap(card);
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it('a Markdown file or memory', async () => {
    await render(<SheetHost><Markdown text={'# Title\n\nBody.'} /></SheetHost>);
    await hold(screen.getByText('Title'));
    await choose('Copy');
    expect(copied()).toEqual(['# Title\n\nBody.']);
  });

  it('a background job’s output', async () => {
    const job = { id: 'j1', state: 'done', command: 'make' } as unknown as Job;
    const controls = { readJobs: async () => undefined, jobOutput: async () => ({ output: 'one\ntwo\n', truncated: false }) } as unknown as SessionControls;
    await render(<SheetHost><JobsSheet controls={controls} jobs={[job]} onClose={() => undefined} /></SheetHost>);
    await tap(within(screen.getByTestId('job-row-j1')).getAllByRole('button')[0]);
    await hold(screen.getByText('two'));
    await choose('Copy');
    expect(copied()).toEqual(['one\ntwo\n']);
  });
});
