import type { SessionSubagent } from '../../relay/protocol';
import { Traffic, type Message, type Party } from '../live/traffic';
import { arrowsOn, dashesOf, inSight, noteAt, pointAt, standsAt, tiedKeys, toldInWords, twoLines, wayOf, type At } from '../live/ways';
import { layoutMap, type MapWanted } from '../map/mapLayout';
import { agentKey, type MapLayout } from '../mapShape';
import type { CenterSession, MachineBox } from '../rules';

const session = (id: string, over: Partial<CenterSession> = {}): CenterSession => ({ key: id, machineId: 'm1', machineName: 'Box', sessionId: id, title: id, folder: 'shop', state: 'working', ...over });
const box = (machineId: string, cards: CenterSession[], folded: CenterSession[] = []): MachineBox => ({ machineId, name: machineId, connection: 'connected', count: cards.length + folded.length, cards, folded });
const lay = (boxes: MachineBox[], over: Partial<MapWanted> = {}) => layoutMap({ boxes, open: new Set(), most: new Map(), width: 390, scale: 1, ...over });
const at = (key: string): Party => ({ at: 'session', key });
const says = (from: Party, to: Party, text = 'Changed how people pay'): Message => ({ from, to, names: ['', ''], kind: 'message', text, when: 0 });
const ALL = { top: -Infinity, bottom: Infinity };
const RIGHT = 316;

function arrows(layout: MapLayout, ...pairs: [string, string][]) {
  const traffic = new Traffic();
  for (const [from, to] of pairs) traffic.tell(says(at(from), at(to)), { seen: true }, 0);
  return arrowsOn(layout, traffic.scene.ties, traffic.scene.gone);
}

const runs = (way: readonly At[]) => way.slice(1).map((to, i) => [way[i], to] as const);

describe('the way of an arrow', () => {
  const layout = lay([box('m1', ['a', 'b', 'c', 'd'].map((id) => session(id))), box('m2', [session('x', { machineId: 'm2' })])]);
  const card = (key: string) => layout.items.find((item) => item.key === key)!;

  it('goes from the right of a card to the right of the other, 11 from them, in the middle of their heads', () => {
    const [arrow] = arrows(layout, ['a', 'c']);
    expect(arrow.way).toEqual([
      [RIGHT, card('a').top + 26],
      [RIGHT + 11, card('a').top + 26],
      [RIGHT + 11, card('c').top + 26],
      [RIGHT, card('c').top + 26],
    ]);
  });

  it('joins two machines the same way', () => {
    const [arrow] = arrows(layout, ['x', 'a']);
    expect(arrow.way[0][1]).toBe(card('x').top + 26);
    expect(arrow.way.at(-1)).toEqual([RIGHT, card('a').top + 26]);
  });

  it('has a lane of its own for each pair, 6 apart, and never leaves its cards or the box', () => {
    const all = arrows(layout, ['a', 'c'], ['a', 'd'], ['b', 'x'], ['a', 'x'], ['c', 'a'], ['d', 'b'], ['x', 'c']);
    const drawn = all.filter((arrow) => !arrow.leaving);
    expect(drawn).toHaveLength(6);
    expect(drawn[0].way[1][0]).toBe(RIGHT + 11);
    drawn.forEach(({ way }, i) => {
      for (const [x] of way) expect(x).toBeLessThan(layout.rail.right);
      expect(way[0][1]).toBeGreaterThan(Math.min(...layout.items.map(({ top }) => top)));
      for (const other of drawn.slice(i + 1)) {
        for (const [one, two] of runs(way)) {
          for (const [from, to] of runs(other.way)) {
            const plumb = one[0] === two[0] && from[0] === to[0] && one[0] === from[0];
            const level = one[1] === two[1] && from[1] === to[1] && one[1] === from[1];
            const axis = plumb ? 1 : 0;
            const shared = Math.min(Math.max(one[axis], two[axis]), Math.max(from[axis], to[axis])) - Math.max(Math.min(one[axis], two[axis]), Math.min(from[axis], to[axis]));
            if (plumb || level) expect(shared).toBeLessThanOrEqual(0.5);
          }
        }
      }
    });
  });

  it('keeps the lane of the others when one of them is written on again', () => {
    const before = arrows(layout, ['a', 'c'], ['b', 'd']);
    const after = arrows(layout, ['a', 'c'], ['b', 'd'], ['c', 'a']);
    const way = (all: typeof before, key: string) => all.find((arrow) => !arrow.leaving && arrow.message.from.at === 'session' && arrow.message.from.key === key)!.way;
    expect(way(after, 'b')).toEqual(way(before, 'b'));
    expect(way(after, 'c')).toEqual([...way(before, 'a')].reverse());
    expect(after.find((arrow) => arrow.leaving)!.way).toEqual(way(before, 'a'));
  });

  it('isn’t there when one of them has no card', () => {
    expect(arrows(lay([box('m1', [session('a')], [session('b', { state: 'idle' })])]), ['a', 'b'])).toEqual([]);
    expect(arrows(lay([box('m1', Array.from({ length: 31 }, (_, i) => session(`${i}`)))]), ['0', '30'])).toEqual([]);
  });
});

describe('the words of an arrow', () => {
  const layout = lay([box('m1', ['a', 'b', 'c', 'd'].map((id) => session(id)))]);

  it('are by its end where no line goes through them, and not over others', () => {
    const drawn = arrows(layout, ['a', 'c'], ['a', 'd'], ['b', 'd']).filter(({ words }) => words);
    expect(drawn.length).toBeGreaterThan(1);
    drawn.forEach(({ words }, i) => {
      const spot = words!;
      for (const { way } of drawn) {
        for (const [one, two] of runs(way)) {
          const over = Math.max(one[0], two[0]) > spot.left && Math.min(one[0], two[0]) < spot.left + spot.width && Math.max(one[1], two[1]) > spot.top && Math.min(one[1], two[1]) < spot.top + spot.height;
          expect(over).toBe(false);
        }
      }
      for (const { words: other } of drawn.slice(i + 1)) expect(Math.abs(other!.top - spot.top)).toBeGreaterThanOrEqual(spot.height);
      expect(spot.left + spot.width).toBeLessThanOrEqual(layout.rail.right);
      expect(spot.left).toBeGreaterThanOrEqual(RIGHT);
    });
  });

  it('are two lines of nine letters', () => {
    expect(twoLines('Changed how people pay', 9)).toEqual(['Changed', 'how…']);
    expect(twoLines('Internationalization', 9)).toEqual(['Internat…', '']);
    expect(twoLines('Hi', 9)).toEqual(['Hi', '']);
    expect(twoLines('Something wonderful happened', 9)).toEqual(['Something', 'wonderfu…']);
    expect(twoLines('Something wonderful', 9)).toEqual(['Something', 'wonderful']);
  });
});

describe('the sessions tied by arrows', () => {
  it('are both ends of each, when both are there, whoever wrote', () => {
    const traffic = new Traffic();
    const there = ['a', 'b', 'c', 'd'].map((id) => session(id));
    for (const [from, to] of [
      [at('a'), at('b')],
      [at('b'), at('a')],
      [at('c'), at('gone')],
      [{ at: 'away' }, at('c')],
      [{ at: 'you' }, at('d')],
      [{ at: 'agent', key: 'd', id: '1' }, at('d')],
    ] as [Party, Party][]) traffic.tell(says(from, to), { seen: false }, 0);
    expect([...tiedKeys(traffic.scene.ties, there)].sort()).toEqual(['a', 'b']);
    expect(tiedKeys([], there).size).toBe(0);
  });
});

describe('what a card says when no arrow can', () => {
  const names = (message: Message): [string, string] => [message.from.at === 'session' ? message.from.key : 'Api · box', message.to.at === 'session' ? message.to.key : 'Api · box'];

  it('is who it wrote to, or who wrote to it, and the words', () => {
    const boxes = [box('m1', [session('a'), session('c')], [session('b', { state: 'idle' })])];
    const traffic = new Traffic();
    traffic.tell(says(at('a'), at('b'), 'Hi'), { seen: true }, 0);
    traffic.tell(says({ at: 'away' }, at('c'), 'Yes'), { seen: true }, 0);
    expect([...toldInWords(traffic.scene.ties, boxes, new Map(), names)]).toEqual([
      ['a', '→ b: Hi'],
      ['c', '← Api · box: Yes'],
    ]);
  });

  it('is nothing between two cards, and gives the card the room of a line', () => {
    const traffic = new Traffic();
    traffic.tell(says(at('a'), at('c')), { seen: true }, 0);
    expect(toldInWords(traffic.scene.ties, [box('m1', [session('a'), session('c')])], new Map(), names).size).toBe(0);
    const [card] = lay([box('m1', [session('a')])], { told: new Map([['a', '→ b: Hi']]) }).items;
    expect(card).toMatchObject({ height: 74, told: '→ b: Hi' });
  });
});

describe('the way of a light', () => {
  const helper = (id: string): SessionSubagent => ({ id, name: id, agent: 'w', state: 'running' });
  const layout = lay([box('m1', [session('a', { subagents: { shown: [helper('1'), helper('2')], more: 2, rev: 1 } }), session('b'), session('c')])]);
  const line = (id: string) => layout.lines.find(({ to }) => to === agentKey('a', id))!.points;

  it('is the arrow’s between two sessions, whichever way it goes', () => {
    const drawn = arrows(layout, ['b', 'c'], ['a', 'c']);
    expect(wayOf(says(at('a'), at('c')), layout, drawn, ALL)).toEqual(drawn[1].way);
  });

  it('is the line that joins them for a subagent: its task down, its result up', () => {
    const worker: Party = { at: 'agent', key: 'a', id: '2' };
    expect(wayOf(says(at('a'), worker), layout, [], ALL)).toEqual(line('2'));
    expect(wayOf(says(worker, at('a')), layout, [], ALL)).toEqual([...line('2')].reverse());
  });

  it('goes to the line that counts it for a subagent under “N more”', () => {
    const hidden: Party = { at: 'agent', key: 'a', id: '9' };
    expect(wayOf(says(at('a'), hidden), layout, [], ALL)).toEqual(line(''));
    expect(standsAt(hidden, layout)?.kind).toBe('more');
  });

  it('comes up from the field by the left of the cards for what the person wrote', () => {
    const card = standsAt(at('b'), layout)!;
    const way = wayOf(says({ at: 'you' }, at('b')), layout, [], { top: 0, bottom: 600 });
    expect(way).toEqual([
      [14, 600],
      [14, card.top - 8],
      [card.left + card.width / 2, card.top - 8],
      [card.left + card.width / 2, card.top],
    ]);
  });

  it('is none for who isn’t there', () => {
    expect(wayOf(says({ at: 'you' }, at('z')), layout, [], ALL)).toEqual([]);
    expect(wayOf(says(at('a'), { at: 'away' }), layout, [], ALL)).toEqual([]);
  });

  it('is cut to what is seen', () => {
    const way: At[] = [
      [0, 0],
      [0, 100],
      [50, 100],
    ];
    expect(inSight(way, { top: 20, bottom: 60 })).toEqual([
      [0, 20],
      [0, 60],
    ]);
    expect(inSight(way, { top: 200, bottom: 300 })).toEqual([]);
  });

  it('is found by how far it went', () => {
    const way: At[] = [
      [0, 0],
      [0, 100],
      [50, 100],
    ];
    expect([0, 40, 120, 999].map((far) => pointAt(way, far))).toEqual([
      [0, 0],
      [0, 40],
      [20, 100],
      [50, 100],
    ]);
  });
});

describe('the dashes of an arrow', () => {
  it('are 6 with 5 between them along the whole way, up to the head of 8', () => {
    const way: At[] = [
      [10, 0],
      [20, 0],
      [20, 30],
    ];
    expect(dashesOf(way)).toEqual([
      [[0, 6]],
      [
        [1, 7],
        [12, 18],
      ],
    ]);
  });

  it('go on round a corner', () => {
    const way: At[] = [
      [8, 0],
      [0, 0],
      [0, 40],
    ];
    expect(dashesOf(way)).toEqual([
      [[0, 6]],
      [
        [3, 9],
        [14, 20],
        [25, 31],
      ],
    ]);
    expect(dashesOf([[0, 0], [3, 0], [3, 40]])).toEqual([[[0, 3]], [[0, 3], [8, 14], [19, 25], [30, 32]]]);
  });
});

describe('the note', () => {
  const card = { left: 20, top: 100, width: 296, height: 52 };
  const room = { width: 390, scale: 1 };

  it('is 236 by 40 in the middle over the card, 4 from it', () => {
    expect(noteAt(card, room, { top: 0, bottom: 600 })).toEqual({ left: 50, top: 56, width: 236, height: 40, over: true });
  });

  it('is under it when there is no room over it', () => {
    expect(noteAt(card, room, { top: 60, bottom: 600 })).toEqual({ left: 50, top: 156, width: 236, height: 40, over: false });
  });

  it('is taller with a larger text and narrower than a narrow map', () => {
    expect(noteAt({ ...card, width: 100 }, { width: 200, scale: 2 }, { top: 0, bottom: 600 })).toMatchObject({ left: 8, width: 184, height: 72 });
  });
});
