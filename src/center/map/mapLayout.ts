import type { SessionSubagent } from '../../relay/protocol';
import { onCard } from '../crew';
import { COLUMN_GAP, outOfReach, type CenterSession, type MachineBox } from '../rules';

const EDGE = 8;
export const INSET = 12;
const GUTTER = 54;
const RAIL_EDGE = 2;
const HANG = 8;
const HANGS_IN = 26;
const LINE_IN = 13;
export const BETWEEN_CARDS = 16;
const BETWEEN_BOXES = 27;
const TOUCH = 44;
const LINE = 18;
const SMALL_LINE = 16;
const TWO_LINES_FROM = 1.5;
const AGENTS_MOST = 3;

export const PART = 30;

export interface Spot {
  left: number;
  top: number;
  width: number;
  height: number;
}

interface Standing extends Spot {
  key: string;
  machineId: string;
  sessions: readonly CenterSession[];
}

type Kind =
  | { kind: 'card' | 'quiet'; session: CenterSession; told?: string; why?: string }
  | { kind: 'agent'; session: CenterSession; subagent: SessionSubagent }
  | { kind: 'more'; session: CenterSession; count: number }
  | { kind: 'retry'; name: string }
  | { kind: 'fold'; open: boolean }
  | { kind: 'rest'; list: string };

export type MapItem = Standing & Kind;

export type Point = readonly [x: number, y: number];

export interface MapLine {
  key: string;
  from: string;
  to: string;
  points: readonly [Point, Point, Point];
}

export interface BoxSpot extends Spot {
  box: MachineBox;
  head: number;
}

export interface MapLayout {
  boxes: readonly BoxSpot[];
  items: readonly MapItem[];
  lines: readonly MapLine[];
  width: number;
  height: number;
  scale: number;
  titleLines: number;
  head: number;
  rail: { left: number; right: number };
  columns: { count: number; left: number; step: number };
}

export interface MapWanted {
  boxes: readonly MachineBox[];
  open: ReadonlySet<string>;
  most: ReadonlyMap<string, number>;
  told?: ReadonlyMap<string, string>;
  width: number;
  scale: number;
  across?: number;
}

const cardList = (machineId: string): string => `${machineId}/cards`;

export const cardsShown = ({ machineId, cards }: MachineBox, most: ReadonlyMap<string, number>): CenterSession[] => cards.slice(0, most.get(cardList(machineId)) ?? PART);

export const agentKey = (sessionKey: string, id: string): string => JSON.stringify([sessionKey, id]);

function sizesAt(scale: number) {
  const titleLines = scale >= TWO_LINES_FROM ? 2 : 1;
  const words = (lines: number, room: number, line = LINE) => Math.ceil(room + lines * line * scale);
  const finger = (height: number) => Math.max(TOUCH, height);
  return {
    titleLines,
    head: finger(words(titleLines, 8)),
    card: words(titleLines + 1, 16),
    tasks: words(1, 14),
    says: words(1, 4),
    agent: finger(words(2, 12, SMALL_LINE)),
    row: finger(words(titleLines + 1, 8)),
    line: finger(words(titleLines, 12)),
  };
}

export function layoutMap({ boxes: wanted, open, most, told, width, scale, across: count = 1 }: MapWanted): MapLayout {
  const sizes = sizesAt(scale);
  const boxes: BoxSpot[] = [];
  const items: MapItem[] = [];
  const lines: MapLine[] = [];
  const edge = count > 1 ? 0 : EDGE;
  const across = width - 2 * edge;
  const whole = { left: edge + INSET, width: across - 2 * INSET };
  const cards = { left: whole.left, width: count > 1 ? Math.floor((whole.width - COLUMN_GAP * (count - 1)) / count) : whole.width - GUTTER };
  const step = cards.width + COLUMN_GAP;
  let y = 0;

  const put = (what: Omit<Standing, keyof Spot> & Kind, place: Pick<Spot, 'left' | 'width'>, height: number): MapItem => {
    const item: MapItem = { ...what, ...place, top: y, height };
    items.push(item);
    y += height;
    return item;
  };

  const hang = (card: MapItem, session: CenterSession) => {
    const { subagents, machineId } = session;
    if (!subagents) return;
    const place = { left: card.left + HANGS_IN, width: card.width - HANGS_IN };
    const tie = (id: string, kind: Kind) => {
      y += HANG;
      const item = put({ ...kind, machineId, sessions: [session], key: agentKey(session.key, id) }, place, sizes.agent);
      const x = card.left + LINE_IN;
      const middle = item.top + item.height / 2;
      const points: MapLine['points'] = [
        [x, card.top + card.height],
        [x, middle],
        [item.left, middle],
      ];
      lines.push({ key: item.key, from: card.key, to: item.key, points });
    };
    const listed = onCard(subagents);
    for (const subagent of listed.slice(0, AGENTS_MOST)) tie(subagent.id, { kind: 'agent', session, subagent });
    const count = subagents.more + Math.max(0, listed.length - AGENTS_MOST);
    if (count > 0) tie('', { kind: 'more', session, count });
  };

  const rest = (list: string, machineId: string, sessions: readonly CenterSession[]) => {
    if (sessions.length) put({ kind: 'rest', key: `${list}/rest`, machineId, list, sessions }, whole, sizes.line);
  };

  for (const box of wanted) {
    const { machineId } = box;
    const top = y;
    y += sizes.head;
    if (outOfReach(box.connection)) put({ kind: 'retry', key: `${machineId}/retry`, machineId, name: box.name, sessions: [] }, whole, sizes.line);
    const shown = cardsShown(box, most);
    for (let first = 0; first < shown.length; first += count) {
      if (first) y += BETWEEN_CARDS;
      const row = shown.slice(first, first + count).map((session) => ({ session, says: told?.get(session.key), why: count > 1 ? undefined : session.why }));
      const room = (has: (one: (typeof row)[number]) => unknown, size: number) => (row.some(has) ? size : 0);
      const height = sizes.card + room(({ session }) => session.todo, sizes.tasks) + room(({ why }) => why, sizes.says) + room(({ says }) => says, sizes.says);
      const from = y;
      let under = y;
      row.forEach(({ session, says, why }, column) => {
        y = from;
        const what = { kind: 'card', key: session.key, machineId, session, sessions: [session], ...(says ? { told: says } : {}), ...(why ? { why } : {}) } as const;
        hang(put(what, { ...cards, left: cards.left + column * step }, height), session);
        under = Math.max(under, y);
      });
      y = under;
    }
    if (box.cards.length) y += HANG;
    rest(cardList(machineId), machineId, box.cards.slice(shown.length));
    if (box.folded.length) {
      const opened = open.has(machineId);
      put({ kind: 'fold', key: `${machineId}/fold`, machineId, open: opened, sessions: box.folded }, whole, sizes.line);
      if (opened) {
        const quiet = `${machineId}/quiet`;
        const part = most.get(quiet) ?? PART;
        for (const session of box.folded.slice(0, part)) put({ kind: 'quiet', key: session.key, machineId, session, sessions: [session] }, whole, sizes.row);
        rest(quiet, machineId, box.folded.slice(part));
      }
    }
    y += box.count ? HANG / 2 : INSET;
    boxes.push({ box, head: sizes.head, left: edge, top, width: across, height: y - top });
    y += BETWEEN_BOXES;
  }
  const rail = { left: cards.left + cards.width, right: edge + across - RAIL_EDGE };
  return { boxes, items, lines, width, height: boxes.length ? y - BETWEEN_BOXES : 0, scale, titleLines: sizes.titleLines, head: sizes.card, rail, columns: { count, left: cards.left, step } };
}
