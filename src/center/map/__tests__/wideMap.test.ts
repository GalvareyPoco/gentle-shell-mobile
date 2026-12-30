import type { SessionSubagent } from '../../../relay/protocol';
import { planMoves } from '../../live/moves';
import { Traffic, type Message, type Party } from '../../live/traffic';
import { arrowsOn, tapOf, wayOf, type Arrow, type At } from '../../live/ways';
import type { MapLayout, Spot } from '../../mapShape';
import { layoutMap, type MapWanted } from '../mapLayout';
import type { CenterSession, MachineBox } from '../../rules';

const session = (id: string, over: Partial<CenterSession> = {}): CenterSession => ({ key: id, machineId: 'm1', machineName: 'Box', sessionId: id, title: id, folder: 'shop', state: 'working', ...over });
const agents = (count: number, more = 0) => ({ rev: 1, more, shown: Array.from({ length: count }, (_, i): SessionSubagent => ({ id: `${i}`, name: `W${i}`, agent: 'w', state: 'running' })) });
const box = (machineId: string, cards: CenterSession[], folded: CenterSession[] = []): MachineBox => ({ machineId, name: machineId, connection: 'connected', count: cards.length + folded.length, cards, folded });
const lay = (boxes: MachineBox[], over: Partial<MapWanted> = {}) => layoutMap({ boxes, open: new Set(), most: new Map(), width: 800, scale: 1, across: 3, ...over });
const todo = { done: 1, doing: 1, blocked: 0, total: 3, rev: 1 };
const bottom = ({ top, height }: Spot) => top + height;
const right = ({ left, width }: Spot) => left + width;
const at = (key: string): Party => ({ at: 'session', key });
const says = (from: Party, to: Party, text = 'Changed how people pay'): Message => ({ from, to, names: ['', ''], kind: 'message', text, when: 0 });
const runs = (way: readonly At[]) => way.slice(1).map((to, i) => [way[i], to] as const);
const spotOf = (layout: MapLayout, wanted: string) => layout.items.find(({ key }) => key === wanted)!;

function arrows(layout: MapLayout, ...pairs: [string, string][]): Arrow[] {
  const traffic = new Traffic();
  for (const [from, to] of pairs) traffic.tell(says(at(from), at(to)), { seen: true }, 0);
  return arrowsOn(layout, traffic.scene.ties, traffic.scene.gone);
}

const goesOver = (way: readonly At[], spot: Spot) =>
  runs(way).some(([a, b]) => Math.max(a[0], b[0]) > spot.left + 1 && Math.min(a[0], b[0]) < right(spot) - 1 && Math.max(a[1], b[1]) > spot.top + 1 && Math.min(a[1], b[1]) < bottom(spot) - 1);
const meet = (one: Spot, other: Spot) => right(one) > other.left && one.left < right(other) && bottom(one) > other.top && one.top < bottom(other);

describe('the map in columns', () => {
  const cards = [session('a'), session('b', { todo, why: 'Rate limited' }), session('c', { subagents: agents(3, 2) }), session('d'), session('e')];
  const layout = lay([box('m1', cards, [session('i', { state: 'idle' }), session('j', { state: 'idle' })]), box('m2', [session('x', { machineId: 'm2' })])], { open: new Set(['m1']) });
  const card = (id: string) => spotOf(layout, id);

  it('has as many cards side by side as it is told, 54 apart, from one edge of the box to the other', () => {
    const [a, b, c, d, e] = ['a', 'b', 'c', 'd', 'e'].map(card);
    expect([b.top, c.top]).toEqual([a.top, a.top]);
    expect([b.left - right(a), c.left - right(b)]).toEqual([54, 54]);
    expect([d.left, e.left]).toEqual([a.left, b.left]);
    const [m1] = layout.boxes;
    expect([m1.left, m1.width]).toEqual([0, 800]);
    expect(a.left).toBe(12);
    expect(Math.abs(right(m1) - right(c) - 12)).toBeLessThan(3);
    expect(card('i')).toMatchObject({ left: 12, width: 776, kind: 'quiet' });
  });

  it('has the cards of a row as tall as the tallest, and the next row under all that hangs from it', () => {
    const [a, b, c, d] = ['a', 'b', 'c', 'd'].map(card);
    expect([a.height, b.height, c.height, d.height]).toEqual([84, 84, 84, 52]);
    const hung = layout.items.filter((item) => (item.kind === 'agent' || item.kind === 'more') && item.session.key === 'c');
    expect(hung).toHaveLength(4);
    for (const item of hung) expect([item.left >= c.left, right(item)]).toEqual([true, right(c)]);
    expect(d.top).toBe(Math.max(...hung.map(bottom)) + 16);
  });

  it('says why one failed on its card only in one column: beside the panel, the panel says it', () => {
    const why = (from: MapLayout) => from.items.flatMap((item) => (item.kind === 'card' && item.why ? [item.why] : []));
    expect(why(layout)).toEqual([]);
    expect(why(lay([box('m1', cards)], { across: undefined, width: 390 }))).toEqual(['Rate limited']);
  });

  it.each([
    [432, 1, 2],
    [700, 1, 3],
    [700, 2, 2],
    [1500, 1.3, 3],
  ])('at %d dp with a text of %d in %d columns has nothing over anything else, all in its box and 44 to the finger', (width, scale, count) => {
    const machines = Array.from({ length: 3 }, (_, m) =>
      box(
        `m${m}`,
        Array.from({ length: 5 }, (__, i) => session(`${m}-${i}`, { machineId: `m${m}`, ...(i % 2 ? { todo } : {}), subagents: agents(i % 4, i % 2) })),
        [session(`q${m}`, { machineId: `m${m}`, state: 'idle' })],
      ),
    );
    const { items, boxes, height } = lay(machines, { width, scale, across: count, open: new Set(['m1']) });
    items.forEach((item, i) => {
      const around = boxes.find((one) => one.box.machineId === item.machineId)!;
      expect(item.height).toBeGreaterThanOrEqual(44);
      expect(item.top).toBeGreaterThanOrEqual(around.top + around.head);
      expect(bottom(item)).toBeLessThan(bottom(around));
      expect(item.left).toBeGreaterThan(around.left);
      expect(right(item)).toBeLessThan(right(around));
      expect(items.slice(i + 1).filter((other) => meet(item, other))).toEqual([]);
    });
    expect(boxes.every((one) => one.left >= 0 && right(one) <= width)).toBe(true);
    expect(height).toBe(bottom(boxes[2]));
  });
});

describe('the ways between columns', () => {
  it.each([
    [432, 2],
    [700, 3],
    [1200, 3],
  ])('at %d dp go over no card nor subagent, from the side of one to the side of the other', (width, across) => {
    const all = Array.from({ length: 12 }, (_, i) => session(`${i}`, { machineId: i < 8 ? 'm1' : 'm2', subagents: agents(i % 4) }));
    const layout = lay([box('m1', all.slice(0, 8)), box('m2', all.slice(8))], { width, across });
    const wrong: string[] = [];
    for (const from of all) {
      for (const to of all) {
        if (from === to) continue;
        const [arrow] = arrows(layout, [from.key, to.key]);
        const { way, words } = arrow;
        const ends = [[way[0], arrow.from], [way.at(-1)!, arrow.to]] as const;
        const right90 = runs(way).every(([a, b]) => a[0] === b[0] || a[1] === b[1]);
        const clear = !layout.items.some((item) => goesOver(way, item));
        const joins = ends.every(([[x, y], card]) => (x === card.left || x === right(card)) && y > card.top && y < card.top + 52);
        const inside = way.every(([x]) => x > 0 && x < width);
        const says = !!words && !goesOver(way, words) && !layout.items.some((item) => meet(item, words));
        if (!(right90 && clear && joins && inside && says)) wrong.push(`${from.key} to ${to.key}: ${JSON.stringify({ right90, clear, joins, inside, says })}`);
      }
    }
    expect(wrong).toEqual([]);
  });

  const layout = lay([box('m1', ['a', 'b', 'c', 'd', 'e'].map((id) => session(id))), box('m2', [session('x', { machineId: 'm2' })])]);
  const card = (id: string) => spotOf(layout, id);

  it('are straight to the one beside, and by the room between the columns to the ones over and under', () => {
    const [a, b, d] = ['a', 'b', 'd'].map(card);
    expect(arrows(layout, ['a', 'b'])[0].way).toEqual([
      [right(a), a.top + 26],
      [b.left, a.top + 26],
    ]);
    expect(arrows(layout, ['b', 'a'])[0].way).toEqual([
      [b.left, a.top + 26],
      [right(a), a.top + 26],
    ]);
    expect(arrows(layout, ['d', 'a'])[0].way).toEqual([
      [right(d), d.top + 26],
      [right(d) + 27, d.top + 26],
      [right(d) + 27, a.top + 26],
      [right(a), a.top + 26],
    ]);
  });

  it('go by the left of the boxes to another machine', () => {
    const { way } = arrows(layout, ['b', 'x'])[0];
    expect(Math.min(...way.map(([x]) => x))).toBe(6);
  });

  it('never go over each other, and hang each point from the card it is by', () => {
    const drawn = arrows(layout, ['a', 'b'], ['a', 'd'], ['e', 'a'], ['c', 'd'], ['b', 'x']);
    expect(drawn).toHaveLength(5);
    drawn.forEach(({ way, turn, from, to }, i) => {
      way.forEach(([, y], point) => {
        const { top } = point < turn ? from : to;
        expect(y).toBeGreaterThanOrEqual(top - 16);
        expect(y).toBeLessThanOrEqual(top + 52);
      });
      for (const other of drawn.slice(i + 1)) {
        for (const [one, two] of runs(way)) {
          for (const [a, b] of runs(other.way)) {
            const plumb = one[0] === two[0] && a[0] === b[0] && one[0] === a[0];
            const level = one[1] === two[1] && a[1] === b[1] && one[1] === a[1];
            const axis = plumb ? 1 : 0;
            const shared = Math.min(Math.max(one[axis], two[axis]), Math.max(a[axis], b[axis])) - Math.max(Math.min(one[axis], two[axis]), Math.min(a[axis], b[axis]));
            if (plumb || level) expect(shared).toBeLessThanOrEqual(0.5);
          }
        }
      }
    });
  });

  it('are pressed in the room between the columns, by who got the message, 44 to the finger', () => {
    for (const arrow of arrows(layout, ['a', 'b'], ['d', 'a'], ['b', 'x'], ['a', 'e'])) {
      const tap = tapOf(arrow, layout);
      expect(tap.height).toBeGreaterThanOrEqual(44);
      expect(tap.width).toBe(54);
      expect(tap.left === right(arrow.to) || right(tap) === arrow.to.left).toBe(true);
      const [, y] = arrow.way.at(-1)!;
      expect(tap.top < y && bottom(tap) > y).toBe(true);
    }
  });

  it('come down from the field, over the map, to who the person writes to', () => {
    const e = card('e');
    expect(wayOf(says({ at: 'you' }, at('e')), layout, [], { top: -60, bottom: 500 })).toEqual([
      [6, 0],
      [6, e.top - 8],
      [e.left + e.width / 2, e.top - 8],
      [e.left + e.width / 2, e.top],
    ]);
  });
});

describe('how a map in columns goes from one state to the next', () => {
  it('takes a card to its new column and row together, in 340 ms, and only the ones that move', () => {
    const before = lay([box('m1', ['a', 'b', 'c'].map((id) => session(id)))]);
    const now = lay([box('m1', ['a', 'new', 'b', 'c'].map((id) => session(id)))]);
    const { tracks } = planMoves(before, now, { still: false, sight: { top: 0, bottom: 900 } });
    const [a, fresh, b, c] = ['a', 'new', 'b', 'c'].map((id) => spotOf(now, id));
    expect(tracks.get('x a')).toEqual({ to: a.left, ms: 0 });
    expect(tracks.get('x b')).toEqual({ to: b.left, ms: 340 });
    expect(tracks.get('y b')).toEqual({ to: b.top, ms: 0 });
    expect(tracks.get('x c')).toEqual({ to: 12, ms: 340 });
    expect(tracks.get('y c')).toEqual({ to: c.top, ms: 340 });
    expect(tracks.get('x new')).toEqual({ to: fresh.left, ms: 0 });
    expect(tracks.get('seen new')).toEqual({ from: 0, to: 1, ms: 340 });
  });
});
