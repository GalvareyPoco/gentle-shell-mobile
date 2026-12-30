import { parseLetters, parseSessions } from '../protocol';

const GOOD = { id: 'm1', from: {}, to: { session: 'p2', name: 'Api' }, said: 'message', text: 'Hi' };
const only = (messages: unknown, over: Record<string, unknown> = {}) => parseLetters({ type: 'sessions', sessions: [{ id: 's1', messages, ...over }] });

describe('the messages a pushed list carries', () => {
  it('say who, to whom, what kind and the words', () => {
    const { letters } = only([
      GOOD,
      { id: null, from: { subagent: 'x', name: null }, to: {}, said: 'result', text: 'Found it' },
      { from: { you: true }, to: {}, said: 'message', text: 'Go on' },
      { id: 'm2', from: { linked: true, name: 'Api · box' }, to: {}, said: 'message', text: 'Yes' },
    ])[0];
    expect(letters).toEqual([
      { id: 'm1', from: { at: 'itself' }, to: { at: 'session', id: 'p2', name: 'Api' }, kind: 'message', text: 'Hi' },
      { from: { at: 'subagent', id: 'x' }, to: { at: 'itself' }, kind: 'result', text: 'Found it' },
      { from: { at: 'you' }, to: { at: 'itself' }, kind: 'message', text: 'Go on' },
      { id: 'm2', from: { at: 'linked', name: 'Api · box' }, to: { at: 'itself' }, kind: 'message', text: 'Yes' },
    ]);
  });

  it.each([
    ['no kind', { said: undefined }],
    ['an unknown kind', { said: 'shout' }],
    ['no words', { text: '  ' }],
    ['words that are no text', { text: 7 }],
    ['an end that is no object', { to: 'p2' }],
    ['an end with an id that is no text', { to: { session: 7 } }],
    ['an end with an endless id', { to: { session: 'x'.repeat(300) } }],
    ['no end that is its session', { from: { session: 'p1' } }],
  ])('leave out one with %s, and keep the others', (_, over) => {
    expect(only([{ ...GOOD, ...over }, GOOD])[0].letters).toHaveLength(1);
  });

  it.each([undefined, null, 7, 'x', {}, [null, 3, []]])('are none when they come as %p', (messages) => {
    expect(only(messages)).toEqual([]);
  });

  it('are bounded: 160 letters, the last 8 of a session, 64 in all, none of a closed one', () => {
    const [{ letters }] = only([...Array.from({ length: 20 }, () => GOOD), { ...GOOD, text: 'é'.repeat(500), to: { session: 'p2', name: 'n'.repeat(500) } }]);
    expect(letters).toHaveLength(8);
    expect(Array.from(letters[7].text)).toHaveLength(161);
    expect(letters[7].to).toMatchObject({ name: `${'n'.repeat(80)}…` });
    const many = parseLetters({ sessions: Array.from({ length: 30 }, (_, i) => ({ id: `${i}`, messages: Array.from({ length: 8 }, () => GOOD) })) });
    expect(many.reduce((count, one) => count + one.letters.length, 0)).toBe(64);
    expect(only([GOOD], { closed: true })).toEqual([]);
  });

  it('find their session by the id its file ends in', () => {
    const piId = (sessionFile: unknown) => parseSessions({ sessions: [{ id: 'a', title: 'A', sessionFile }] })[0].piId;
    expect(['/s/2026-01-02_a-1.jsonl', 'C:\\s\\2026_b-2.jsonl', 'plain'].map(piId)).toEqual(['a-1', 'b-2', 'plain']);
    expect([undefined, 7, '', '/s/', `x_${'y'.repeat(300)}.jsonl`].map(piId)).toEqual([undefined, undefined, undefined, undefined, undefined]);
  });
});
