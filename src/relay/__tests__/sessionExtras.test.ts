import { parseQuestionDetails, parseSessions, type SessionEntry } from '../protocol';

const only = (extra: Record<string, unknown>): SessionEntry => {
  const [entry] = parseSessions({ type: 'sessions', sessions: [{ id: 'a', title: 'A', state: 'waiting', ...extra }] });
  return entry;
};
const BARE = { id: 'a', title: 'A', state: 'waiting' };
const ASKS = { id: 'q1', method: 'select', title: 'Which color?', asked: 5, options: ['Red', 'Blue'] };
const TODO = { done: 1, doing: 1, blocked: 0, total: 3, rev: 7, now: 'Write the fix' };
const HELPER = { id: 't1', name: 'Reader', agent: 'gentle-ai-reader', state: 'running', task: 'Read it' };

describe('the question of a listed session', () => {
  it('comes whole, with what it leaves out empty', () => {
    expect(only({ question: ASKS }).question).toEqual({ id: 'q1', method: 'select', title: 'Which color?', message: '', options: ['Red', 'Blue'], asked: 5, cut: false });
    expect(only({ question: { id: 'q2', method: 'confirm', message: 'rm -rf dist' } }).question).toEqual({ id: 'q2', method: 'confirm', title: '', message: 'rm -rf dist', options: [], cut: false });
  });

  it('keeps a method this app does not know', () => {
    expect(only({ question: { ...ASKS, method: 'slider' } }).question?.method).toBe('slider');
  });

  it.each([
    ['text', 'which?'],
    ['null', null],
    ['a list', []],
    ['one with no id', { ...ASKS, id: '' }],
    ['an id that is not text', { ...ASKS, id: 4 }],
    ['an id past 256 bytes', { ...ASKS, id: 'ñ'.repeat(129) }],
    ['one with no method', { ...ASKS, method: undefined }],
    ['options that are not text', { ...ASKS, options: ['Red', { label: 'Blue' }] }],
    ['options that are not a list', { ...ASKS, options: 'Red' }],
  ])('%s is dropped alone', (_, question) => {
    expect(only({ question, todo: TODO })).toEqual({ ...BARE, todo: TODO });
  });

  it('that says it was cut has no options, for part of a list would pass for all of it', () => {
    expect(only({ question: { ...ASKS, cut: true } }).question).toMatchObject({ cut: true, options: [] });
  });

  it('longer than a list carries is cut here too', () => {
    const long = only({ question: { ...ASKS, title: 'x'.repeat(2000) } }).question!;
    expect(long).toMatchObject({ cut: true, options: [], title: `${'x'.repeat(1200)}…` });
    expect(only({ question: { ...ASKS, options: Array.from({ length: 41 }, (_, i) => `o${i}`) } }).question).toMatchObject({ cut: true, options: [] });
    expect(only({ question: { ...ASKS, options: Array.from({ length: 40 }, (_, i) => `o${i}`) } }).question).toMatchObject({ cut: false });
  });
});

describe('the to-do, the failure and the subagents of a listed session', () => {
  it('come whole', () => {
    expect(only({ todo: TODO, failed: ' rate limited ', subagents: { shown: [HELPER], more: 2, rev: 1 } })).toEqual({
      ...BARE,
      todo: TODO,
      failed: 'rate limited',
      subagents: { shown: [HELPER], more: 2, rev: 1 },
    });
  });

  it('are bounded', () => {
    expect(only({ todo: { ...TODO, now: 'n'.repeat(101) } }).todo?.now).toBe(`${'n'.repeat(100)}…`);
    expect(only({ failed: 'f'.repeat(201) }).failed).toBe(`${'f'.repeat(200)}…`);
    const five = Array.from({ length: 5 }, (_, i) => ({ ...HELPER, id: `t${i}` }));
    expect(only({ subagents: { shown: five, more: 1, rev: 1 } }).subagents).toMatchObject({ shown: [{ id: 't0' }, { id: 't1' }, { id: 't2' }], more: 3 });
  });

  it.each([
    ['a to-do that does not add up', { todo: { ...TODO, done: 3 } }],
    ['an empty to-do', { todo: { done: 0, doing: 0, blocked: 0, total: 0, rev: 1 } }],
    ['a negative count', { todo: { ...TODO, blocked: -1 } }],
    ['half a task', { todo: { ...TODO, done: 0.5 } }],
    ['a to-do past 10000 tasks', { todo: { ...TODO, total: 10001 } }],
    ['a to-do with no rev', { todo: { ...TODO, rev: undefined } }],
    ['a blank failure', { failed: '  ' }],
    ['a failure that is not text', { failed: true }],
    ['subagents with none shown', { subagents: { shown: [], more: 0, rev: 1 } }],
    ['subagents with a state nobody knows', { subagents: { shown: [{ ...HELPER, state: 'odd' }], more: 0, rev: 1 } }],
    ['subagents that are not a list', { subagents: { shown: 'x', more: 0, rev: 1 } }],
  ])('%s is dropped alone', (_, extra) => {
    expect(only({ ...extra, question: ASKS })).toEqual({ ...BARE, question: expect.objectContaining({ id: 'q1' }) });
  });

  it('a malformed subagent leaves the others', () => {
    expect(only({ subagents: { shown: [null, { id: 'x' }, HELPER], more: 0, rev: 1 } }).subagents?.shown).toEqual([HELPER]);
  });
});

describe('what runs a listed session, and the model it goes on with', () => {
  it('come as the server says them', () => {
    expect(only({ agent: 'claude', nextModel: 'antigravity/gemini-3-pro' })).toEqual({ ...BARE, agent: 'claude', nextModel: 'antigravity/gemini-3-pro' });
    expect(only({ agent: 'antigravity' })).toEqual({ ...BARE, agent: 'antigravity' });
    expect(only({ nextModel: `a/${'m'.repeat(510)}` }).nextModel).toHaveLength(512);
  });

  it.each([
    ['an agent nobody knows', { agent: 'newer' }],
    ['an agent that is not text', { agent: 1 }],
    ['a name every object has', { agent: 'constructor' }],
    ['a model with no provider', { nextModel: 'opus' }],
    ['a provider with no model', { nextModel: 'claude-code/' }],
    ['a model past 512 bytes', { nextModel: `a/${'ñ'.repeat(256)}` }],
    ['a model that is not text', { nextModel: { id: 'opus' } }],
  ])('%s is dropped alone', (_, extra) => {
    expect(only({ ...extra, todo: TODO })).toEqual({ ...BARE, todo: TODO });
  });

  it('a server from before says neither', () => {
    expect(only({})).toEqual(BARE);
  });
});

describe('what the agent said of its question', () => {
  const answer = (question: unknown, over = {}) => ({ type: 'response', id: 'r', record: { type: 'response', success: true, data: { question }, ...over } });
  const SAID = { id: 'q1', number: 2, of: 3, descriptions: { Red: ' Warm ', constructor: 'Odd', Blue: '' }, context: { happening: 'It builds', risk: 4, other: 'x' } };

  it('goes only with the question of that id', () => {
    const said = parseQuestionDetails(answer(SAID), 'q1')!;
    expect([said.number, said.of]).toEqual([2, 3]);
    expect([...said.descriptions]).toEqual([['Red', 'Warm'], ['constructor', 'Odd']]);
    expect(said.context).toEqual([['happening', 'It builds']]);
    expect(parseQuestionDetails(answer(SAID), 'q2')).toBeNull();
  });

  it.each([
    ['a refusal', answer(SAID, { success: false })],
    ['nothing', {}],
    ['no question', answer(undefined)],
    ['no numbers', answer({ id: 'q1' })],
    ['a number past the last', answer({ ...SAID, number: 4 })],
  ])('%s is nothing', (_, message) => {
    expect(parseQuestionDetails(message, 'q1')).toBeNull();
  });
});
