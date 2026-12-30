import type { SessionSubagent } from '../../../relay/protocol';
import { countGroups, firstLit, lights } from '../groups';
import type { MapItem } from '../../mapShape';
import { layoutMap, type MapWanted } from '../mapLayout';
import type { CenterSession, CenterSessionState, MachineBox } from '../../rules';

const session = (id: string, state: CenterSessionState = 'working', over: Partial<CenterSession> = {}): CenterSession => ({ key: `m1/${id}`, machineId: 'm1', machineName: 'Box', sessionId: id, title: id, folder: 'shop', state, ...over });
const agents = (count: number, more = 0) => ({ rev: 1, more, shown: Array.from({ length: count }, (_, i): SessionSubagent => ({ id: `${i}`, name: `W${i}`, agent: 'w', state: 'running' })) });
const box = (machineId: string, cards: CenterSession[], folded: CenterSession[] = []): MachineBox => ({ machineId, name: machineId, connection: 'connected', count: cards.length + folded.length, cards, folded });
const todo = { done: 1, doing: 1, blocked: 0, total: 3, rev: 1 };
const lay = (boxes: MachineBox[], over: Partial<MapWanted> = {}) => layoutMap({ boxes, open: new Set(), most: new Map(), width: 390, scale: 1, ...over });
const of = (items: readonly MapItem[], kind: MapItem['kind']) => items.filter((item) => item.kind === kind);
const bottom = ({ top, height }: { top: number; height: number }) => top + height;

describe('where everything of the map goes', () => {
  it('gives a card 52, 32 more with tasks and 22 more with why it failed', () => {
    const { items } = lay([box('m1', [session('a'), session('b', 'working', { todo }), session('c', 'failed', { why: 'Rate limited' }), session('d', 'failed', { why: 'Rate limited', todo })])]);
    expect(items.map(({ height }) => height)).toEqual([52, 84, 74, 106]);
    expect(items.map(({ left, width }) => [left, width])).toEqual(items.map(() => [20, 296]));
  });

  it('hangs up to three subagents of 44 from a card, each by a line, and one line for the rest', () => {
    const { items, lines } = lay([box('m1', [session('a', 'working', { subagents: agents(4, 2) }), session('b')])]);
    expect(items.map(({ kind }) => kind)).toEqual(['card', 'agent', 'agent', 'agent', 'more', 'card']);
    const [card, first, , , more] = items;
    expect(more).toMatchObject({ kind: 'more', count: 3, height: 44 });
    expect(of(items, 'agent').map(({ height }) => height)).toEqual([44, 44, 44]);
    expect(lines).toHaveLength(4);
    expect(lines[0]).toEqual({
      key: first.key,
      from: card.key,
      to: first.key,
      points: [
        [card.left + 13, bottom(card)],
        [card.left + 13, first.top + 22],
        [first.left, first.top + 22],
      ],
    });
  });

  it('folds the quiet ones in a line, and shows them under it when it opens', () => {
    const boxes = [box('m1', [session('a')], [session('i', 'idle'), session('z', 'asleep')]), box('m2', [session('x')])];
    const shut = lay(boxes);
    const open = lay(boxes, { open: new Set(['m1']) });
    expect(shut.items.map(({ kind }) => kind)).toEqual(['card', 'fold', 'card']);
    expect(open.items.map(({ kind }) => kind)).toEqual(['card', 'fold', 'quiet', 'quiet', 'card']);
    expect(open.items[1]).toMatchObject({ top: shut.items[1].top, open: true });
    expect(open.boxes[1].top).toBeGreaterThan(shut.boxes[1].top);
  });

  it('has a line to try again first in the box of a machine out of reach, and in no other', () => {
    const near = [box('m1', [session('a')])];
    const line = (connection: MachineBox['connection']) => of(lay([{ ...near[0], connection }]).items, 'retry');
    for (const connection of ['unreachable', 'refused', 'closed'] as const) expect(line(connection)).toMatchObject([{ machineId: 'm1', top: lay(near).items[0].top, height: 44 }]);
    for (const connection of ['connected', 'connecting'] as const) expect(line(connection)).toEqual([]);
    const { items } = lay([{ ...near[0], connection: 'unreachable' }]);
    expect(items.map(({ kind }) => kind)).toEqual(['retry', 'card']);
  });

  it('shows a long list a part at a time', () => {
    const cards = Array.from({ length: 35 }, (_, i) => session(`${i}`));
    const quiet = Array.from({ length: 70 }, (_, i) => session(`i${i}`, 'idle'));
    const { items } = lay([box('m1', cards, quiet)], { open: new Set(['m1']), most: new Map([['m1/quiet', 60]]) });
    expect(of(items, 'card')).toHaveLength(30);
    expect(of(items, 'quiet')).toHaveLength(60);
    expect(of(items, 'rest').map((item) => item.kind === 'rest' && [item.list, item.sessions.length])).toEqual([
      ['m1/cards', 5],
      ['m1/quiet', 10],
    ]);
  });

  it('has a box with only its name for a machine with nothing to show', () => {
    const { boxes, items, height } = lay([box('m1', [])]);
    expect(items).toEqual([]);
    expect(boxes[0].height).toBeGreaterThanOrEqual(44);
    expect(height).toBe(boxes[0].height);
    expect(lay([])).toMatchObject({ boxes: [], items: [], lines: [], height: 0 });
  });

  it.each([
    [320, 1],
    [390, 1],
    [412, 1.3],
    [412, 2],
    [760, 3.1],
  ])('at %d dp and text of %d keeps everything in its box, apart, in order and 44 to the finger', (width, scale) => {
    const machines = Array.from({ length: 5 }, (_, m) => {
      const cards = Array.from({ length: 4 }, (__, i) => session(`${m}-${i}`, i ? 'failed' : 'needs', { machineId: `m${m}`, todo, why: 'x', subagents: agents(3, 1) }));
      return box(`m${m}`, cards, [session(`q${m}`, 'idle')]);
    });
    const { boxes, items, height } = lay(machines, { width, scale, open: new Set(['m2']) });
    let last = 0;
    for (const item of items) {
      const around = boxes.find((one) => one.box.machineId === item.machineId)!;
      expect(item.height).toBeGreaterThanOrEqual(44);
      expect(item.top).toBeGreaterThanOrEqual(Math.max(last, around.top + around.head));
      expect(item.left).toBeGreaterThan(around.left);
      expect(item.left + item.width).toBeLessThan(around.left + around.width);
      expect(bottom(item)).toBeLessThan(bottom(around));
      last = bottom(item);
    }
    expect(boxes.every((one) => one.left >= 0 && one.left + one.width <= width)).toBe(true);
    expect(height).toBe(bottom(boxes[4]));
    expect(new Set(items.map(({ key }) => key)).size).toBe(items.length);
  });

  it('grows its rows with the text', () => {
    const boxes = [box('m1', [session('a', 'failed', { why: 'x', todo, subagents: agents(1) })])];
    const [one, more, twice] = [1, 1.3, 2].map((scale) => lay(boxes, { scale }));
    for (const i of [0, 1]) {
      expect(more.items[i].height).toBeGreaterThan(one.items[i].height);
      expect(twice.items[i].height).toBeGreaterThan(more.items[i].height);
    }
    expect([one.titleLines, twice.titleLines]).toEqual([1, 2]);
  });
});

describe('the five counts', () => {
  it('are always five, and what is out of reach is in none', () => {
    const all = [session('a', 'needs'), session('b', 'working'), session('c', 'idle'), session('d', 'asleep'), session('e', 'away')];
    expect(countGroups(all)).toEqual({ needs: 1, failed: 0, working: 1, review: 0, paused: 2 });
  });

  it('light up the cards in that state with what hangs from them, and the fold that has them', () => {
    const { items } = lay([box('m1', [session('a', 'needs'), session('b', 'working', { subagents: agents(1) })], [session('c', 'idle')])]);
    const lit = (group: Parameters<typeof lights>[0]) => items.filter((item) => lights(group, item)).map(({ kind }) => kind);
    expect(lit('needs')).toEqual(['card']);
    expect(lit('working')).toEqual(['card', 'agent']);
    expect(lit('paused')).toEqual(['fold']);
    expect(lit(null)).toHaveLength(items.length);
    expect(firstLit('working', items)).toBe(items[1]);
    expect(firstLit('failed', items)).toBeNull();
  });
});
