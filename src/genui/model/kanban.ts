import type { Change, GenUiEvent } from '../events';
import type { KanbanCard, KanbanColumn, KanbanSpec, SurfaceOf } from '../types';
import { arr, clip, cloneJson, isObject, listNames, str } from '../util';
import { changeEvent, type Editable } from './diagram';

export type Board = Pick<SurfaceOf<'kanban'>, 'id' | 'version' | 'kind' | 'spec'>;

export interface Column {
  id: string;
  label: string;
  limit: number | null;
  starts: boolean;
}

const MAX_TITLE = 120;
const MAX_TAGS = 8;
const MAX_TAG = 40;
const MAX_TEXT = 2000;
const MAX_LABEL = 80;
const MAX_ID = 64;

export function freshId(base: string, fallback: string, taken: (id: string) => boolean): string {
  let slug = '';
  for (const c of [...base.toLowerCase()]) {
    if (/[\p{L}\p{N}_]/u.test(c)) slug += c;
    else if (slug && !slug.endsWith('-')) slug += '-';
  }
  slug = slug.replace(/-+$/, '');
  slug = slug ? [...slug].slice(0, MAX_ID - 4).join('') : fallback;
  if (!taken(slug)) return slug;
  for (let n = 2; ; n++) if (!taken(`${slug}-${n}`)) return `${slug}-${n}`;
}

const truncate = (s: string, max: number) => clip(s, max);

export function columnsOf(spec: KanbanSpec): Column[] {
  const out: Column[] = [];
  for (const c of arr<KanbanColumn | string>(spec.columns)) {
    if (typeof c === 'string') {
      out.push({ id: freshId(c, 'column', (id) => out.some((o) => o.id === id)), label: c, limit: null, starts: false });
      continue;
    }
    if (!isObject(c) || c.id == null) continue;
    const id = str(c.id);
    if (out.some((o) => o.id === id)) continue;
    const limit = Number(c.limit);
    out.push({
      id,
      label: str(c.label || c.id),
      limit: Number.isFinite(limit) && limit > 0 ? Math.min(Math.floor(limit), 999) : null,
      starts: c.starts === true,
    });
  }
  return out;
}

export function cardsOf(spec: KanbanSpec): KanbanCard[] {
  const columns = columnsOf(spec);
  const cards: KanbanCard[] = [];
  for (const raw of arr<Record<string, unknown>>(spec.cards)) {
    if (!isObject(raw)) continue;
    const title = str(raw.title ?? raw.label ?? raw.id);
    if (!title) continue;
    const id = raw.id != null ? str(raw.id) : freshId(title, 'card', (x) => cards.some((c) => c.id === x));
    if (cards.some((c) => c.id === id)) continue;
    const named = raw.column != null ? str(raw.column) : null;
    const column = named == null ? columns[0] : (columns.find((c) => c.id === named) ?? columns.find((c) => c.label === named));
    if (!column) continue;
    cards.push({ ...(raw as object), id, title, column: column.id } as KanbanCard);
  }
  return group(columns, cards);
}

function group(columns: Column[], cards: KanbanCard[]): KanbanCard[] {
  const at = (c: KanbanCard) => columns.findIndex((col) => col.id === c.column);
  return cards
    .map((card, i) => ({ card, i }))
    .sort((a, b) => at(a.card) - at(b.card) || a.i - b.i)
    .map((x) => x.card);
}

export function normalBoard(spec: KanbanSpec): KanbanSpec {
  const columns = columnsOf(spec);
  const raws = arr<KanbanColumn | string>(spec.columns);
  return {
    ...cloneJson(spec),
    columns: columns.map((c) => {
      const raw = raws.find((r) => isObject(r) && str(r.id) === c.id);
      return isObject(raw) ? cloneJson(raw) : { id: c.id, label: c.label };
    }),
    cards: cloneJson(cardsOf(spec)),
  };
}

export const countText = (column: Column, count: number): string => (column.limit ? `${count}/${column.limit}` : String(count));

export const overLimit = (column: Column, count: number): boolean => column.limit != null && count > column.limit;

export const idsOf = (spec: KanbanSpec, column: string): string[] => cardsOf(spec).filter((c) => c.column === column).map((c) => c.id);

export function dropped(spec: KanbanSpec, card: string, column: string, index: number): string[] {
  const ids = idsOf(spec, column).filter((id) => id !== card);
  ids.splice(Math.max(0, Math.min(index, ids.length)), 0, card);
  return ids;
}

export function dropIndex(y: number, slots: readonly (readonly [number, number])[]): number {
  const at = slots.findIndex(([top, height]) => y < top + height / 2);
  return at < 0 ? slots.length : at;
}

export function applyOrder(spec: KanbanSpec, column: string, ids: readonly string[]): KanbanSpec {
  const next = normalBoard(spec);
  const cards = arr<KanbanCard>(next.cards);
  const moved: KanbanCard[] = [];
  for (const id of ids) {
    const i = cards.findIndex((c) => c.id === id);
    if (i < 0) continue;
    const [card] = cards.splice(i, 1);
    card.column = column;
    moved.push(card);
  }
  const at = cards.findIndex((c) => c.column === column);
  cards.splice(at < 0 ? cards.length : at, 0, ...moved);
  next.cards = group(columnsOf(next), cards);
  return next;
}

const labelOf = (spec: KanbanSpec, column: string) => columnsOf(spec).find((c) => c.id === column)?.label ?? column;
const named = (card: KanbanCard | undefined, id: string) => (card ? `“${truncate(str(card.title), 60)}”` : id);
const cardIn = (spec: KanbanSpec, id: string) => cardsOf(spec).find((c) => c.id === id);

function agentOf(card: KanbanCard): { name?: string; task?: string } | null {
  const raw = (card as unknown as Record<string, unknown>).agent;
  const out: { name?: string; task?: string } = {};
  if (typeof raw === 'string') {
    if (raw.trim()) out.name = truncate(raw.trim(), MAX_LABEL);
  } else if (isObject(raw)) {
    if (typeof raw.name === 'string' && raw.name.trim()) out.name = truncate(raw.name.trim(), MAX_LABEL);
    if (typeof raw.task === 'string' && raw.task.trim()) out.task = truncate(raw.task.trim(), MAX_TEXT);
  } else return null;
  return out.name || out.task ? out : null;
}

export function cardAgent(card: KanbanCard): { name: string | null; dispatched: boolean } | null {
  const agent = agentOf(card);
  const id = (card as unknown as Record<string, unknown>).agentId;
  const dispatched = id != null && id !== '';
  if (!agent && !dispatched) return null;
  return { name: agent?.name ?? null, dispatched };
}

function dispatches(base: KanbanSpec, next: KanbanSpec): string[] {
  const starts = (spec: KanbanSpec, column: string) => columnsOf(spec).some((c) => c.id === column && c.starts);
  return cardsOf(next)
    .filter((card) => !cardAgent(card)?.dispatched && starts(next, card.column))
    .filter((card) => {
      const before = cardIn(base, card.id);
      return !before || !starts(base, before.column);
    })
    .map((c) => c.id);
}

function dispatch(spec: KanbanSpec, id: string): [Change, string] | null {
  const card = cardIn(spec, id);
  if (!card) return null;
  const agent = agentOf(card);
  const change: Change = { op: 'dispatch', card: card.id, column: card.column };
  if (agent) change.agent = agent;
  const who = agent?.name ? `the ${agent.name} subagent` : 'a subagent';
  return [change, `asked the agent to dispatch ${who} for “${truncate(str(card.title), 60)}” (${labelOf(spec, card.column)})`];
}

export type BoardChange =
  | { op: 'add_card'; card: KanbanCard }
  | { op: 'update_card'; card: string; title?: string; description?: string | null; tags?: string[]; assignee?: string | null }
  | { op: 'remove_card'; card: string }
  | { op: 'order'; column: string; cards: string[] };

const optional = (v: unknown): string | null => (v == null || v === '' ? null : str(v));
const tagsOf = (card: KanbanCard): string[] => arr(card.tags).map(str);

function cardValue(card: KanbanCard): KanbanCard {
  const raw = card as unknown as Record<string, unknown>;
  const out: Record<string, unknown> = { id: card.id, title: card.title, column: card.column };
  if (raw.description != null) out.description = raw.description;
  if (tagsOf(card).length) out.tags = tagsOf(card);
  if (raw.assignee != null) out.assignee = raw.assignee;
  if (raw.ref != null) out.ref = cloneJson(raw.ref);
  if (raw.agent != null) out.agent = cloneJson(raw.agent);
  if (raw.agentId != null) out.agentId = raw.agentId;
  return out as unknown as KanbanCard;
}

function applyBoard(spec: KanbanSpec, change: BoardChange): KanbanSpec | string {
  const unknown = (id: string) => `unknown card "${id}"`;
  const next = normalBoard(spec);
  const cards = arr<KanbanCard>(next.cards);
  const columns = columnsOf(next);
  switch (change.op) {
    case 'add_card': {
      const card = cloneJson(change.card);
      if (!str(card.id).trim() || !str(card.title).trim()) return 'a new card needs an id and a title';
      if (cards.some((c) => c.id === card.id)) return `card "${card.id}" already exists`;
      if (!columns.some((c) => c.id === card.column)) return `unknown column "${card.column}"`;
      card.title = truncate(str(card.title).trim(), MAX_TITLE);
      const tags = cleanTags(tagsOf(card));
      if (tags.length) card.tags = tags;
      else delete card.tags;
      const last = cards.map((c) => c.column).lastIndexOf(card.column);
      const place = columns.findIndex((c) => c.id === card.column);
      const at = last >= 0 ? last + 1 : cards.findIndex((c) => columns.findIndex((col) => col.id === c.column) > place);
      cards.splice(at < 0 ? cards.length : at, 0, card);
      next.cards = cards;
      return next;
    }
    case 'update_card': {
      const target = cards.find((c) => c.id === change.card);
      if (!target) return unknown(change.card);
      const raw = target as unknown as Record<string, unknown>;
      if (change.title !== undefined) {
        const title = change.title.trim();
        if (!title) return 'a card needs a title';
        target.title = truncate(title, MAX_TITLE);
      }
      const clean = (field: 'description' | 'assignee', value: string | null, max: number) => {
        const text = value?.trim();
        if (text) raw[field] = truncate(text, max);
        else delete raw[field];
      };
      if (change.description !== undefined) clean('description', change.description, MAX_TEXT);
      if (change.tags !== undefined) {
        const tags = cleanTags(change.tags);
        if (tags.length) target.tags = tags;
        else delete target.tags;
      }
      if (change.assignee !== undefined) clean('assignee', change.assignee, MAX_LABEL);
      return next;
    }
    case 'remove_card': {
      if (!cards.some((c) => c.id === change.card)) return unknown(change.card);
      next.cards = cards.filter((c) => c.id !== change.card);
      return next;
    }
    case 'order': {
      if (!columns.some((c) => c.id === change.column)) return `unknown column "${change.column}"`;
      const missing = change.cards.find((id) => !cards.some((c) => c.id === id));
      if (missing) return unknown(missing);
      return applyOrder(next, change.column, change.cards);
    }
  }
}

function diffBoard(old: KanbanSpec, now: KanbanSpec): BoardChange[] {
  const changes: BoardChange[] = [];
  let sim = normalBoard(old);
  const push = (change: BoardChange) => {
    const r = applyBoard(sim, change);
    if (typeof r !== 'string') sim = r;
    changes.push(change);
  };
  const before = cardsOf(old);
  const after = cardsOf(now);
  for (const card of after) if (!before.some((c) => c.id === card.id)) push({ op: 'add_card', card: cardValue(card) });
  for (const column of columnsOf(now)) {
    const wanted = idsOf(now, column.id);
    const held = idsOf(sim, column.id).filter((id) => after.some((c) => c.id === id && c.column === column.id));
    if (!same(held, wanted)) push({ op: 'order', column: column.id, cards: wanted });
  }
  for (const card of after) {
    const o = before.find((c) => c.id === card.id);
    if (!o) continue;
    const change: BoardChange = { op: 'update_card', card: card.id };
    if (str(o.title) !== str(card.title)) change.title = str(card.title);
    if (optional(o.description) !== optional(card.description)) change.description = optional(card.description);
    if (!same(tagsOf(o), tagsOf(card))) change.tags = tagsOf(card);
    if (optional(o.assignee) !== optional(card.assignee)) change.assignee = optional(card.assignee);
    if (Object.keys(change).length > 2) changes.push(change);
  }
  for (const card of before) if (!after.some((c) => c.id === card.id)) changes.push({ op: 'remove_card', card: card.id });
  return changes;
}

function describeBoard(change: BoardChange, before: KanbanSpec, after: KanbanSpec): string {
  const name = (id: string) => named(cardIn(after, id) ?? cardIn(before, id), id);
  switch (change.op) {
    case 'add_card':
      return `added ${name(change.card.id)} to ${labelOf(after, change.card.column)}`;
    case 'remove_card':
      return `removed ${name(change.card)}`;
    case 'update_card': {
      const parts: string[] = [];
      const n = name(change.card);
      if (change.title !== undefined) parts.push(`renamed “${str(cardIn(before, change.card)?.title ?? change.card)}” to “${change.title}”`);
      if (change.description !== undefined) parts.push(change.description ? `updated the description of ${n}` : `cleared the description of ${n}`);
      if (change.tags !== undefined) parts.push(change.tags.length ? `tagged ${n} ${change.tags.join(', ')}` : `cleared the tags of ${n}`);
      if (change.assignee !== undefined) parts.push(change.assignee ? `assigned ${n} to ${change.assignee}` : `unassigned ${n}`);
      return parts.join(', ');
    }
    case 'order': {
      const target = labelOf(after, change.column);
      const moved = change.cards.flatMap((id) => {
        const from = cardIn(before, id)?.column;
        return from != null && from !== change.column ? [`${name(id)} from ${labelOf(before, from)}`] : [];
      });
      return moved.length ? `moved ${listNames(moved, 5)} to ${target}` : `reordered ${target}`;
    }
  }
}

export const boardKind: Editable<KanbanSpec, BoardChange> = {
  diff: diffBoard,
  apply: applyBoard,
  changeValue: (change) => cloneJson(change) as Change,
  describe: describeBoard,
  toValue: (spec) => spec,
  extra: (base, working) =>
    dispatches(base, working).flatMap((id) => {
      const d = dispatch(working, id);
      return d ? [d] : [];
    }),
};

export const startsCards = (base: KanbanSpec, working: KanbanSpec): boolean => dispatches(base, working).length > 0;

export function orderEvent(board: Board, column: string, ids: readonly string[]): GenUiEvent {
  return changeEvent(boardKind, board, normalBoard(board.spec), { op: 'order', column, cards: [...ids] })!;
}

export function moveChange(spec: KanbanSpec, cardId: string, columnId: string): BoardChange {
  return { op: 'order', column: columnId, cards: dropped(spec, cardId, columnId, Number.MAX_SAFE_INTEGER) };
}

export function moveEvent(board: Board, cardId: string, columnId: string): GenUiEvent {
  return changeEvent(boardKind, board, normalBoard(board.spec), moveChange(board.spec, cardId, columnId))!;
}

export function addCardChange(spec: KanbanSpec, column: string, title: string): BoardChange | null {
  const clean = truncate(title.trim(), MAX_TITLE);
  if (!clean || !columnsOf(spec).some((c) => c.id === column)) return null;
  const cards = cardsOf(spec);
  const id = freshId(clean, 'card', (x) => cards.some((c) => c.id === x));
  return { op: 'add_card', card: { id, title: clean, column } };
}

export function addCardEvent(board: Board, column: string, title: string): GenUiEvent | null {
  const change = addCardChange(board.spec, column, title);
  return change && changeEvent(boardKind, board, normalBoard(board.spec), change);
}

export interface CardFields {
  title: string;
  description: string;
  tags: string;
  assignee: string;
}

export function cardFields(card: KanbanCard): CardFields {
  return {
    title: str(card.title),
    description: str(card.description),
    tags: arr(card.tags).map(str).join(', '),
    assignee: str(card.assignee),
  };
}

function cleanTags(tags: readonly string[]): string[] {
  const out: string[] = [];
  for (const tag of tags) {
    const t = truncate(tag.trim(), MAX_TAG);
    if (t && !out.includes(t) && out.length < MAX_TAGS) out.push(t);
  }
  return out;
}

function same(a: readonly string[], b: readonly string[]) {
  return a.length === b.length && a.every((x, i) => x === b[i]);
}

export function updateCardChange(spec: KanbanSpec, id: string, fields: CardFields): BoardChange | null {
  const card = cardIn(spec, id);
  if (!card) return null;
  const title = fields.title.trim();
  const description = optional(fields.description.trim());
  const tags = fields.tags
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean);
  const assignee = optional(fields.assignee.trim());
  const change: BoardChange = { op: 'update_card', card: id };
  if (title && title !== card.title) change.title = title;
  if (description !== optional(card.description)) change.description = description;
  if (!same(tags, tagsOf(card))) change.tags = tags;
  if (assignee !== optional(card.assignee)) change.assignee = assignee;
  return Object.keys(change).length > 2 ? change : null;
}

export function updateCardEvent(board: Board, id: string, fields: CardFields): GenUiEvent | null {
  const change = updateCardChange(board.spec, id, fields);
  return change && changeEvent(boardKind, board, normalBoard(board.spec), change);
}

export function removeCardEvent(board: Board, id: string): GenUiEvent | null {
  return changeEvent(boardKind, board, normalBoard(board.spec), { op: 'remove_card', card: id });
}
