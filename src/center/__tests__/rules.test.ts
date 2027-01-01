import type { MachineView } from '../../machines/fleet';
import { NO_CAPABILITIES } from '../../relay/capabilities';
import type { ConnectionState } from '../../relay/client';
import type { SessionEntry, SessionQuestion } from '../../relay/protocol';
import { answeredBy, ownWords } from '../question';
import {
  attend,
  centerSessions,
  columns,
  defaultPlace,
  finds,
  forYou,
  isGone,
  machineBoxes,
  mapBeside,
  NO_ATTENTION,
  places,
  putOff,
  stateOf,
  totals,
  undoPutOff,
  type Attention,
  type CenterSessionState,
} from '../rules';

const entry = (id: string, state: string, over: Partial<SessionEntry> = {}): SessionEntry => ({ id, title: `Title ${id}`, cwd: '/home/me/shop', state, ...over });

const machine = (id: string, sessions: SessionEntry[], over: Partial<MachineView> = {}): MachineView => ({
  machine: { id, name: id.toUpperCase(), host: id, port: 47471, kind: 'tailnet' } as unknown as MachineView['machine'],
  state: 'connected',
  sessions,
  listed: true,
  reason: null,
  capabilities: NO_CAPABILITIES,
  via: null,
  unreachable: [],
  ...over,
});

const keys = (list: readonly { key: string }[]) => list.map((s) => s.key);

describe('the state of a session, the first that holds', () => {
  it.each<[string, ConnectionState, Partial<SessionEntry>, boolean, CenterSessionState]>([
    ['waiting needs you', 'connected', { state: 'waiting' }, false, 'needs'],
    ['waiting comes before finished', 'connected', { state: 'waiting' }, true, 'needs'],
    ['an error failed', 'connected', { state: 'error' }, false, 'failed'],
    ['an error comes before finished', 'connected', { state: 'error' }, true, 'failed'],
    ['working works', 'connected', { state: 'working' }, false, 'working'],
    ['working again is not finished', 'connected', { state: 'working' }, true, 'working'],
    ['finished unseen', 'connected', { state: 'idle' }, true, 'finished'],
    ['finished stays so once asleep', 'connected', { state: 'idle', hibernated: true }, true, 'finished'],
    ['idle', 'connected', { state: 'idle' }, false, 'idle'],
    ['asleep', 'connected', { state: 'idle', hibernated: true }, false, 'asleep'],
    ['a state this app does not know claims nothing', 'connected', { state: 'dreaming' }, false, 'idle'],
    ['none said', 'connected', { state: undefined }, false, 'idle'],
    ['out of reach', 'unreachable', { state: 'waiting' }, true, 'away'],
    ['reconnecting', 'connecting', { state: 'working' }, false, 'away'],
    ['refused', 'refused', { state: 'error' }, false, 'away'],
    ['its last turn failed', 'connected', { state: 'idle', failed: 'rate limited' }, false, 'failed'],
    ['its last turn failed, unseen', 'connected', { state: 'idle', failed: 'rate limited' }, true, 'failed'],
    ['waiting comes before a failure', 'connected', { state: 'waiting', failed: 'rate limited' }, false, 'needs'],
  ])('%s', (_, connection, over, finished, expected) => {
    expect(stateOf(connection, entry('a', 'idle', over), finished)).toBe(expected);
  });
});

describe('the sessions', () => {
  it('carry their title, folder, machine, state, time and failure', () => {
    const [s] = centerSessions([machine('box', [entry('a', 'error', { since: 7, error: 'npm test failed' })])], []);
    expect(s).toEqual({ key: 'box/a', machineId: 'box', machineName: 'BOX', sessionId: 'a', title: 'Title a', folder: 'shop', cwd: '/home/me/shop', state: 'failed', since: 7, why: 'npm test failed' });
  });

  it('take the workspace’s own name, and tell two folders called the same apart', () => {
    const view = machine('box', [entry('a', 'idle'), entry('b', 'idle', { cwd: '/srv/shop' }), entry('c', 'idle', { cwd: '/home/me/docs' })]);
    expect(centerSessions([view], [], { 'box:/home/me/docs': 'Manual' }).map((s) => s.folder)).toEqual(['me/shop', 'srv/shop', 'Manual']);
  });

  it('keep the server’s order, name an untitled one by its folder, and take one with no folder', () => {
    const view = machine('box', [entry('z', 'idle', { title: ' ' }), entry('b', 'idle', { cwd: undefined }), entry('a', 'idle')]);
    expect(centerSessions([view], []).map((s) => [s.sessionId, s.title, s.folder])).toEqual([
      ['z', 'shop', 'shop'],
      ['b', 'Title b', ''],
      ['a', 'Title a', 'shop'],
    ]);
  });

  it('leave out a closed one, listed or not', () => {
    expect(keys(centerSessions([machine('box', [entry('a', 'idle', { closed: true }), entry('b', 'idle')])], []))).toEqual(['box/b']);
  });

  it('say nothing of what one did on a machine out of reach', () => {
    const [s] = centerSessions([machine('box', [entry('a', 'error', { since: 7, error: 'failed' })], { state: 'unreachable' })], []);
    expect(s).toMatchObject({ state: 'away', title: 'Title a' });
    expect(s).not.toHaveProperty('why');
    expect(s).not.toHaveProperty('since');
  });
});

const sessionsOf = (list: SessionEntry[]) => centerSessions([machine('box', list)], []);

describe('who needs you', () => {
  it('goes from the oldest, the ones with no known time last', () => {
    const list = sessionsOf([entry('new', 'waiting', { since: 30 }), entry('none', 'waiting'), entry('old', 'waiting', { since: 10 }), entry('busy', 'working', { since: 1 })]);
    expect(keys(forYou(list, []))).toEqual(['box/old', 'box/new', 'box/none']);
  });

  it('puts the ones left for later at the end, in the order they were', () => {
    const list = sessionsOf([entry('a', 'waiting', { since: 1 }), entry('b', 'waiting', { since: 2 }), entry('c', 'waiting', { since: 3 })]);
    const later = [
      { key: 'box/b', since: 2 },
      { key: 'box/a', since: 1 },
    ];
    expect(keys(forYou(list, later))).toEqual(['box/c', 'box/b', 'box/a']);
  });

  it('gives one that asks something new its own place again', () => {
    const list = sessionsOf([entry('a', 'waiting', { since: 5 }), entry('b', 'waiting', { since: 9 })]);
    expect(keys(forYou(list, [{ key: 'box/a', since: 1 }]))).toEqual(['box/a', 'box/b']);
  });
});

describe('Later', () => {
  const asks = (since: number) => machine('box', [entry('a', 'waiting', { since })]);
  const [session] = centerSessions([asks(1)], []);

  it('stays while the same question waits, also through a machine out of reach', () => {
    const put = putOff(NO_ATTENTION, session);
    expect(put.later).toEqual([{ key: 'box/a', since: 1 }]);
    expect(attend(put, [asks(1)], null).later).toEqual(put.later);
    expect(attend(put, [{ ...asks(1), state: 'unreachable' }], null).later).toEqual(put.later);
  });

  it('ends with a new question, with Undo, and with the session', () => {
    const put = putOff(NO_ATTENTION, session);
    expect(attend(put, [asks(2)], null).later).toEqual([]);
    expect(undoPutOff(put, 'box/a').later).toEqual([]);
    expect(attend(put, [machine('box', [])], null).later).toEqual([]);
    expect(attend(put, [], null).later).toEqual([]);
  });

  it('put off twice goes last once', () => {
    const [a, b] = sessionsOf([entry('a', 'waiting', { since: 1 }), entry('b', 'waiting', { since: 2 })]);
    expect(putOff(putOff(putOff(NO_ATTENTION, a), b), a).later.map((l) => l.key)).toEqual(['box/b', 'box/a']);
  });
});

describe('finished while its conversation wasn’t on screen', () => {
  const follow = (steps: [string | null, string | null][], over: Partial<SessionEntry> = {}) =>
    steps.reduce<Attention>((was, [state, shown]) => attend(was, [machine('box', state === null ? [] : [entry('a', state, { ...over })])], shown), NO_ATTENTION).finished;

  it.each<[string, [string | null, string | null][], string[]]>([
    ['worked and stopped, unseen', [['working', null], ['idle', null]], ['box/a']],
    ['with another one on screen', [['working', 'box/b'], ['idle', 'box/b']], ['box/a']],
    ['through a question', [['working', null], ['waiting', null], ['idle', null]], ['box/a']],
    ['left while it worked', [['working', 'box/a'], ['working', null], ['idle', null]], ['box/a']],
    ['stopped on screen', [['working', null], ['idle', 'box/a'], ['idle', null]], []],
    ['only ever on screen', [['working', 'box/a'], ['idle', 'box/a'], ['idle', null]], []],
    ['opened since', [['working', null], ['idle', null], ['idle', 'box/a'], ['idle', null]], []],
    ['at work again', [['working', null], ['idle', null], ['working', null]], []],
    ['failed instead', [['working', null], ['error', null], ['idle', null]], []],
    ['idle when first seen', [['idle', null], ['idle', null]], []],
    ['closed', [['working', null], ['idle', null], [null, null]], []],
  ])('%s', (_, steps, expected) => {
    expect(follow(steps)).toEqual(expected);
  });

  it('waits for the list of a machine that comes back', () => {
    const working = attend(NO_ATTENTION, [machine('box', [entry('a', 'working')])], null);
    const away = attend(working, [machine('box', [entry('a', 'idle')], { state: 'connecting' })], null);
    const unlisted = attend(away, [machine('box', [entry('a', 'idle')], { listed: false })], null);
    expect(unlisted.finished).toEqual([]);
    expect(attend(unlisted, [machine('box', [entry('a', 'idle')])], null).finished).toEqual(['box/a']);
  });

  it('is the same object while nothing changes', () => {
    const working = attend(NO_ATTENTION, [machine('box', [entry('a', 'working')])], null);
    expect(attend(working, [machine('box', [entry('a', 'working')])], null)).toBe(working);
    expect(attend(NO_ATTENTION, [machine('box', [entry('a', 'idle')])], null)).toBe(NO_ATTENTION);
  });
});

describe('the counts line', () => {
  it('counts each state that has any, in the desktop’s order', () => {
    const near = machine('box', [entry('i', 'idle'), entry('s', 'idle', { hibernated: true }), entry('f', 'idle'), entry('w', 'working'), entry('e', 'error'), entry('n', 'waiting'), entry('m', 'waiting')]);
    const far = machine('lap', [entry('x', 'waiting')], { state: 'unreachable' });
    expect(totals(centerSessions([near, far], ['box/f']))).toEqual([
      ['needs', 2],
      ['failed', 1],
      ['working', 1],
      ['finished', 1],
      ['idle', 1],
      ['asleep', 1],
      ['away', 1],
    ]);
  });
});

describe('the machine boxes', () => {
  const near = machine('box', [entry('i', 'idle'), entry('s', 'idle', { hibernated: true }), entry('d', 'idle'), entry('w', 'working'), entry('e', 'error'), entry('n', 'waiting')]);
  const far = machine('lap', [entry('x', 'waiting', { title: 'Migración', cwd: '/srv/api' })], { state: 'unreachable' });
  const empty = machine('vps', []);
  const all = [near, far, empty];
  const sessions = centerSessions(all, ['box/d']);

  it('give a card to what needs you, failed, works or finished, and fold the idle and asleep ones', () => {
    const [box] = machineBoxes(all, sessions, '', null);
    expect(box).toMatchObject({ machineId: 'box', name: 'BOX', connection: 'connected', count: 6 });
    expect(keys(box.cards)).toEqual(['box/d', 'box/w', 'box/e', 'box/n']);
    expect(keys(box.folded)).toEqual(['box/i', 'box/s']);
  });

  it('fold every session of a machine out of reach, and keep a machine with none', () => {
    const [, lap, vps] = machineBoxes(all, sessions, '', null);
    expect(lap).toMatchObject({ connection: 'unreachable', count: 1, cards: [] });
    expect(keys(lap.folded)).toEqual(['lap/x']);
    expect(vps).toMatchObject({ count: 0, cards: [], folded: [] });
  });

  it('give the chosen one a card, whatever it does', () => {
    const [box] = machineBoxes(all, sessions, '', 'box/s');
    expect(keys(box.cards)).toContain('box/s');
    expect(keys(box.folded)).toEqual(['box/i']);
  });

  it('give a quiet one that is tied to another by an arrow a card too, in its place', () => {
    const [box, lap] = machineBoxes(all, sessions, '', null, new Set(['box/i', 'lap/x']));
    expect(keys(box.cards)).toEqual(keys(sessions.filter(({ machineId, key }) => machineId === 'box' && key !== 'box/s')));
    expect(keys(box.folded)).toEqual(['box/s']);
    expect([keys(lap.cards), keys(lap.folded)]).toEqual([['lap/x'], []]);
  });

  it('show only what a search finds, as cards, folded or not', () => {
    const found = machineBoxes(all, sessions, ' migracion ', null);
    expect(found.map((b) => [b.machineId, b.count, keys(b.cards), b.folded.length])).toEqual([['lap', 1, ['lap/x'], 0]]);
    expect(machineBoxes(all, sessions, 'zzz', null)).toEqual([]);
  });
});

describe('the search', () => {
  const [s] = centerSessions([machine('box', [entry('a', 'idle', { title: 'Fix the Ícono' })])], []);
  it.each([
    ['its title', 'fix the', true],
    ['whatever its accents and case', 'ICONO', true],
    ['its folder', 'sho', true],
    ['its machine', 'box', true],
    ['nothing else', 'home', false],
    ['a blank one is no search', '  ', true],
  ])('%s', (_, query, expected) => {
    expect(finds(query, s)).toBe(expected);
  });
});

describe('a session that is gone', () => {
  const listed = machine('box', [entry('a', 'idle'), entry('c', 'idle', { closed: true })]);
  it.each<[string, MachineView[], string, boolean]>([
    ['listed', [listed], 'a', false],
    ['no longer listed', [listed], 'b', true],
    ['listed as closed', [listed], 'c', true],
    ['its machine out of reach', [{ ...listed, state: 'unreachable' }], 'b', false],
    ['its machine not listed again yet', [{ ...listed, listed: false }], 'b', false],
    ['its machine removed', [], 'a', true],
  ])('%s', (_, machines, id, expected) => {
    expect(isGone(machines, 'box', id)).toBe(expected);
  });
});

describe('where a new session starts', () => {
  const box = machine('box', [entry('a', 'idle', { since: 1 }), entry('b', 'idle', { since: 9, cwd: '/home/me/docs' })]);
  const far = machine('lap', [entry('x', 'idle', { since: 99, cwd: '/srv/api' })], { state: 'unreachable' });

  it('offers the workspaces of the connected machines, the remembered ones too', () => {
    const list = places([box, far], { 'box:/home/me/docs': 'Manual' }, { box: ['/home/me/blog'] });
    expect(list).toEqual([
      { machineId: 'box', machineName: 'BOX', root: '/home/me/shop', name: 'shop' },
      { machineId: 'box', machineName: 'BOX', root: '/home/me/docs', name: 'Manual' },
      { machineId: 'box', machineName: 'BOX', root: '/home/me/blog', name: 'blog' },
    ]);
  });

  it('is the folder of the newest session within reach, else the first known one, else none', () => {
    expect(defaultPlace(places([box, far]), [box, far])?.name).toBe('docs');
    const bare = machine('box', []);
    expect(defaultPlace(places([bare], {}, { box: ['/home/me/blog'] }), [bare])?.name).toBe('blog');
    expect(defaultPlace([], [bare])).toBeNull();
  });
});

describe('the layout', () => {
  it('puts the map beside the panel from 880 dp', () => {
    expect([879, 880, 881].map(mapBeside)).toEqual([false, true, true]);
  });

  it('shows as many cards side by side as fit, three at most', () => {
    expect([0, 356, 533, 534, 827, 828, 2000].map(columns)).toEqual([1, 1, 1, 2, 2, 3, 3]);
  });
});

const asks = (id: string, over: Partial<SessionQuestion> = {}): SessionQuestion => ({ id, method: 'select', title: 'Which?', message: '', options: ['Red', 'Blue'], asked: 5, cut: false, ...over });

describe('what a newer server says of a session', () => {
  it('is known while its machine is in reach, the question only while it waits', () => {
    const todo = { done: 1, doing: 1, blocked: 0, total: 3, rev: 1, now: 'Fix\u202e it' };
    const told = { question: asks('q'), todo };
    const [waits, works] = centerSessions([machine('m', [entry('a', 'waiting', told), entry('b', 'working', told)])], []);
    expect([waits.question?.id, waits.todo?.total, waits.todo?.now]).toEqual(['q', 3, 'Fix it']);
    expect([works.question, works.todo?.total]).toEqual([undefined, 3]);
    const [away] = centerSessions([machine('m', [entry('a', 'waiting', told)], { state: 'connecting' })], []);
    expect([away.question, away.todo]).toEqual([undefined, undefined]);
  });

  it('has why it failed, from either field', () => {
    const [a, b] = centerSessions([machine('m', [entry('a', 'idle', { failed: 'rate\u0007 limited' }), entry('b', 'error', { error: 'exit 1' })])], []);
    expect([a.why, b.why]).toEqual(['rate limited', 'exit 1']);
  });

  it('does not count a failure as finished', () => {
    const was = attend(NO_ATTENTION, [machine('m', [entry('a', 'working')])], null);
    expect(attend(was, [machine('m', [entry('a', 'idle', { failed: 'no' })])], null)).toMatchObject({ working: [], finished: [] });
  });

  it('orders who needs you by when each asked, not by when it last did anything', () => {
    const list = [machine('m', [entry('a', 'waiting', { since: 1, question: asks('q', { asked: 9 }) }), entry('b', 'waiting', { since: 20, question: asks('q', { asked: 3 }) })])];
    expect(keys(forYou(centerSessions(list, []), []))).toEqual(['m/b', 'm/a']);
  });

  it('put off stays so while the same question waits, and comes back with a new one', () => {
    const at = (question: SessionQuestion, since: number) => [machine('m', [entry('a', 'waiting', { since, question }), entry('b', 'waiting', { since: 50 })])];
    const first = at(asks('q1'), 1);
    const later = putOff(NO_ATTENTION, centerSessions(first, [])[0]);
    const order = (list: MachineView[]) => keys(forYou(centerSessions(list, []), attend(later, list, null).later));
    expect(order(first)).toEqual(['m/b', 'm/a']);
    expect(order(at(asks('q1'), 40))).toEqual(['m/b', 'm/a']);
    expect(order(at(asks('q2'), 1))).toEqual(['m/a', 'm/b']);
  });
});

describe('how a question is answered here', () => {
  it.each<[string, Partial<SessionQuestion>, ReturnType<typeof answeredBy>]>([
    ['a confirmation', { method: 'confirm', options: [] }, 'confirm'],
    ['a line to write', { method: 'input', options: [] }, 'words'],
    ['a list', {}, 'options'],
    ['a list with no options', { options: [] }, 'session'],
    ['a list that takes several', { options: ['[ ] Red', '[x] Blue', 'Done'] }, 'several'],
    ['one with the other marks', { options: ['\u2610 Red', 'Done'] }, 'several'],
    ['one cut', { cut: true }, 'session'],
    ['a confirmation cut', { method: 'confirm', cut: true }, 'session'],
    ['an editor', { method: 'editor' }, 'session'],
    ['a method nobody knows', { method: 'slider' }, 'session'],
  ])('%s', (_, over, expected) => {
    expect(answeredBy(asks('q', over))).toBe(expected);
  });

  it('takes own words by the option each tool of Gentle Shell has for them, and in a line to write', () => {
    expect(ownWords(asks('q', { options: ['Red', 'Type something.'] }))).toBe('Type something.');
    expect(ownWords(asks('q', { options: ['Type your answer', 'Red'] }))).toBe('Type your answer');
    expect(ownWords(asks('q'))).toBeNull();
    expect(ownWords(asks('q', { cut: true, options: ['Type something.'] }))).toBeNull();
  });
});

describe('the cards of the map on a wide window', () => {
  const GAP = 54;
  it.each([[240, 1], [451, 1], [2 * 240 + GAP - 1, 1], [2 * 240 + GAP, 2], [646, 2], [3 * 240 + 2 * GAP, 3], [2000, 3]])('in %d there are %d, none under 240', (width, count) => {
    expect(columns(width)).toBe(count);
    if (width >= 240) expect((width - GAP * (count - 1)) / count).toBeGreaterThanOrEqual(240);
  });
});
