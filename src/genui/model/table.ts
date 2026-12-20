import { makeEvent, type Change, type GenUiEvent } from '../events';
import type { SurfaceOf, TableColumn, TableSpec } from '../types';
import { arr, clip, cloneJson, isObject, listNames, plural, str } from '../util';
import { formatNumber } from './form';

type Table = Pick<SurfaceOf<'table'>, 'id' | 'version' | 'kind' | 'spec'>;

export function fillColumns(natural: readonly number[], types: readonly Column['type'][], available: number): number[] {
  const spare = available - natural.reduce((a, b) => a + b, 0);
  if (!(spare > 0) || !natural.length) return [...natural];
  const anyText = types.some((t) => t === 'text');
  const flexible = natural.map((_, i) => !anyText || types[i] === 'text');
  const share = spare / flexible.filter(Boolean).length;
  return natural.map((w, i) => (flexible[i] ? w + share : w));
}

export interface Column {
  key: string;
  label: string;
  type: NonNullable<TableColumn['type']> | 'text';
  align: 'left' | 'center' | 'right';
}

export interface Row {
  id: string;
  cells: Record<string, unknown>;
}

const ALIGN = new Set(['left', 'center', 'right']);
export const MAX_CELL = 500;

export function columnsOf(spec: TableSpec): Column[] {
  return arr<TableColumn | string>(spec.columns).flatMap((c): Column[] => {
    const raw = typeof c === 'string' ? { key: c } : c;
    if (!isObject(raw) || raw.key == null) return [];
    const type = (['text', 'number', 'date', 'status', 'link'] as const).find((t) => t === raw.type) ?? 'text';
    const align = ALIGN.has(str(raw.align)) ? (raw.align as Column['align']) : type === 'number' ? 'right' : 'left';
    return [{ key: str(raw.key), label: str(raw.label || raw.key), type, align }];
  });
}

export function rowsOf(spec: TableSpec, columns = columnsOf(spec)): Row[] {
  return arr<unknown>(spec.rows).flatMap((r, i): Row[] => {
    if (!isObject(r)) return [];
    const id = r.id != null ? str(r.id) : `row-${i + 1}`;
    let cells: Record<string, unknown>;
    if (Array.isArray(r.cells)) {
      cells = Object.fromEntries(columns.map((c, j) => [c.key, (r.cells as unknown[])[j]]));
    } else if (isObject(r.cells)) {
      cells = r.cells;
    } else {
      cells = Object.fromEntries(Object.entries(r).filter(([k]) => k !== 'id' && k !== 'ref'));
    }
    return [{ id, cells }];
  });
}

export type Sort = { column: string; direction: 'asc' | 'desc' } | null;

export function cycleSort(sort: Sort, column: string): Sort {
  if (sort?.column !== column) return { column, direction: 'asc' };
  return sort.direction === 'asc' ? { column, direction: 'desc' } : null;
}

export function toNumber(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v !== 'string') return null;
  const t = v.trim().replace(/,/g, '');
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

const empty = (v: unknown) => v == null;

export function visibleRows(rows: Row[], columns: Column[], sort: Sort, filter = ''): Row[] {
  const needle = filter.trim().toLowerCase();
  const shown = needle ? rows.filter((r) => Object.values(r.cells).some((v) => cellText(v).toLowerCase().includes(needle))) : rows;
  const column = sort ? columns.find((c) => c.key === sort.column) : undefined;
  if (!sort || !column) return shown;
  const k = column.key;
  const dir = sort.direction === 'desc' ? -1 : 1;
  return [...shown].sort((a, b) => {
    const x = a.cells[k];
    const y = b.cells[k];
    if (empty(x) || empty(y)) return empty(x) === empty(y) ? 0 : empty(x) ? 1 : -1;
    const nx = column.type === 'number' ? toNumber(x) : null;
    const ny = column.type === 'number' ? toNumber(y) : null;
    if (nx != null && ny != null) return (nx - ny) * dir;
    const tx = cellText(x).toLowerCase();
    const ty = cellText(y).toLowerCase();
    return (tx < ty ? -1 : tx > ty ? 1 : 0) * dir;
  });
}

export function cellText(v: unknown): string {
  if (v == null || Array.isArray(v)) return '';
  if (isObject(v)) return str(v.text ?? v.url ?? '');
  if (typeof v === 'boolean') return v ? 'yes' : 'no';
  if (typeof v === 'number') return Number.isFinite(v) ? formatNumber(v) : String(v);
  return str(v);
}

export const linkUrl = (v: unknown): string | null => {
  const url = isObject(v) ? str(v.url) : str(v);
  return /^https?:\/\//i.test(url) ? url : null;
};

export type Tone = 'success' | 'danger' | 'warning' | 'info' | 'muted';

export function statusTone(text: string): Tone {
  const words = text.toLowerCase().split(/[^\p{L}\p{N}]+/u);
  const has = (stems: string[]) => words.some((w) => stems.some((s) => w.startsWith(s)));
  if (has(['fail', 'error', 'block', 'broken', 'risk', 'critical', 'reject', 'down'])) return 'danger';
  if (has(['done', 'ok', 'pass', 'success', 'ready', 'complete', 'merged', 'live', 'approved', 'active', 'healthy'])) return 'success';
  if (has(['warn', 'pending', 'wait', 'review', 'slow', 'degraded', 'todo'])) return 'warning';
  if (has(['progress', 'running', 'doing', 'new', 'open', 'planned'])) return 'info';
  return 'muted';
}

export function rowLabel(row: Row, columns: Column[]): string {
  const first = columns[0] ? cellText(row.cells[columns[0].key]) : '';
  return first.trim() ? clip(first, 40) : row.id;
}

export const selectable = (spec: TableSpec): boolean => spec.selectable !== false;
export const editable = (spec: TableSpec): boolean => spec.editable === true;

/** The agent's selection, kept to rows that exist, in table order. */
export function selectionOf(spec: TableSpec, rows = rowsOf(spec)): string[] {
  if (!selectable(spec)) return [];
  const wanted = new Set(arr(spec.selection).map(str));
  return rows.filter((r) => wanted.has(r.id)).map((r) => r.id);
}

/** A row toggled in or out of `selection`, kept in table order. */
export function toggleRow(rows: Row[], selection: string[], id: string): string[] {
  const next = selection.includes(id) ? selection.filter((x) => x !== id) : [...selection, id];
  return rows.filter((r) => next.includes(r.id)).map((r) => r.id);
}

/** The header box: every shown row in, or (all in already) out. */
export function toggleAll(rows: Row[], selection: string[], shown: string[]): string[] {
  const all = shown.length > 0 && shown.every((id) => selection.includes(id));
  const next = all ? selection.filter((id) => !shown.includes(id)) : [...selection, ...shown.filter((id) => !selection.includes(id))];
  return rows.filter((r) => next.includes(r.id)).map((r) => r.id);
}

export function valueFromText(column: Column, text: string): { value: unknown } | { error: { column: string; text: string } } {
  const t = text.trim();
  if (!t) return { value: null };
  if (column.type === 'number') {
    const n = toNumber(t);
    return n == null ? { error: { column: column.label, text: t } } : { value: n };
  }
  return { value: clip(t, MAX_CELL) };
}

export function setCell(rows: Row[], row: string, column: string, value: unknown): Row[] {
  return rows.map((r) => {
    if (r.id !== row) return r;
    const cells = { ...r.cells };
    if (value == null) delete cells[column];
    else cells[column] = value;
    return { ...r, cells };
  });
}

const cell = (rows: Row[], row: string, column: string): unknown => rows.find((r) => r.id === row)?.cells[column] ?? null;
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** The working copy: the rows with the user's cell edits, and the selection. */
export interface TableWork {
  rows: Row[];
  selection: string[];
}

/** Cell edits in row and column order, then the selection. */
export function tableChanges(columns: Column[], base: TableWork, work: TableWork): Change[] {
  const changes: Change[] = [];
  for (const r of work.rows) {
    if (!base.rows.some((b) => b.id === r.id)) continue;
    for (const c of columns) {
      const value = cell(work.rows, r.id, c.key);
      if (!same(cell(base.rows, r.id, c.key), value)) changes.push({ op: 'edit_cell', row: r.id, column: c.key, value });
    }
  }
  if (!same(base.selection, work.selection)) changes.push({ op: 'select', rows: work.selection });
  return changes;
}

function describe(change: Change, columns: Column[], base: TableWork, work: TableWork): string {
  const label = (rows: Row[], id: string) => {
    const row = rows.find((r) => r.id === id);
    return row ? rowLabel(row, columns) : id;
  };
  if (change.op === 'select') {
    const ids = change.rows as string[];
    if (!ids.length) return 'cleared the selection';
    return `selected ${plural(ids.length, 'row', 'rows')}: ${listNames(ids.map((id) => label(work.rows, id)), 8)}`;
  }
  const row = str(change.row);
  const key = str(change.column);
  const name = columns.find((c) => c.key === key)?.label ?? key;
  const old = cellText(cell(base.rows, row, key));
  const now = cellText(change.value);
  const who = label(base.rows, row);
  if (!now) return `cleared ${name} of ${who} (was “${old}”)`;
  if (!old) return `set ${name} of ${who} to “${now}”`;
  return `changed ${name} of ${who} from “${old}” to “${now}”`;
}

function specWith(spec: TableSpec, columns: Column[], base: TableWork, work: TableWork): TableSpec {
  const next = cloneJson(spec);
  const raws = arr<unknown>(spec.rows);
  next.rows = cloneJson(raws).map((raw, i) => {
    const id = isObject(raw) && raw.id != null ? str(raw.id) : `row-${i + 1}`;
    const r = work.rows.find((x) => x.id === id);
    const before = base.rows.find((x) => x.id === id);
    if (!r || !before || columns.every((c) => same(before.cells[c.key], r.cells[c.key]))) return raw;
    const out: Record<string, unknown> = { id, cells: Object.fromEntries(columns.filter((c) => r.cells[c.key] != null).map((c) => [c.key, r.cells[c.key]])) };
    if (isObject(raw) && raw.ref !== undefined) out.ref = raw.ref;
    return out;
  }) as TableSpec['rows'];
  next.selection = work.selection;
  return next;
}

export function tableEvent(surface: Table, base: TableWork, work: TableWork): GenUiEvent {
  const columns = columnsOf(surface.spec);
  const changes = tableChanges(columns, base, work);
  const summary = changes.map((c) => describe(c, columns, base, work));
  return makeEvent(surface, changes, summary, specWith(surface.spec, columns, base, work));
}

/** The selection alone, sent whether or not it changed, in table order. */
export function selectEvent(surface: Table, ids: string[]): GenUiEvent {
  const columns = columnsOf(surface.spec);
  const rows = rowsOf(surface.spec, columns);
  const work = { rows, selection: rows.filter((r) => ids.includes(r.id)).map((r) => r.id) };
  const change: Change = { op: 'select', rows: work.selection };
  return makeEvent(surface, [change], [describe(change, columns, work, work)], specWith(surface.spec, columns, work, work));
}
