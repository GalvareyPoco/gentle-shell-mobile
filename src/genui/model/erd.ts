import type { Change as WireChange } from '../events';
import { tintName, type TintName } from '../palette';
import { arr, isObject } from '../util';
import { cleanText, type Editable, freshId, idOf, MAX_ID, MAX_LABEL, MAX_TEXT, pinOf, plural, put, wireEnum } from './diagram';

export const CARDINALITIES = ['1-1', '1-n', 'n-1', 'n-n'] as const;
export type Cardinality = (typeof CARDINALITIES)[number];

const MAX_TABLES = 60;
const MAX_COLUMNS = 80;
const MAX_RELATIONS = 200;

export interface End {
  table: string;
  column: string;
}

export interface Column {
  name: string;
  type?: string;
  pk: boolean;
  fk?: End;
  nullable: boolean;
  unique: boolean;
  note?: string;
}

export interface Table {
  id: string;
  name: string;
  columns: Column[];
  note?: string;
  ref?: unknown;
  x?: number;
  y?: number;
  color?: TintName;
  icon?: string;
}

export interface Relation {
  id: string;
  from: End;
  to: End;
  cardinality: Cardinality;
  label?: string;
}

export interface Erd {
  tables: Table[];
  relations: Relation[];
}

export const many = (c: Cardinality): [boolean, boolean] => [c[0] === 'n', c[2] === 'n'];

const sameEnd = (a: End | undefined, b: End | undefined) => !!a && !!b && a.table === b.table && a.column === b.column;
const wire = (e: End) => `${e.table}.${e.column}`;

export const tableOf = (e: Erd, id: string) => e.tables.find((t) => t.id === id);
export const columnOf = (e: Erd, end: End) => tableOf(e, end.table)?.columns.find((c) => c.name === end.column);
export const relationOf = (e: Erd, id: string) => e.relations.find((r) => r.id === id);
const has = (e: Erd, end: End) => !!columnOf(e, end);

export const freshTableId = (e: Erd, name: string) => freshId(name, 'table', (id) => !!tableOf(e, id));
export function freshRelationId(e: Erd, from: End, to: End): string {
  const base = `${wire(from)}->${wire(to)}`;
  if (!relationOf(e, base)) return base;
  for (let n = 2; ; n++) if (!relationOf(e, `${base}#${n}`)) return `${base}#${n}`;
}
export function freshColumn(t: Table, base: string): string {
  if (!t.columns.some((c) => c.name === base)) return base;
  for (let n = 2; ; n++) if (!t.columns.some((c) => c.name === `${base}_${n}`)) return `${base}_${n}`;
}

export function implied(e: Erd, from: End, to: End): Cardinality {
  const a = columnOf(e, from);
  const b = columnOf(e, to);
  if (!a || !b) return '1-n';
  const one = (c: Column) => c.pk || c.unique;
  if (sameEnd(a.fk, to)) return one(a) ? '1-1' : 'n-1';
  if (sameEnd(b.fk, from)) return one(b) ? '1-1' : '1-n';
  if (!a.pk && b.pk) return 'n-1';
  if (a.pk && b.pk) return '1-1';
  return '1-n';
}

function readEnd(e: Erd, value: unknown, fk: boolean): End | null {
  let table: string;
  let column: string | undefined;
  if (typeof value === 'string') {
    const s = value.trim();
    const known = e.tables.find((t) => s.startsWith(`${t.id}.`));
    if (known) [table, column] = [known.id, s.slice(known.id.length + 1)];
    else {
      const dot = s.lastIndexOf('.');
      [table, column] = dot >= 0 ? [s.slice(0, dot), s.slice(dot + 1)] : [s, undefined];
    }
  } else if (isObject(value)) {
    table = idOf(value.table) ?? '';
    column = idOf(value.column);
  } else return null;
  const t = tableOf(e, table);
  if (!t) return null;
  if (!column) {
    if (!fk) return null;
    column = t.columns.find((c) => c.pk)?.name ?? 'id';
  }
  return t.columns.some((c) => c.name === column) ? { table, column } : null;
}

export function parseErd(spec: unknown): Erd {
  const raw = isObject(spec) ? spec : {};
  const erd: Erd = { tables: [], relations: [] };
  const fks: [Column, unknown][] = [];
  for (const t of arr<Record<string, unknown>>(raw.tables).slice(0, MAX_TABLES)) {
    if (!isObject(t)) continue;
    const name = cleanText(t.name ?? t.label, MAX_LABEL);
    const id = idOf(t.id) ?? name;
    if (!id || tableOf(erd, id)) continue;
    const table: Table = {
      id,
      name: name ?? id,
      columns: [],
      note: cleanText(t.note, MAX_TEXT),
      ref: t.ref ?? undefined,
      ...pinOf(t),
      color: tintName(t.color) ?? undefined,
      icon: typeof t.icon === 'string' && t.icon.trim() ? t.icon.trim() : undefined,
    };
    for (const c of arr<unknown>(t.columns).slice(0, MAX_COLUMNS)) {
      const obj = isObject(c) ? c : {};
      const cname = typeof c === 'string' ? idOf(c) : idOf(obj.name);
      if (!cname || table.columns.some((x) => x.name === cname)) continue;
      const column: Column = {
        name: cname,
        type: cleanText(obj.type, MAX_LABEL),
        pk: obj.pk === true,
        nullable: obj.nullable === true,
        unique: obj.unique === true,
        note: cleanText(obj.note, MAX_TEXT),
      };
      if (obj.fk != null) fks.push([column, obj.fk]);
      table.columns.push(column);
    }
    erd.tables.push(table);
  }
  for (const [column, fk] of fks) column.fk = readEnd(erd, fk, true) ?? undefined;
  for (const r of arr<Record<string, unknown>>(raw.relations).slice(0, MAX_RELATIONS)) {
    if (!isObject(r)) continue;
    const from = readEnd(erd, r.from, false);
    const to = readEnd(erd, r.to, false);
    if (!from || !to) continue;
    const id = idOf(r.id) ?? freshRelationId(erd, from, to);
    if (relationOf(erd, id)) continue;
    erd.relations.push({ id, from, to, cardinality: wireEnum(CARDINALITIES, r.cardinality) ?? implied(erd, from, to), label: cleanText(r.label, MAX_LABEL) });
  }
  const covered = (own: End, fk: End) => erd.relations.some((r) => (sameEnd(r.from, own) && sameEnd(r.to, fk)) || (sameEnd(r.to, own) && sameEnd(r.from, fk)));
  const extra: [End, End][] = [];
  for (const t of erd.tables)
    for (const c of t.columns) {
      const own = { table: t.id, column: c.name };
      if (c.fk && !covered(own, c.fk)) extra.push([own, c.fk]);
    }
  for (const [own, fk] of extra) {
    if (erd.relations.length >= MAX_RELATIONS) break;
    erd.relations.push({ id: freshRelationId(erd, own, fk), from: own, to: fk, cardinality: implied(erd, own, fk) });
  }
  return erd;
}

function columnValue(c: Column): Record<string, unknown> {
  const out: Record<string, unknown> = { name: c.name };
  put(out, 'type', c.type);
  if (c.pk) out.pk = true;
  if (c.nullable) out.nullable = true;
  if (c.unique) out.unique = true;
  if (c.fk) out.fk = { table: c.fk.table, column: c.fk.column };
  put(out, 'note', c.note);
  return out;
}

function tableValue(t: Table): Record<string, unknown> {
  const out: Record<string, unknown> = { id: t.id, name: t.name, columns: t.columns.map(columnValue) };
  put(out, 'note', t.note);
  put(out, 'ref', t.ref);
  if (t.x !== undefined && t.y !== undefined) {
    out.x = Math.round(t.x);
    out.y = Math.round(t.y);
  }
  put(out, 'color', t.color);
  put(out, 'icon', t.icon);
  return out;
}

function relationValue(r: Relation): Record<string, unknown> {
  const out: Record<string, unknown> = { id: r.id, from: wire(r.from), to: wire(r.to), cardinality: r.cardinality };
  put(out, 'label', r.label);
  return out;
}

export const erdValue = (e: Erd) => ({ tables: e.tables.map(tableValue), relations: e.relations.map(relationValue) });

export interface ColumnPatch {
  name?: string;
  type?: string | null;
  pk?: boolean;
  nullable?: boolean;
  unique?: boolean;
  fk?: End | null;
  note?: string | null;
}

export type ErdChange =
  | { op: 'move'; table: string; x: number; y: number }
  | { op: 'add_table'; table: Table }
  | { op: 'remove_table'; table: string }
  | { op: 'update_table'; table: string; name?: string; note?: string | null }
  | { op: 'add_column'; table: string; column: Column }
  | { op: 'remove_column'; table: string; column: string }
  | { op: 'update_column'; table: string; column: string; patch: ColumnPatch }
  | { op: 'order_columns'; table: string; columns: string[] }
  | { op: 'add_relation'; relation: Relation }
  | { op: 'remove_relation'; relation: string }
  | { op: 'update_relation'; relation: string; cardinality?: Cardinality; label?: string | null };

function retarget(e: Erd, old: End, next: End | null): Erd {
  const tables = e.tables.map((t) => ({
    ...t,
    columns: t.columns.map((c) => (sameEnd(c.fk, old) ? { ...c, fk: next ?? undefined } : c)),
  }));
  const relations = next
    ? e.relations.map((r) => ({ ...r, from: sameEnd(r.from, old) ? next : r.from, to: sameEnd(r.to, old) ? next : r.to }))
    : e.relations.filter((r) => !sameEnd(r.from, old) && !sameEnd(r.to, old));
  return { tables, relations };
}

const withTable = (e: Erd, id: string, edit: (t: Table) => Table): Erd => ({ ...e, tables: e.tables.map((t) => (t.id === id ? edit(t) : t)) });

function apply(e: Erd, change: ErdChange): Erd | string {
  const unknownTable = (id: string) => `unknown table "${id}"`;
  switch (change.op) {
    case 'move':
      if (!tableOf(e, change.table)) return unknownTable(change.table);
      return withTable(e, change.table, (t) => ({ ...t, x: change.x, y: change.y }));
    case 'add_table': {
      const t = change.table;
      if (!t.id.trim() || !t.name.trim()) return 'a new table needs an id and a name';
      if (tableOf(e, t.id)) return `table "${t.id}" already exists`;
      if (e.tables.length >= MAX_TABLES) return `too many tables (at most ${MAX_TABLES})`;
      return { ...e, tables: [...e.tables, t] };
    }
    case 'remove_table': {
      const t = tableOf(e, change.table);
      if (!t) return unknownTable(change.table);
      let next: Erd = { ...e, tables: e.tables.filter((x) => x.id !== t.id) };
      for (const c of t.columns) next = retarget(next, { table: t.id, column: c.name }, null);
      return { ...next, relations: next.relations.filter((r) => r.from.table !== t.id && r.to.table !== t.id) };
    }
    case 'update_table': {
      const t = tableOf(e, change.table);
      if (!t) return unknownTable(change.table);
      const next = { ...t };
      if (change.name !== undefined) {
        const name = cleanText(change.name, MAX_LABEL);
        if (!name) return 'a table needs a name';
        next.name = name;
      }
      if (change.note !== undefined) next.note = cleanText(change.note, MAX_TEXT);
      return withTable(e, t.id, () => next);
    }
    case 'add_column': {
      const t = tableOf(e, change.table);
      if (!t) return unknownTable(change.table);
      if (!change.column.name.trim()) return 'a column needs a name';
      if (t.columns.some((c) => c.name === change.column.name)) return `“${t.name}” already has a column ${change.column.name}`;
      if (t.columns.length >= MAX_COLUMNS) return `too many columns (at most ${MAX_COLUMNS})`;
      return withTable(e, t.id, () => ({ ...t, columns: [...t.columns, change.column] }));
    }
    case 'remove_column': {
      const t = tableOf(e, change.table);
      if (!t) return unknownTable(change.table);
      if (!t.columns.some((c) => c.name === change.column)) return `unknown column "${change.table}.${change.column}"`;
      const next = withTable(e, t.id, () => ({ ...t, columns: t.columns.filter((c) => c.name !== change.column) }));
      return retarget(next, { table: change.table, column: change.column }, null);
    }
    case 'update_column': {
      const p = change.patch;
      if (p.fk && !has(e, p.fk)) return `unknown column "${wire(p.fk)}"`;
      const t = tableOf(e, change.table);
      if (!t) return unknownTable(change.table);
      let name: string | undefined;
      if (p.name !== undefined) {
        name = cleanText(p.name, MAX_ID);
        if (!name) return 'a column needs a name';
        if (name !== change.column && t.columns.some((c) => c.name === name)) return `“${t.name}” already has a column ${name}`;
      }
      const col = t.columns.find((c) => c.name === change.column);
      if (!col) return `unknown column "${change.table}.${change.column}"`;
      const c = { ...col };
      if (p.type !== undefined) c.type = cleanText(p.type, MAX_LABEL);
      if (p.pk !== undefined) c.pk = p.pk;
      if (p.nullable !== undefined) c.nullable = p.nullable;
      if (p.unique !== undefined) c.unique = p.unique;
      if (p.fk !== undefined) c.fk = p.fk ?? undefined;
      if (p.note !== undefined) c.note = cleanText(p.note, MAX_TEXT);
      const renamed = name !== undefined && name !== change.column;
      if (renamed) c.name = name!;
      const next = withTable(e, t.id, () => ({ ...t, columns: t.columns.map((x) => (x.name === change.column ? c : x)) }));
      return renamed ? retarget(next, { table: t.id, column: change.column }, { table: t.id, column: name! }) : next;
    }
    case 'order_columns': {
      const t = tableOf(e, change.table);
      if (!t) return unknownTable(change.table);
      const missing = change.columns.find((n) => !t.columns.some((c) => c.name === n));
      if (missing) return `unknown column "${change.table}.${missing}"`;
      const seen = new Set<string>();
      const ordered = change.columns.filter((n) => !seen.has(n) && seen.add(n)).map((n) => t.columns.find((c) => c.name === n)!);
      const rest = t.columns.filter((c) => !change.columns.includes(c.name));
      return withTable(e, t.id, () => ({ ...t, columns: [...ordered, ...rest] }));
    }
    case 'add_relation': {
      const r = change.relation;
      for (const end of [r.from, r.to]) if (!has(e, end)) return `unknown column "${wire(end)}"`;
      if (!r.id.trim()) return 'a new relation needs an id';
      if (relationOf(e, r.id)) return `relation "${r.id}" already exists`;
      if (e.relations.length >= MAX_RELATIONS) return `too many relations (at most ${MAX_RELATIONS})`;
      return { ...e, relations: [...e.relations, r] };
    }
    case 'remove_relation': {
      const r = relationOf(e, change.relation);
      if (!r) return `unknown relation "${change.relation}"`;
      let next: Erd = { ...e, relations: e.relations.filter((x) => x.id !== r.id) };
      for (const [own, other] of [
        [r.from, r.to],
        [r.to, r.from],
      ] as const) {
        const c = columnOf(next, own);
        if (c && sameEnd(c.fk, other))
          next = withTable(next, own.table, (t) => ({ ...t, columns: t.columns.map((x) => (x.name === own.column ? { ...x, fk: undefined } : x)) }));
      }
      return next;
    }
    case 'update_relation': {
      if (!relationOf(e, change.relation)) return `unknown relation "${change.relation}"`;
      return {
        ...e,
        relations: e.relations.map((r) => {
          if (r.id !== change.relation) return r;
          const out = { ...r };
          if (change.cardinality !== undefined) out.cardinality = change.cardinality;
          if (change.label !== undefined) out.label = cleanText(change.label, MAX_LABEL);
          return out;
        }),
      };
    }
  }
}

function patchBetween(a: Column, b: Column): ColumnPatch {
  const p: ColumnPatch = {};
  if (a.name !== b.name) p.name = b.name;
  if (a.type !== b.type) p.type = b.type ?? null;
  if (a.pk !== b.pk) p.pk = b.pk;
  if (a.nullable !== b.nullable) p.nullable = b.nullable;
  if (a.unique !== b.unique) p.unique = b.unique;
  if (!(sameEnd(a.fk, b.fk) || (!a.fk && !b.fk))) p.fk = b.fk ?? null;
  if (a.note !== b.note) p.note = b.note ?? null;
  return p;
}

const empty = (p: object) => Object.values(p).every((v) => v === undefined);
const sameFk = (a: End | undefined, b: End | undefined) => (!a && !b) || sameEnd(a, b);

function diff(old: Erd, next: Erd): ErdChange[] {
  const out: ErdChange[] = [];
  let sim = old;
  const push = (change: ErdChange) => {
    const r = apply(sim, change);
    if (typeof r !== 'string') sim = r;
    out.push(change);
  };
  for (const r of old.relations) if (!relationOf(next, r.id) && relationOf(sim, r.id)) push({ op: 'remove_relation', relation: r.id });
  for (const t of old.tables) if (!tableOf(next, t.id)) push({ op: 'remove_table', table: t.id });
  for (const t of next.tables) {
    const before = tableOf(sim, t.id);
    if (!before) {
      push({ op: 'add_table', table: t });
      continue;
    }
    if (before.name !== t.name || before.note !== t.note) {
      const change: ErdChange = { op: 'update_table', table: t.id };
      if (before.name !== t.name) change.name = t.name;
      if (before.note !== t.note) change.note = t.note ?? null;
      push(change);
    }
    before.columns.forEach((a, i) => {
      const b = t.columns[i];
      if (b && a.name !== b.name && !t.columns.some((c) => c.name === a.name) && !before.columns.some((c) => c.name === b.name))
        push({ op: 'update_column', table: t.id, column: a.name, patch: { name: b.name } });
    });
    const now = () => tableOf(sim, t.id) ?? before;
    for (const c of now().columns) if (!t.columns.some((x) => x.name === c.name)) push({ op: 'remove_column', table: t.id, column: c.name });
    for (const c of t.columns) if (!now().columns.some((x) => x.name === c.name)) push({ op: 'add_column', table: t.id, column: c });
    const names = (x: Table) => x.columns.map((c) => c.name).join('\n');
    if (names(now()) !== names(t)) push({ op: 'order_columns', table: t.id, columns: t.columns.map((c) => c.name) });
    for (const c of t.columns) {
      const was = now().columns.find((x) => x.name === c.name);
      if (!was) continue;
      const patch = patchBetween(was, c);
      if (!empty(patch)) push({ op: 'update_column', table: t.id, column: c.name, patch });
    }
    const at = now();
    if ((at.x !== t.x || at.y !== t.y) && t.x !== undefined && t.y !== undefined) push({ op: 'move', table: t.id, x: t.x, y: t.y });
  }
  for (const r of next.relations) {
    const was = relationOf(sim, r.id);
    if (was && (!sameEnd(was.from, r.from) || !sameEnd(was.to, r.to))) {
      push({ op: 'remove_relation', relation: r.id });
      push({ op: 'add_relation', relation: r });
    } else if (!was) push({ op: 'add_relation', relation: r });
    else if (was.cardinality !== r.cardinality || was.label !== r.label) {
      const change: ErdChange = { op: 'update_relation', relation: r.id };
      if (was.cardinality !== r.cardinality) change.cardinality = r.cardinality;
      if (was.label !== r.label) change.label = r.label ?? null;
      push(change);
    }
  }
  // A relation taken out above may have cleared a key the new version keeps.
  for (const t of next.tables)
    for (const c of t.columns) {
      const was = columnOf(sim, { table: t.id, column: c.name });
      if (was && !sameFk(was.fk, c.fk)) push({ op: 'update_column', table: t.id, column: c.name, patch: { fk: c.fk ?? null } });
    }
  return out;
}

function changeValue(change: ErdChange): WireChange {
  switch (change.op) {
    case 'move':
      return { op: 'move', table: change.table, x: Math.round(change.x), y: Math.round(change.y) };
    case 'add_table':
      return { op: 'add_table', table: tableValue(change.table) };
    case 'remove_table':
      return { op: 'remove_table', table: change.table };
    case 'update_table': {
      const out: WireChange = { op: 'update_table', table: change.table };
      put(out, 'name', change.name);
      put(out, 'note', change.note);
      return out;
    }
    case 'add_column':
      return { op: 'add_column', table: change.table, column: columnValue(change.column) };
    case 'remove_column':
      return { op: 'remove_column', table: change.table, column: change.column };
    case 'update_column': {
      const p = change.patch;
      const out: WireChange = { op: 'update_column', table: change.table, column: change.column };
      put(out, 'name', p.name);
      put(out, 'type', p.type);
      put(out, 'pk', p.pk);
      put(out, 'nullable', p.nullable);
      put(out, 'unique', p.unique);
      if (p.fk !== undefined) out.fk = p.fk ? { table: p.fk.table, column: p.fk.column } : null;
      put(out, 'note', p.note);
      return out;
    }
    case 'order_columns':
      return { op: 'order_columns', table: change.table, columns: change.columns };
    case 'add_relation':
      return { op: 'add_relation', relation: relationValue(change.relation) };
    case 'remove_relation':
      return { op: 'remove_relation', relation: change.relation };
    case 'update_relation': {
      const out: WireChange = { op: 'update_relation', relation: change.relation };
      put(out, 'cardinality', change.cardinality);
      put(out, 'label', change.label);
      return out;
    }
  }
}

const tableName = (e: Erd, id: string) => {
  const t = tableOf(e, id);
  return t ? `“${t.name}”` : id;
};
const columnName = (e: Erd, end: End) => `${tableOf(e, end.table)?.name ?? end.table}.${end.column}`;
const arrow = (e: Erd, r: Relation) => `${columnName(e, r.from)} → ${columnName(e, r.to)}`;

function describe(change: ErdChange, before: Erd, after: Erd): string {
  switch (change.op) {
    case 'move':
      return `moved table ${tableName(after, change.table)}`;
    case 'add_table':
      return `added table “${change.table.name}” (${plural(change.table.columns.length, 'column', 'columns')})`;
    case 'remove_table': {
      const gone = before.relations.filter((r) => r.from.table === change.table || r.to.table === change.table).length;
      return gone === 0
        ? `removed table ${tableName(before, change.table)}`
        : `removed table ${tableName(before, change.table)} (and its ${plural(gone, 'relation', 'relations')})`;
    }
    case 'update_table': {
      const parts: string[] = [];
      if (change.name !== undefined) parts.push(`renamed table ${tableName(before, change.table)} to “${change.name}”`);
      if (change.note === null) parts.push(`cleared the note on ${tableName(after, change.table)}`);
      else if (change.note !== undefined) parts.push(`updated the note on ${tableName(after, change.table)}`);
      return parts.join(', ');
    }
    case 'add_column': {
      const at = columnName(after, { table: change.table, column: change.column.name });
      return change.column.type ? `added column ${at} (${change.column.type})` : `added column ${at}`;
    }
    case 'remove_column':
      return `removed column ${columnName(before, { table: change.table, column: change.column })}`;
    case 'update_column': {
      const p = change.patch;
      const was = columnName(before, { table: change.table, column: change.column });
      const now = columnName(after, { table: change.table, column: p.name ?? change.column });
      const parts: string[] = [];
      if (p.name !== undefined) parts.push(`renamed column ${was} to ${p.name}`);
      if (p.type !== undefined) parts.push(p.type ? `made ${now} a ${p.type}` : `cleared the type of ${now}`);
      const flags: [boolean | undefined, string, string][] = [
        [p.pk, 'a primary key', 'not a primary key'],
        [p.nullable, 'nullable', 'required'],
        [p.unique, 'unique', 'not unique'],
      ];
      for (const [value, on, off] of flags) if (value !== undefined) parts.push(`made ${now} ${value ? on : off}`);
      if (p.fk !== undefined) parts.push(p.fk ? `pointed ${now} at ${columnName(after, p.fk)}` : `dropped the foreign key on ${now}`);
      if (p.note !== undefined) parts.push(`changed the note on ${now}`);
      return parts.join(', ');
    }
    case 'order_columns':
      return `reordered the columns of ${tableName(after, change.table)}`;
    case 'add_relation':
      return `related ${arrow(after, change.relation)} (${change.relation.cardinality})`;
    case 'remove_relation': {
      const r = relationOf(before, change.relation);
      return r ? `removed the relation ${arrow(before, r)}` : `removed relation ${change.relation}`;
    }
    case 'update_relation': {
      const r = relationOf(after, change.relation);
      if (!r) return `changed relation ${change.relation}`;
      const parts: string[] = [];
      if (change.cardinality !== undefined) parts.push(`made ${arrow(after, r)} ${change.cardinality}`);
      if (change.label === null) parts.push(`cleared the label of ${arrow(after, r)}`);
      else if (change.label !== undefined) parts.push(`labeled ${arrow(after, r)} “${change.label}”`);
      return parts.join(', ');
    }
  }
}

export const erdKind: Editable<Erd, ErdChange> = { diff, apply, changeValue, describe, toValue: erdValue };
