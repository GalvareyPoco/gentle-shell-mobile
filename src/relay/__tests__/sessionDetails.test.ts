import { parseQuestionDetails, parseSessionDetails, parseSubagentDetails, parseWholeQuestion, type RelayMessage } from '../protocol';

const answer = (data: unknown): RelayMessage => ({ type: 'response', record: { type: 'response', command: 'get_session_details', success: true, data } });
const refused: RelayMessage = { type: 'response', record: { type: 'response', success: false, error: 'Unknown command' } };
const agent = (id: string, over: RelayMessage = {}): RelayMessage => ({ id, name: 'Worker 1', agent: 'gentle-ai-worker 1', state: 'running', task: 'Write it', ...over });

describe('the to-do and the subagents a session’s details tell', () => {
  it('keeps each one alone, bounded, and drops the malformed', () => {
    const told = parseSessionDetails(
      answer({
        todo: [{ title: 'Read it', status: 'done' }, { title: 'x'.repeat(400), status: 'blocked', note: 'the key' }, { title: '' }, null, { title: 'Odd', status: 'dropped' }],
        subagents: [agent('a'), agent('b', { state: 'odd' }), 'x', agent('c', { task: undefined })],
      }),
    )!;
    expect(told.tasks.map(({ status, note }) => [status, note])).toEqual([['done', undefined], ['blocked', 'the key'], ['pending', undefined]]);
    expect(told.tasks[1].title).toHaveLength(301);
    expect(told.subagents.map(({ id }) => id)).toEqual(['a', 'c']);
    expect(parseSessionDetails(answer({ todo: Array(500).fill({ title: 'T' }), subagents: Array.from({ length: 60 }, (_, i) => agent(`${i}`)) }))).toMatchObject({ tasks: { length: 100 }, subagents: { length: 50, 0: { id: '10' } } });
  });

  it('are empty when it says none, and null when it was refused', () => {
    expect(parseSessionDetails(answer({}))).toEqual({ tasks: [], subagents: [] });
    expect(parseSessionDetails(refused)).toBeNull();
    expect(parseSessionDetails({})).toBeNull();
  });
});

describe('what a response tells of one subagent', () => {
  it('has what it needs, was asked, did and said, each bounded', () => {
    const steps = [...Array.from({ length: 8 }, (_, i) => ({ text: `Step ${i}`, state: 'done' })), { text: 'Odd', state: 'odd' }];
    const about = parseSubagentDetails(answer({ subagent: agent('a', { needs: 'answer', question: 'Which?', asked: 'y'.repeat(2000), steps, cut: true, said: 'Half done', failure: 7 }) }), 'a');
    expect(about).toMatchObject({ id: 'a', state: 'running', needs: 'answer', question: 'Which?', cut: true, said: 'Half done' });
    expect(typeof about === 'object' && [about?.asked?.length, about?.steps?.map(({ text }) => text), about?.failure]).toEqual([1001, ['Step 3', 'Step 4', 'Step 5', 'Step 6', 'Step 7'], undefined]);
  });

  it('is unlisted when its session has none by that id, and nothing when it is another one or was refused', () => {
    expect(parseSubagentDetails(answer({}), 'a')).toBe('unlisted');
    expect(parseSubagentDetails(answer({ subagent: agent('b', { needs: 'nothing' }) }), 'a')).toBeNull();
    expect(parseSubagentDetails(answer({ subagent: agent('a') }), 'a')).toBeNull();
    expect(parseSubagentDetails(refused, 'a')).toBeNull();
  });
});

describe('what a session was asked, did and said', () => {
  it('comes bounded, without what is malformed', () => {
    const steps = [{ text: 'Read it', state: 'done' }, { text: 'Odd', state: 'odd' }, null];
    const { card } = parseSessionDetails(answer({ card: true, asked: 'y'.repeat(2000), said: 7, steps }))!;
    expect([card?.asked?.length, card?.said, card?.steps]).toEqual([1001, undefined, [{ text: 'Read it', state: 'done' }]]);
  });

  it('is none when nothing of it is known', () => {
    expect(parseSessionDetails(answer({ card: true, asked: ' ', steps: {} }))!.card).toBeUndefined();
  });
});

describe('a question whole in the details', () => {
  const dialog = (over: RelayMessage) => parseWholeQuestion(answer({ dialog: { id: 'q', method: 'select', title: 'Which?', options: ['A', 'B'], ...over } }), 'q');

  it('is never cut', () => {
    const title = 'x'.repeat(5000);
    expect(dialog({ title })).toEqual({ id: 'q', method: 'select', title, message: '', options: ['A', 'B'], cut: false });
    expect(dialog({ method: 'confirm', message: 'Sure?', options: undefined })).toMatchObject({ method: 'confirm', message: 'Sure?', options: [] });
  });

  it.each<[string, RelayMessage]>([
    ['another one', { id: 'other' }],
    ['a list with an option that isn’t text', { options: ['A', 1] }],
    ['a list without options', { options: undefined }],
    ['an editor', { method: 'editor' }],
    ['a method nobody knows', { method: 'slider' }],
    ['a title that isn’t text', { title: 3 }],
  ])('is none for %s', (_, over) => {
    expect(dialog(over)).toBeNull();
  });

  it('is none when it was refused or isn’t there', () => {
    expect(parseWholeQuestion(refused, 'q')).toBeNull();
    expect(parseWholeQuestion(answer({}), 'q')).toBeNull();
  });
});

it('a question’s descriptions and context come whole up to 4,000 letters', () => {
  const fits = 'x'.repeat(4000);
  const told = parseQuestionDetails(answer({ question: { id: 'q1', number: 1, of: 1, descriptions: { Red: fits, Blue: `${fits}y` }, context: { risk: fits, done: `${fits}y` } } }), 'q1')!;
  expect(told.descriptions.get('Red')).toBe(fits);
  expect(told.descriptions.get('Blue')).toMatch(/^x{3999,4000}…$/);
  expect(new Map(told.context).get('risk')).toBe(fits);
  expect(new Map(told.context).get('done')).toMatch(/^x{3999,4000}…$/);
});
