import { agentKey, BETWEEN_CARDS, cardsShown, INSET, type MapItem, type MapLayout, type Spot } from '../phone/mapLayout';
import { COLUMN_GAP, type MachineBox } from '../rules';
import { along, type Message, type Party, type Tie } from './traffic';

export type At = readonly [x: number, y: number];

export interface Sight {
  top: number;
  bottom: number;
}

interface Way {
  way: readonly At[];
  turn: number;
}

export interface Arrow extends Way {
  id: number;
  message: Message;
  since: number;
  leaving: boolean;
  from: MapItem;
  to: MapItem;
  words: Spot | null;
}

export interface NoteSpot extends Spot {
  over: boolean;
}

const LANE = 6;
const LANES = [0, 1, -1, 2, -2, 3, -3];
const FIRST_LANE = 11;
const WORDS = { width: 52, height: 26, past: 5 };
const DASH = 6;
const DASH_GAP = 5;
export const HEAD = 8;
const FIELD_WAY = 6;
const REACH = 22;
const NOTE = { width: 236, height: 40, edges: 8, over: 4 };
const EDGE = 8;

const cardOf = (party: Party, layout: MapLayout): MapItem | null => (party.at === 'session' ? (layout.items.find((item) => item.kind === 'card' && item.key === party.key) ?? null) : null);

export function standsAt(party: Party, layout: MapLayout): MapItem | null {
  const at = (key: string) => layout.items.find((item) => item.key === key) ?? null;
  if (party.at === 'session') return at(party.key);
  return party.at === 'agent' ? (at(agentKey(party.key, party.id)) ?? at(agentKey(party.key, ''))) : null;
}

const common = (a: number, b: number, c: number, d: number): number => Math.min(Math.max(a, b), Math.max(c, d)) - Math.max(Math.min(a, b), Math.min(c, d));

const near = (one: number, other: number): boolean => Math.abs(one - other) < 0.5;

const runsOf = (way: readonly At[]): (readonly [At, At])[] => way.slice(1).map((to, i) => [way[i], to] as const);

function overEachOther(one: readonly At[], other: readonly At[]): boolean {
  return runsOf(one).some(([a, b]) =>
    runsOf(other).some(([c, d]) => {
      const level = near(a[1], b[1]) && near(c[1], d[1]) && near(a[1], c[1]);
      const plumb = near(a[0], b[0]) && near(c[0], d[0]) && near(a[0], c[0]);
      return (level && common(a[0], b[0], c[0], d[0]) > 0.5) || (plumb && common(a[1], b[1], c[1], d[1]) > 0.5);
    }),
  );
}

function byTheRight(from: MapItem, to: MapItem, { rail: { left }, head }: MapLayout, lane: number, i: number): Way {
  const x = left + FIRST_LANE + i * LANE;
  const middle = (item: MapItem) => item.top + head / 2 + lane * LANE;
  const way: At[] = [
    [left, middle(from)],
    [x, middle(from)],
    [x, middle(to)],
    [left, middle(to)],
  ];
  return { way, turn: 2 };
}

function roomsBetween(one: number, other: number, apart: boolean, count: number): readonly [leaves: number, comes: number] {
  if (apart) return [one, Math.max(1, other)];
  if (one < other) return [one + 1, other];
  if (one > other) return [one, other + 1];
  return one + 1 < count ? [one + 1, one + 1] : [one, one];
}

function byTheColumns(from: MapItem, to: MapItem, { columns: { count, left, step }, head }: MapLayout, lane: number): Way {
  const columnOf = (item: MapItem) => Math.round((item.left - left) / step);
  const [one, other] = [columnOf(from), columnOf(to)];
  const apart = from.machineId !== to.machineId;
  const [leaves, comes] = roomsBetween(one, other, apart, count);
  const off = lane * LANE;
  const side = (item: MapItem, column: number, room: number) => (room === column ? item.left : item.left + item.width);
  const roomAt = (room: number) => (room ? left + room * step - COLUMN_GAP / 2 + off : left - INSET / 2 + off / 4);
  const middle = (item: MapItem) => item.top + head / 2 + off;
  const above = (item: MapItem) => item.top - BETWEEN_CARDS / 2 + off / 3;
  const start: At = [side(from, one, leaves), middle(from)];
  const end: At = [side(to, other, comes), middle(to)];
  if (from.top === to.top && Math.abs(one - other) === 1) return { way: [start, end], turn: 1 };
  const [down, up] = [roomAt(leaves), roomAt(comes)];
  const out: At[] = [start, [down, middle(from)]];
  if (apart && leaves > 0) out.push([down, above(from)], [roomAt(0), above(from)]);
  const into: At[] = [[up, middle(to)], end];
  if (apart) into.unshift([roomAt(0), above(to)], [up, above(to)]);
  else if (leaves !== comes) into.unshift([down, above(to)], [up, above(to)]);
  return { way: [...out, ...into], turn: out.length };
}

function wayBetween(from: MapItem, to: MapItem, layout: MapLayout, others: readonly (readonly At[])[]): Way {
  const by = layout.columns.count > 1 ? byTheColumns : byTheRight;
  const ways = LANES.map((lane, i) => by(from, to, layout, lane, i));
  return ways.find(({ way }) => !others.some((other) => overEachOther(way, other))) ?? ways[0];
}

function goesThrough(way: readonly At[], { left, top, width, height }: Spot): boolean {
  return runsOf(way).some(([a, b]) => Math.max(a[0], b[0]) > left - 1 && Math.min(a[0], b[0]) < left + width + 1 && Math.max(a[1], b[1]) > top - 1 && Math.min(a[1], b[1]) < top + height + 1);
}

function wordsOf(way: readonly At[], ways: readonly (readonly At[])[], layout: MapLayout, taken: readonly Spot[]): Spot | null {
  const [[before], [side, end]] = way.slice(-2);
  const { width, height } = WORDS;
  const middle = side + ((side < before ? 1 : -1) * COLUMN_GAP) / 2;
  const left = layout.columns.count > 1 ? middle - width / 2 : layout.rail.right - width;
  const at = (top: number): Spot => ({ left, top, width, height });
  const spots = Array.from({ length: LANES.length + 1 }, (_, i) => WORDS.past + i * LANE).flatMap((past) => [at(end - height - past), at(end + past)]);
  return spots.find((spot) => taken.every((other) => Math.abs(other.left - spot.left) >= width || Math.abs(other.top - spot.top) >= height) && !ways.some((other) => goesThrough(other, spot))) ?? null;
}

export function arrowsOn(layout: MapLayout, ties: readonly Tie[], gone: readonly Tie[]): Arrow[] {
  const placed = (tie: Tie, leaving: boolean, others: readonly (readonly At[])[]): Arrow | null => {
    const { id, message, since } = tie;
    const [from, to] = [cardOf(message.from, layout), cardOf(message.to, layout)];
    return from && to ? { id, message, since, leaving, from, to, ...wayBetween(from, to, layout, others), words: null } : null;
  };
  const arrows: Arrow[] = [];
  for (const tie of [...ties].sort((a, b) => a.joined - b.joined)) {
    const arrow = placed(
      tie,
      false,
      arrows.map(({ way }) => way),
    );
    if (arrow) arrows.push(arrow);
  }
  const ways = arrows.map(({ way }) => way);
  const taken: Spot[] = [];
  for (const arrow of arrows) {
    arrow.words = wordsOf(arrow.way, ways, layout, taken);
    if (arrow.words) taken.push(arrow.words);
  }
  const leaving = gone.flatMap((tie) => {
    const others = arrows.filter((arrow) => !along(arrow.message, tie.message)).map(({ way }) => way);
    const arrow = placed(tie, true, others);
    return arrow ? [{ ...arrow, words: wordsOf(arrow.way, [...others, arrow.way], layout, []) }] : [];
  });
  return [...arrows, ...leaving];
}

export function tapOf({ way }: Pick<Arrow, 'way'>, { rail, columns }: MapLayout): Spot {
  const [side, y] = way[way.length - 1];
  const [before] = way[way.length - 2];
  const from = way.length > 2 ? way[way.length - 3][1] : y;
  const [top, height] = [Math.min(from, y) - REACH, Math.abs(from - y) + 2 * REACH];
  if (columns.count === 1) return { left: rail.left, width: rail.right - rail.left, top, height };
  return { left: side < before ? side : side - COLUMN_GAP, width: COLUMN_GAP, top, height };
}

export function tiedKeys(ties: readonly Tie[], sessions: readonly { key: string }[]): Set<string> {
  const here = new Set(sessions.map(({ key }) => key));
  const pairs = ties.map(({ message: { from, to } }) => (from.at === 'session' && to.at === 'session' ? [from.key, to.key] : []));
  return new Set(pairs.filter((pair) => pair.every((key) => here.has(key))).flat());
}

export function toldInWords(ties: readonly Tie[], boxes: readonly MachineBox[], most: ReadonlyMap<string, number>, names: (message: Message) => readonly [string, string]): Map<string, string> {
  const cards = new Set(boxes.flatMap((box) => cardsShown(box, most).map((session) => session.key)));
  const words = new Map<string, string>();
  for (const { message } of ties) {
    const [writes, gets] = names(message);
    for (const [me, other, way, name] of [
      [message.from, message.to, '→', gets],
      [message.to, message.from, '←', writes],
    ] as const) {
      const drawn = other.at === 'session' && cards.has(other.key);
      if (me.at === 'session' && cards.has(me.key) && !drawn) words.set(me.key, `${way} ${name}: ${message.text}`);
    }
  }
  return words;
}

export function wayOf(message: Message, layout: MapLayout, arrows: readonly Arrow[], sight: Sight): readonly At[] {
  const { from, to } = message;
  const at = standsAt(to, layout);
  if (from.at === 'you') {
    if (!at) return [];
    const inColumns = layout.columns.count > 1;
    const bottom = Number.isFinite(sight.bottom) ? sight.bottom : layout.height;
    if (!inColumns && at.top >= bottom) return [];
    const x = inColumns ? layout.columns.left - INSET / 2 : at.left - FIELD_WAY;
    const [over, middle] = [at.top - BETWEEN_CARDS / 2, at.left + at.width / 2];
    return [
      [x, inColumns ? 0 : bottom],
      [x, over],
      [middle, over],
      [middle, at.top],
    ];
  }
  if (from.at === 'session' && to.at === 'session') {
    const drawn = arrows.find((arrow) => !arrow.leaving && along(arrow.message, message));
    if (!drawn) return [];
    return drawn.from.key === from.key ? drawn.way : [...drawn.way].reverse();
  }
  const agent = [from, to].find((party) => party.at === 'agent');
  const line = agent && layout.lines.find((one) => one.to === standsAt(agent, layout)?.key);
  if (!line || !standsAt(from, layout) || !at) return [];
  return to === agent ? line.points : [...line.points].reverse();
}

export const lengthOf = (way: readonly At[]): number => runsOf(way).reduce((sum, [a, b]) => sum + Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]), 0);

export function pointAt(way: readonly At[], far: number): At {
  'worklet';
  let left = far;
  for (let i = 1; i < way.length; i++) {
    const [a, b] = [way[i - 1], way[i]];
    const long = Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]);
    if (long > 0 && left <= long) {
      const on = Math.max(0, left) / long;
      return [a[0] + (b[0] - a[0]) * on, a[1] + (b[1] - a[1]) * on];
    }
    left -= long;
  }
  return way[way.length - 1];
}

export function inSight(way: readonly At[], { top, bottom }: Sight): At[] {
  const seen = runsOf(way).map(([a, b]) => Math.max(a[1], b[1]) >= top && Math.min(a[1], b[1]) <= bottom);
  const [first, last] = [seen.indexOf(true), seen.lastIndexOf(true)];
  if (first < 0) return [];
  const part = way.slice(first, last + 2).map(([x, y]): At => [x, Math.min(bottom, Math.max(top, y))]);
  return part.filter(([x, y], i) => i === 0 || x !== part[i - 1][0] || y !== part[i - 1][1]);
}

export function dashesOf(way: readonly At[]): (readonly [number, number])[][] {
  const end = lengthOf(way) - HEAD;
  let start = 0;
  return runsOf(way).map(([a, b]) => {
    const long = Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]);
    const stop = Math.min(start + long, end);
    const dashes: (readonly [number, number])[] = [];
    for (let at = Math.floor(start / (DASH + DASH_GAP)) * (DASH + DASH_GAP); at < stop; at += DASH + DASH_GAP) {
      const [from, to] = [Math.max(at, start), Math.min(at + DASH, stop)];
      if (to > from) dashes.push([from - start, to - start]);
    }
    start += long;
    return dashes;
  });
}

export function noteAt(to: Spot, { width: room, scale }: { width: number; scale: number }, sight: Sight): NoteSpot {
  const width = Math.min(NOTE.width, room - 2 * EDGE);
  const height = NOTE.edges + (NOTE.height - NOTE.edges) * scale;
  const top = to.top - height - NOTE.over;
  const over = top >= sight.top;
  const left = Math.max(EDGE, Math.min(to.left + to.width / 2 - width / 2, room - width - EDGE));
  return { left, top: over ? top : to.top + to.height + NOTE.over, width, height, over };
}

export function twoLines(text: string, most: number): [string, string] {
  const fit = (word: string) => {
    const letters = Array.from(word);
    return letters.length > most ? `${letters.slice(0, most - 1).join('')}…` : word;
  };
  const cut = (line: string) => (line.endsWith('…') ? line : `${Array.from(line).slice(0, most - 1).join('')}…`);
  const lines: [string, string] = ['', ''];
  let at: 0 | 1 = 0;
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const line = lines[at];
    if (!line) lines[at] = fit(word);
    else if (Array.from(line).length + Array.from(word).length < most) lines[at] = `${line} ${word}`;
    else if (at === 0) {
      at = 1;
      lines[at] = fit(word);
    } else {
      lines[at] = cut(line);
      break;
    }
  }
  return lines;
}
