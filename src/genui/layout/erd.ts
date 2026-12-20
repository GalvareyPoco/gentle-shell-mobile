import { type Erd, type End } from '../model/erd';
import { COLORS, color } from '../palette';
import type { Cardinality, ErdSpec } from '../types';
import { arr, clip, isObject, str, textWidth } from '../util';
import { FIT_MARGIN } from './diagram';
import { type Area, inflate, type Point, route, type Route, union } from './graph';
import { layered } from './layered';

export const TABLE_W = 236;
export const TABLE_HEADER = 38;
export const COLUMN_ROW = 26;
const FOOT = 8;
const TABLE_RANK_GAP = 120;
const STACK_GAP = 40;
const MARKER_REACH = 40;

export const tableHeight = (columns: number) => TABLE_HEADER + Math.max(1, columns) * COLUMN_ROW + FOOT;
export const columnY = (table: Area, i: number) => table.y + TABLE_HEADER + (i + 0.5) * COLUMN_ROW;

export interface RelationRoute extends Route {
  fromDir: number;
  toDir: number;
}

export interface ErdCanvas {
  bounds: Area;
  tables: Map<string, Area>;
  relations: RelationRoute[];
}

export function columnAt(e: Erd, laid: ErdCanvas, p: Point): End | null {
  for (let i = e.tables.length - 1; i >= 0; i--) {
    const t = e.tables[i];
    const a = laid.tables.get(t.id);
    if (!a || p.x < a.x || p.x > a.x + a.w || p.y < a.y || p.y > a.y + a.h) continue;
    const row = Math.floor((p.y - a.y - TABLE_HEADER) / COLUMN_ROW);
    return row >= 0 && row < t.columns.length ? { table: t.id, column: t.columns[row].name } : null;
  }
  return null;
}

export function erdCanvas(e: Erd): ErdCanvas {
  const proxy = e.tables.map((t) => ({ id: t.id, w: TABLE_W, h: tableHeight(t.columns.length), x: 0, y: 0 }));
  const edges = e.relations
    .filter((r) => r.from.table !== r.to.table)
    .map((r) => (r.cardinality === 'n-1' ? { from: r.to.table, to: r.from.table } : { from: r.from.table, to: r.to.table }));
  layered(proxy, edges, 'LR');
  const xs = [...new Set(proxy.map((p) => Math.round(p.x)))].sort((a, b) => a - b);
  const perRank = xs.map((x) => proxy.filter((p) => Math.round(p.x) === x).sort((a, b) => a.y - b.y));
  const totals = perRank.map((list) => list.reduce((s, p) => s + p.h + STACK_GAP, 0) - STACK_GAP);
  const tallest = Math.max(0, ...totals);
  const tables = new Map<string, Area>();
  perRank.forEach((list, rank) => {
    let y = (tallest - totals[rank]) / 2;
    for (const p of list) {
      tables.set(p.id, { x: rank * (TABLE_W + TABLE_RANK_GAP), y, w: TABLE_W, h: p.h });
      y += p.h + STACK_GAP;
    }
  });
  for (const t of e.tables) if (t.x !== undefined && t.y !== undefined) tables.set(t.id, { ...tables.get(t.id)!, x: t.x, y: t.y });

  const ends = e.relations.map((r) => {
    const place = (end: End): [Area, number] | null => {
      const t = e.tables.find((x) => x.id === end.table);
      const i = t ? t.columns.findIndex((c) => c.name === end.column) : -1;
      const a = tables.get(end.table);
      return t && a && i >= 0 ? [a, columnY(a, i)] : null;
    };
    const pa = place(r.from);
    const pb = place(r.to);
    if (!pa || !pb) return null;
    const [[a, ya], [b, yb]] = [pa, pb];
    const [da, db] = r.from.table === r.to.table ? [1, 1] : b.x > a.x + a.w + 24 ? [1, -1] : b.x + b.w < a.x - 24 ? [-1, 1] : [1, 1];
    const side = (t: Area, d: number) => (d > 0 ? t.x + t.w : t.x);
    return { from: { x: side(a, da), y: ya }, to: { x: side(b, db), y: yb }, da, db };
  });
  // Facing relations that turn, by the gap they turn in, each in its own lane.
  const gaps = new Map<string, { lo: number; hi: number; list: { i: number; enter: number }[] }>();
  ends.forEach((end, i) => {
    if (!end || end.da === end.db || Math.abs(end.from.y - end.to.y) < 1) return;
    const [lo, hi] = end.da > 0 ? [Math.max(end.to.x - TABLE_RANK_GAP, end.from.x), end.to.x] : [end.to.x, Math.min(end.to.x + TABLE_RANK_GAP, end.from.x)];
    const key = `${Math.round(lo * 2)},${Math.round(hi * 2)}`;
    const gap = gaps.get(key) ?? gaps.set(key, { lo, hi, list: [] }).get(key)!;
    gap.list.push({ i, enter: end.from.y });
  });
  const channel = new Map<number, number>();
  for (const { lo, hi, list } of gaps.values()) {
    const inset = Math.min(MARKER_REACH, (hi - lo) / 2);
    const [a, b] = [lo + inset, hi - inset];
    list.sort((p, q) => p.enter - q.enter);
    list.forEach((p, k) => channel.set(p.i, list.length > 1 ? a + ((b - a) * k) / (list.length - 1) : (a + b) / 2));
  }
  const relations: RelationRoute[] = ends.map((end, i) => {
    if (!end) return { ...route([], false), fromDir: 1, toDir: -1 };
    const { from, to, da, db } = end;
    const x = da === db ? (da > 0 ? Math.max(from.x, to.x) + MARKER_REACH : Math.min(from.x, to.x) - MARKER_REACH) : (channel.get(i) ?? (from.x + to.x) / 2);
    const points = da !== db && Math.abs(from.y - to.y) < 1 ? [from, to] : [from, { x, y: from.y }, { x, y: to.y }, to];
    return { ...route(points, false), fromDir: da, toDir: db };
  });
  const routeAreas = relations.flatMap((r) => (r.points.length ? [union(r.points.map((p) => ({ x: p.x, y: p.y, w: 0, h: 0 })))!] : []));
  const content = union([...tables.values(), ...routeAreas]) ?? { x: 0, y: 0, w: TABLE_W, h: tableHeight(0) };
  return { bounds: inflate(content, FIT_MARGIN), tables, relations };
}

export interface ErdColumnRow {
  name: string;
  type: string;
  pk: boolean;
  fk: string;
  nullable: boolean;
  unique: boolean;
  y: number;
}

export interface PlacedTable {
  id: string;
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
  tint: string;
  icon?: string;
  note: string;
  columns: ErdColumnRow[];
}

export interface PlacedRelation {
  from: { table: string; column: string };
  to: { table: string; column: string };
  cardinality: Cardinality;
  label: string;
  points: { x: number; y: number }[];
}

export interface ErdLayout {
  width: number;
  height: number;
  tables: PlacedTable[];
  relations: PlacedRelation[];
}

export const ERD_HEAD = 30;
export const ERD_ROW = 22;
const CARDINALITIES = new Set(['1-1', '1-n', 'n-1', 'n-n']);

interface RawColumn {
  name: string;
  type: string;
  pk: boolean;
  fkRaw: unknown;
  nullable: boolean;
  unique: boolean;
}

function readColumn(c: unknown): RawColumn | null {
  if (typeof c === 'string') return { name: c, type: '', pk: false, fkRaw: undefined, nullable: false, unique: false };
  if (!isObject(c) || c.name == null) return null;
  return { name: str(c.name), type: str(c.type || ''), pk: c.pk === true, fkRaw: c.fk, nullable: c.nullable === true, unique: c.unique === true };
}

export function erdLayout(spec: ErdSpec): ErdLayout | null {
  const raw = arr<Record<string, unknown>>(spec.tables).filter((t) => isObject(t) && t.id != null);
  if (!raw.length) return null;
  const ids = raw.map((t) => String(t.id));
  // "table.column": a known table id followed by "." wins over the last dot.
  const split = (ref: string): { table: string; column: string } | null => {
    const known = ids.filter((id) => ref.startsWith(`${id}.`)).sort((a, b) => b.length - a.length)[0];
    if (known) return { table: known, column: ref.slice(known.length + 1) };
    const dot = ref.lastIndexOf('.');
    return dot > 0 ? { table: ref.slice(0, dot), column: ref.slice(dot + 1) } : null;
  };
  const columnsOf = new Map(raw.map((t) => [String(t.id), arr(t.columns).map(readColumn).filter((c): c is RawColumn => !!c)]));
  const pkOf = (table: string) => columnsOf.get(table)?.find((c) => c.pk)?.name ?? 'id';
  const fkText = (fk: unknown): string => {
    if (typeof fk === 'string') return fk.includes('.') ? fk : `${fk}.${pkOf(fk)}`;
    if (isObject(fk) && fk.table != null) return `${str(fk.table)}.${fk.column != null ? str(fk.column) : pkOf(str(fk.table))}`;
    return '';
  };

  const tables: PlacedTable[] = raw.map((t) => {
    const id = String(t.id);
    const name = str(t.name || t.id);
    const columns = columnsOf.get(id)!.map((c, i) => ({
      name: c.name,
      type: c.type,
      pk: c.pk,
      fk: fkText(c.fkRaw),
      nullable: c.nullable,
      unique: c.unique,
      y: ERD_HEAD + i * ERD_ROW + ERD_ROW / 2,
    }));
    const icon = typeof t.icon === 'string' && t.icon ? t.icon : undefined;
    const rowW = Math.max(0, ...columns.map((c) => textWidth(clip(c.name, 24), 12) + textWidth(clip(c.type, 16), 11) + (c.pk || c.fk ? 22 : 0) + 34));
    const w = Math.min(280, Math.max(140, textWidth(clip(name, 28), 13) + 28 + (icon ? 22 : 0), rowW));
    return {
      id,
      name,
      x: 0,
      y: 0,
      w,
      h: ERD_HEAD + columns.length * ERD_ROW,
      tint: color(t.color, COLORS.pink),
      icon,
      note: str(t.note || ''),
      columns,
    };
  });
  const byId = new Map(tables.map((t) => [t.id, t]));
  const hasColumn = (ref: { table: string; column: string } | null) =>
    !!ref && !!byId.get(ref.table)?.columns.some((c) => c.name === ref.column);

  const relations: Omit<PlacedRelation, 'points'>[] = [];
  const covered = new Set<string>();
  for (const r of arr<Record<string, unknown>>(spec.relations)) {
    if (!isObject(r)) continue;
    const from = split(str(r.from));
    const to = split(str(r.to));
    if (!from || !to || !hasColumn(from) || !hasColumn(to)) continue;
    const fromCol = byId.get(from.table)!.columns.find((c) => c.name === from.column)!;
    const cardinality = CARDINALITIES.has(str(r.cardinality))
      ? (str(r.cardinality) as Cardinality)
      : fromCol.pk && !fromCol.fk
        ? '1-n'
        : 'n-1';
    relations.push({ from, to, cardinality, label: str(r.label || '') });
    covered.add(`${from.table}.${from.column}\n${to.table}.${to.column}`);
    covered.add(`${to.table}.${to.column}\n${from.table}.${from.column}`);
  }
  for (const t of tables) {
    for (const c of t.columns) {
      if (!c.fk) continue;
      const to = split(c.fk);
      const key = `${t.id}.${c.name}\n${c.fk}`;
      if (!to || !hasColumn(to) || covered.has(key)) continue;
      covered.add(key);
      relations.push({ from: { table: t.id, column: c.name }, to, cardinality: c.unique || c.pk ? '1-1' : 'n-1', label: '' });
    }
  }

  // Rank the "one" side first: an n-1 relation points from its "many" side.
  const edges = relations.map((r) =>
    r.cardinality === 'n-1' ? { from: r.to.table, to: r.from.table } : { from: r.from.table, to: r.to.table },
  );
  const centred = tables.map((t) => ({ id: t.id, w: t.w, h: t.h, x: 0, y: 0 }));
  const { width, height } = layered(centred, edges, 'LR');
  centred.forEach((c, i) => {
    const t = tables[i];
    t.x = c.x - c.w / 2;
    t.y = c.y - c.h / 2;
    for (const col of t.columns) col.y += t.y;
  });

  let right = width;
  const placed: PlacedRelation[] = relations.map((r) => {
    const a = byId.get(r.from.table)!;
    const b = byId.get(r.to.table)!;
    const ya = a.columns.find((c) => c.name === r.from.column)!.y;
    const yb = b.columns.find((c) => c.name === r.to.column)!.y;
    let points: { x: number; y: number }[];
    if (b.x >= a.x + a.w) {
      const mx = (a.x + a.w + b.x) / 2;
      points = [{ x: a.x + a.w, y: ya }, { x: mx, y: ya }, { x: mx, y: yb }, { x: b.x, y: yb }];
    } else if (a.x >= b.x + b.w) {
      const mx = (b.x + b.w + a.x) / 2;
      points = [{ x: a.x, y: ya }, { x: mx, y: ya }, { x: mx, y: yb }, { x: b.x + b.w, y: yb }];
    } else {
      const mx = Math.max(a.x + a.w, b.x + b.w) + 18;
      right = Math.max(right, mx + 4);
      points = [{ x: a.x + a.w, y: ya }, { x: mx, y: ya }, { x: mx, y: yb }, { x: b.x + b.w, y: yb }];
    }
    return { ...r, points };
  });
  return { width: right, height, tables, relations: placed };
}
